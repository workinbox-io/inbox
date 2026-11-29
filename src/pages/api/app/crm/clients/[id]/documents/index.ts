import { handler, json, parseBody } from "@/lib/server/api";
import { addDocuments } from "@/lib/server/crm/clients";
import { clientDocumentsSchema } from "@/lib/validation-crm";

/** Asks the client for documents (names; ones already on the list are skipped). */
export const POST = handler(async (ctx) => {
  await addDocuments(ctx.orgId, ctx.params.id!, (await parseBody(ctx.request, clientDocumentsSchema)).names);
  return json({ ok: true }, 201);
});
