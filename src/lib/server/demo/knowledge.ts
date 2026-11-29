/**
 * The knowledge base in a demo org: questions answered from the story (content.ts KNOWLEDGE_QA) instead of the model, so
 * visitors see answers with sources without AI calls. The story's language = whichever files the org has.
 */
import { listDocuments } from "@/lib/server/knowledge";
import type { KbSource } from "@/lib/server/knowledge";
import { matchQuestion } from "@/lib/demo";
import * as EN from "./content";
import * as PL from "./content-pl";

async function storyFor(orgId: string) {
  const docs = await listDocuments(orgId);
  const qa = [...EN.KNOWLEDGE_QA, ...PL.KNOWLEDGE_QA].filter((q) => docs.some((d) => d.fileName === q.file));
  return { docs, qa };
}

export async function demoAnswer(orgId: string, question: string): Promise<{ answer: string | null; sources: KbSource[] }> {
  const { docs, qa } = await storyFor(orgId);
  const hit = matchQuestion(question, qa);
  const doc = hit && docs.find((d) => d.fileName === hit.file);
  if (!hit || !doc) return { answer: null, sources: [] };
  return { answer: hit.answer, sources: [{ n: 1, documentId: doc.id, title: doc.title, category: doc.category, text: hit.quote }] };
}

/** Questions offered on the empty questions pane. */
export const demoExamples = async (orgId: string) => (await storyFor(orgId)).qa.slice(0, 3).map((q) => q.question);
