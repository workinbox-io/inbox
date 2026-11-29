/**
 * The knowledge base (db/schema/knowledge.ts): upload → job `knowledge.index` (text via Workers AI's toMarkdown,
 * chunks embedded with bge-m3 into Vectorize under the org's namespace, one model call for category, summary and
 * tags) → questions answered only from the closest chunks, or "I don't know" (null).
 */
import { env } from "cloudflare:workers";
import { and, db, desc, eq, inArray, kbChunks, kbDocuments } from "@/db";
import { chunkText, cleanText, excerpt, joinHyphenated, isKbCategory, KB_CATEGORIES, KB_MAX_BYTES, KB_MIN_SCORE, NO_ANSWER, parseAnswer, parseClassification } from "@/lib/knowledge/rules";
import { HttpError } from "@/lib/server/api";
import { msg } from "@/lib/i18n/panel";
import { enqueue } from "@/lib/server/queue";

const EMBED_MODEL = "@cf/baai/bge-m3";
const CHAT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const TOP_K = 8;

export type KbDocument = Omit<typeof kbDocuments.$inferSelect, "r2Key" | "orgId">;
export interface KbSource {
  n: number;
  documentId: string;
  title: string;
  category: string;
  text: string;
}

// Loose type like contacts-banner.ts: the generated per-model unions don't narrow outputs. Called as a method: run needs its `this`.
const ai = () => env.AI as unknown as { run(model: string, input: unknown, options?: unknown): Promise<Record<string, unknown>> };
const gateway = () => (env.AI_GATEWAY_ID ? { gateway: { id: env.AI_GATEWAY_ID } } : undefined);

async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 50) {
    const res = await ai().run(EMBED_MODEL, { text: texts.slice(i, i + 50), truncate_inputs: true }, gateway());
    out.push(...((res.data as number[][] | undefined) ?? []));
  }
  if (out.length !== texts.length) throw new Error("Embedding failed");
  return out;
}

async function chat(system: string, user: string, maxTokens: number) {
  const res = await ai().run(CHAT_MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: maxTokens, temperature: 0 }, gateway());
  return res.response;
}

const columns = {
  id: kbDocuments.id, title: kbDocuments.title, fileName: kbDocuments.fileName, mediaType: kbDocuments.mediaType, size: kbDocuments.size,
  status: kbDocuments.status, error: kbDocuments.error, category: kbDocuments.category, summary: kbDocuments.summary, tags: kbDocuments.tags,
  chunkCount: kbDocuments.chunkCount, createdBy: kbDocuments.createdBy, createdAt: kbDocuments.createdAt,
};

// shortcut: the whole list in one response (filtered in the browser); page it when bases pass ~1000 files.
export async function listDocuments(orgId: string): Promise<KbDocument[]> {
  return db.select(columns).from(kbDocuments).where(eq(kbDocuments.orgId, orgId)).orderBy(desc(kbDocuments.createdAt)).limit(1000);
}

async function requireDocument(orgId: string, id: string) {
  const [row] = await db.select().from(kbDocuments).where(and(eq(kbDocuments.id, id), eq(kbDocuments.orgId, orgId)));
  if (!row) throw new HttpError(404, "Not found");
  return row;
}

export async function getDocument(orgId: string, id: string): Promise<KbDocument> {
  const { r2Key: _key, orgId: _org, ...doc } = await requireDocument(orgId, id);
  return doc;
}

const cleanType = (t: string) => (/^[\w.+-]+\/[\w.+-]+$/.test(t.trim()) ? t.trim().toLowerCase() : "application/octet-stream");

