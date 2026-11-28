import { handler, json } from "@/lib/server/api";
import { deleteDate } from "@/lib/server/crm/clients";

export const DELETE = handler(async (ctx) => {
  await deleteDate(ctx.orgId, ctx.params.id!, ctx.params.dateId!);
  return json({ ok: true });
});
