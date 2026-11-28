import { handler, json, parseBody } from "@/lib/server/api";
import { createClient, listClients } from "@/lib/server/crm/clients";
import { clientCreateSchema } from "@/lib/validation-crm";

/** Clients: ?mine=1, ?q= (name or e-mail), ?status=closed|all (default: open and active). */
export const GET = handler(async (ctx) => {
  const p = ctx.url.searchParams;
  return json(await listClients(ctx.orgId, { ownerId: p.has("mine") ? ctx.locals.user?.id : undefined, q: p.get("q")?.slice(0, 200) || undefined, status: p.get("status") ?? undefined }));
});

/** A new client: an existing contact (`contactId`) or a person by name/e-mail/phone, optionally with a document checklist. */
export const POST = handler(async (ctx) => {
  const client = await createClient({ orgId: ctx.orgId, userId: ctx.locals.user?.id ?? null, role: ctx.role }, await parseBody(ctx.request, clientCreateSchema));
  ctx.audit("crm.client.create", { target: client.name });
  return json(client, 201);
});
