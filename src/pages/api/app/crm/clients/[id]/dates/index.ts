import { handler, json, parseBody } from "@/lib/server/api";
import { addDate } from "@/lib/server/crm/clients";
import { clientDateSchema } from "@/lib/validation-crm";

export const POST = handler(async (ctx) => {
  await addDate(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, clientDateSchema));
  return json({ ok: true }, 201);
});
