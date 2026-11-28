/**
 * The knowledge base's pure rules (server and browser): categories, splitting text into chunks for search, and
 * reading the model's classification and answers. Tested in test/knowledge.test.ts.
 */
import { msg } from "@/lib/i18n/panel";

export const KB_CATEGORIES = [
  { id: "contracts", label: msg("Contracts") },
  { id: "procedures", label: msg("Procedures") },
  { id: "hr", label: msg("HR") },
  { id: "finance", label: msg("Finance") },
  { id: "product", label: msg("Product") },
  { id: "legal", label: msg("Legal") },
  { id: "other", label: msg("knowledge|Other") },
] as const;
export type KbCategory = (typeof KB_CATEGORIES)[number]["id"];
export const isKbCategory = (v: unknown): v is KbCategory => KB_CATEGORIES.some((c) => c.id === v);

/** One upload in one request, the size Workers AI's document conversion handles comfortably. */
export const KB_MAX_BYTES = 10 * 1024 * 1024;
/** Below this cosine score the best fragment isn't about the question: answer "I don't know" without asking the model. */
export const KB_MIN_SCORE = 0.45;
/** What the model must reply when the fragments don't hold the answer. */
export const NO_ANSWER = "NO_ANSWER";

/** Control characters and half surrogate pairs make the AI API reject the request body as invalid JSON. */
export const cleanText = (text: string) =>
  text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");

/** Joins words a PDF split across lines ("mniej- szą" → "mniejszą"), so search and answers see whole words. */
export const joinHyphenated = (text: string) => text.replace(/(\p{Ll})-(?:[ \t]*\n[ \t]*|[ \t]+)(\p{Ll})/gu, "$1$2");

/** A source's preview: no markdown markup, starting at a whole word, about `max` characters. */
export function excerpt(chunk: string, max = 320) {
  const plain = chunk.replace(/[#*_`|>]+/g, " ").replace(/\s+/g, " ").trim();
  // Chunks start with the previous one's tail, often mid-word.
  const start = /^\p{Ll}/u.test(plain) ? plain.indexOf(" ") + 1 : 0;
  const body = plain.slice(start);
  return body.length > max ? `${body.slice(0, body.lastIndexOf(" ", max) > 0 ? body.lastIndexOf(" ", max) : max)}…` : body;
}

/** Splits text into chunks of about `size` characters at paragraph breaks, each starting with the last `overlap` characters of the one before. */
export function chunkText(text: string, size = 1200, overlap = 200): string[] {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    // A paragraph longer than a chunk is cut into windows.
    .flatMap((p) => (p.length <= size ? [p] : Array.from({ length: Math.ceil(p.length / (size - overlap)) }, (_, i) => p.slice(i * (size - overlap), i * (size - overlap) + size))));
  const chunks: string[] = [];
  let current = "";
  for (const p of paragraphs) {
    if (current && current.length + p.length + 2 > size) {
      chunks.push(current);
      // Windows of a long paragraph already overlap each other.
      current = p.length + overlap + 2 <= size ? current.slice(-overlap) : "";
    }
    current = current ? `${current}\n\n${p}` : p;
  }
  if (current.trim()) chunks.push(current);
  // Cuts by UTF-16 index can split a surrogate pair (math letters like 𝑧 in PDFs); clean after cutting.
  return chunks.map(cleanText).filter((c) => c.trim());
}

export interface Classification {
  category: KbCategory;
  summary: string;
  tags: string[];
}

/** Reads the model's JSON (possibly wrapped in prose or a code fence); anything unusable falls back to "other". */
export function parseClassification(raw: unknown): Classification {
  let data: Record<string, unknown> = {};
  if (raw && typeof raw === "object") data = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    const json = /\{[\s\S]*\}/.exec(raw)?.[0];
    try {
      data = json ? JSON.parse(json) : {};
    } catch {
      data = {};
    }
  }
  const category = typeof data.category === "string" ? data.category.toLowerCase().trim() : "";
  return {
    category: isKbCategory(category) ? category : "other",
    summary: typeof data.summary === "string" ? data.summary.trim().slice(0, 600) : "",
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.filter((t): t is string => typeof t === "string").map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 5)
      : [],
  };
}

/** The model's answer over `count` numbered fragments: null when it said it doesn't know, else the text and the fragments it cited. */
export function parseAnswer(raw: unknown, count: number): { text: string; cited: number[] } | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  const cited = [...new Set([...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))].filter((n) => n >= 1 && n <= count);
  // An answer that cites nothing isn't grounded in the documents, so it counts as "I don't know" too.
  if (!text || text.includes(NO_ANSWER) || !cited.length) return null;
  return { text, cited };
}