/** Stores the file and queues its indexing. */
export async function addDocument(orgId: string, userId: string | null, input: { name: string; mediaType: string; size: number }, body: ReadableStream) {
  if (input.size > KB_MAX_BYTES) throw new HttpError(413, "The file is too big (10 MB at most).");
  const id = crypto.randomUUID();
  const r2Key = `knowledge/${orgId}/${id}`;
  const mediaType = cleanType(input.mediaType);
  const object = await env.FILES.put(r2Key, body, { httpMetadata: { contentType: mediaType } });
  if (!object) throw new HttpError(500, "Upload failed");
  const title = input.name.replace(/\.[^.]{1,8}$/, "") || input.name;
  await db.insert(kbDocuments).values({ id, orgId, title, fileName: input.name, mediaType, size: object.size, r2Key, createdBy: userId });
  await enqueue("knowledge.index", { orgId, id });
  return getDocument(orgId, id);
}

export async function updateDocument(orgId: string, id: string, patch: { title?: string; category?: string }) {
  await requireDocument(orgId, id);
  const set: Partial<typeof kbDocuments.$inferInsert> = {};
  if (patch.title?.trim()) set.title = patch.title.trim().slice(0, 200);
  if (patch.category !== undefined) {
    if (!isKbCategory(patch.category)) throw new HttpError(422, "Unknown category");
    set.category = patch.category;
  }
  if (Object.keys(set).length) await db.update(kbDocuments).set(set).where(and(eq(kbDocuments.id, id), eq(kbDocuments.orgId, orgId)));
  return getDocument(orgId, id);
}

/** Reads a file again (after a failure). */
export async function reindexDocument(orgId: string, id: string) {
  await requireDocument(orgId, id);
  await db.update(kbDocuments).set({ status: "processing", error: null }).where(and(eq(kbDocuments.id, id), eq(kbDocuments.orgId, orgId)));
  await enqueue("knowledge.index", { orgId, id });
  return getDocument(orgId, id);
}

async function chunkIds(documentId: string) {
  return (await db.select({ id: kbChunks.id }).from(kbChunks).where(eq(kbChunks.documentId, documentId))).map((r) => r.id);
}

async function dropVectors(ids: string[]) {
  for (let i = 0; i < ids.length; i += 500) await env.KNOWLEDGE_INDEX.deleteByIds(ids.slice(i, i + 500));
}

export async function deleteDocument(orgId: string, id: string) {
  const doc = await requireDocument(orgId, id);
  await dropVectors(await chunkIds(id));
  await env.FILES.delete(doc.r2Key);
  await db.delete(kbDocuments).where(eq(kbDocuments.id, id));
  return doc;
}

/** The original file, for "open" on a source. */
export async function documentFile(orgId: string, id: string) {
  const doc = await requireDocument(orgId, id);
  const object = await env.FILES.get(doc.r2Key);
  if (!object) throw new HttpError(404, "Not found");
  return { doc, object };
}

async function extractText(doc: typeof kbDocuments.$inferSelect, object: R2ObjectBody) {
  if (/^text\/|\/(json|xml|markdown)$/.test(doc.mediaType) || /\.(md|txt|csv)$/i.test(doc.fileName)) return object.text();
  const blob = new Blob([await object.arrayBuffer()], { type: doc.mediaType });
  const res = await env.AI.toMarkdown({ name: doc.fileName, blob });
  if (res.format === "error") throw new Error(res.error);
  return res.data;
}

const CLASSIFY_PROMPT = `You classify company documents. Reply with JSON only: {"category": one of ${KB_CATEGORIES.map((c) => `"${c.id}"`).join(", ")}, "summary": "2-3 sentences in the document's language", "tags": ["up to 5 short keywords in the document's language"]}`;

