import { handler, json, parseBody } from "@/lib/server/api";
import { getClient, removeClient, updateClient } from "@/lib/server/crm/clients";
import { clientPatchSchema } from "@/lib/validation-crm";

export const GET = handler(async (ctx) => json(await getClient(ctx.orgId, ctx.params.id!)));

export const PATCH = handler(async (ctx) => {
  const client = await updateClient(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, clientPatchSchema));
  ctx.audit("crm.client.update", { target: client.name });
  return json(client);
});

/** Takes the person out of the CRM; the contact, mail and files stay. */
export const DELETE = handler(async (ctx) => {
  await removeClient(ctx.orgId, ctx.params.id!);
  ctx.audit("crm.client.delete", { target: ctx.params.id });
  return json({ ok: true });
});
