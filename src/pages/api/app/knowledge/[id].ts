import { z } from "zod";
import { handler, json, manageHandler, parseBody } from "@/lib/server/api";
import { deleteDocument, getDocument, reindexDocument, updateDocument } from "@/lib/server/knowledge";

const patchSchema = z.object({ title: z.string().max(200).optional(), category: z.string().max(40).optional() });

export const GET = handler(async (ctx) => json(await getDocument(ctx.orgId, ctx.params.id!)));

export const PATCH = manageHandler(async (ctx) => {
  const doc = await updateDocument(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, patchSchema));
  ctx.audit("knowledge.update", { target: doc.title });
  return json(doc);
});

export const DELETE = manageHandler(async (ctx) => {
  const doc = await deleteDocument(ctx.orgId, ctx.params.id!);
  ctx.audit("knowledge.delete", { target: doc.fileName });
  return json({ ok: true });
});

/** Read and index the file again (after it failed). */
export const POST = manageHandler(async (ctx) => {
  const doc = await reindexDocument(ctx.orgId, ctx.params.id!);
  ctx.audit("knowledge.update", { target: doc.title });
  return json(doc);
});