/** Job `knowledge.index`: idempotent, a re-run replaces the document's chunks. Failures are shown on the document, not retried. */
export async function indexDocument(orgId: string, id: string) {
  const [doc] = await db.select().from(kbDocuments).where(and(eq(kbDocuments.id, id), eq(kbDocuments.orgId, orgId)));
  if (!doc) return; // deleted meanwhile
  try {
    const object = await env.FILES.get(doc.r2Key);
    if (!object) throw new Error(msg("The file is missing"));
    const text = joinHyphenated(await extractText(doc, object)).trim();
    const chunks = chunkText(text);
    if (!chunks.length) throw new Error(msg("No text found in this file"));
    const vectors = await embed(chunks);
    const ids = chunks.map((_, i) => `${id}:${i}`);
    const stale = (await chunkIds(id)).filter((c) => !ids.includes(c));
    await dropVectors(stale);
    await db.delete(kbChunks).where(eq(kbChunks.documentId, id));
    const rows = chunks.map((text, i) => ({ id: ids[i]!, orgId, documentId: id, position: i, text }));
    // D1 allows 100 bound parameters per statement: 5 per row.
    const inserts = [];
    for (let i = 0; i < rows.length; i += 18) inserts.push(db.insert(kbChunks).values(rows.slice(i, i + 18)));
    for (let i = 0; i < inserts.length; i += 50) await db.batch(inserts.slice(i, i + 50) as [typeof inserts[number], ...typeof inserts]);
    for (let i = 0; i < ids.length; i += 500) {
      await env.KNOWLEDGE_INDEX.upsert(ids.slice(i, i + 500).map((vid, j) => ({ id: vid, values: vectors[i + j]!, namespace: orgId })));
    }
    const meta = parseClassification(await chat(CLASSIFY_PROMPT, `File: ${doc.fileName}\n\n${text.slice(0, 6000)}`, 400).catch(() => null));
    await db.update(kbDocuments).set({ status: "ready", error: null, chunkCount: chunks.length, ...meta }).where(eq(kbDocuments.id, id));
  } catch (e) {
    await db.update(kbDocuments).set({ status: "failed", error: cleanText(String((e as Error).message ?? e).slice(0, 300)) }).where(eq(kbDocuments.id, id));
  }
}

const ANSWER_PROMPT = `You answer questions using ONLY the numbered fragments of company documents you are given.
Rules:
- Use nothing but the fragments: no outside knowledge, no guessing.
- Cite every fact with the fragment's number in square brackets, e.g. [2].
- Answer in the language of the question, briefly and precisely.
- When the fragments give different values for different cases (types of rooms, buildings, exceptions), list each case that fits the question.
- If the fragments do not contain the answer, reply with exactly ${NO_ANSWER} and nothing else.`;

/** An answer from the documents with its sources, or `answer: null` when they don't hold one. */
export async function askKnowledge(orgId: string, question: string): Promise<{ answer: string | null; sources: KbSource[] }> {
  const none = { answer: null, sources: [] };
  const [vector] = await embed([question]);
  const { matches } = await env.KNOWLEDGE_INDEX.query(vector!, { topK: TOP_K, namespace: orgId });
  const close = matches.filter((m) => m.score >= KB_MIN_SCORE).map((m) => m.id);
  if (!close.length) return none;
  const found = await db
    .select({ id: kbChunks.id, text: kbChunks.text, documentId: kbChunks.documentId, title: kbDocuments.title, category: kbDocuments.category })
    .from(kbChunks)
    .innerJoin(kbDocuments, eq(kbDocuments.id, kbChunks.documentId))
    .where(and(eq(kbChunks.orgId, orgId), inArray(kbChunks.id, close)));
  // In score order; chunks of deleted documents drop out.
  const rows = close.map((cid) => found.find((r) => r.id === cid)).filter((r) => !!r);
  if (!rows.length) return none;
  const context = rows.map((r, i) => `[${i + 1}] (${r.title})\n${r.text}`).join("\n\n---\n\n");
  const answer = parseAnswer(await chat(ANSWER_PROMPT, `Fragments:\n\n${context}\n\nQuestion: ${question}`, 800), rows.length);
  if (!answer) return none;
  return {
    answer: answer.text,
    sources: answer.cited.map((n) => {
      const r = rows[n - 1]!;
      return { n, documentId: r.documentId, title: r.title, category: r.category, text: excerpt(r.text) };
    }),
  };
}
