import { HttpError, handler, json, manageHandler } from "@/lib/server/api";
import { addDocument, listDocuments } from "@/lib/server/knowledge";
import { displayName } from "@/lib/server/uploads";
import { KB_MAX_BYTES } from "@/lib/knowledge/rules";

/** Every document in the org's knowledge base (the browser filters by category and text). */
export const GET = handler(async (ctx) => json({ documents: await listDocuments(ctx.orgId) }));

/** Owners and admins add a file: the raw bytes as the body, its name URI-encoded in X-Filename. */
export const PUT = manageHandler(async (ctx) => {
  const size = Number(ctx.request.headers.get("content-length") ?? 0);
  if (!ctx.request.body || !size) throw new HttpError(422, "The file is empty");
  if (size > KB_MAX_BYTES) throw new HttpError(413, "The file is too big (10 MB at most).");
  const name = displayName(ctx.request.headers.get("x-filename")).slice(0, 200) || "file";
  const doc = await addDocument(ctx.orgId, ctx.locals.user?.id ?? null, { name, size, mediaType: ctx.request.headers.get("content-type") ?? "" }, ctx.request.body);
  ctx.audit("knowledge.upload", { target: doc.fileName, details: { size: doc.size } });
  return json(doc, 201);
});
