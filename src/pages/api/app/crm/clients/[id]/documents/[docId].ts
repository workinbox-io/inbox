import { handler, json, parseBody } from "@/lib/server/api";
import { deleteDocument, updateDocument } from "@/lib/server/crm/clients";
import { clientDocumentPatchSchema } from "@/lib/validation-crm";

/** Received or not, its file on Drive, its name. */
export const PATCH = handler(async (ctx) => {
  await updateDocument({ orgId: ctx.orgId, userId: ctx.locals.user?.id ?? null, role: ctx.role }, ctx.params.id!, ctx.params.docId!, await parseBody(ctx.request, clientDocumentPatchSchema));
  return json({ ok: true });
});

export const DELETE = handler(async (ctx) => {
  await deleteDocument(ctx.orgId, ctx.params.id!, ctx.params.docId!);
  return json({ ok: true });
});
