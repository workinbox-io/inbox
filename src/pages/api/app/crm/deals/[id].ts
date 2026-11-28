import { handler, json, parseBody } from "@/lib/server/api";
import { batchDeals, getDeal, updateDeal } from "@/lib/server/crm/deals";
import { dealPatchSchema } from "@/lib/validation-crm";

export const GET = handler(async (ctx) => json(await getDeal(ctx.orgId, ctx.params.id!, true)));

export const PATCH = handler(async (ctx) => {
  const deal = await updateDeal(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, dealPatchSchema), ctx.locals.user?.id ?? null);
  ctx.audit("crm.deal.update", { target: deal.title });
  return json(deal);
});

/** To the trash (30 days); `?purge=1` deletes a trashed deal for good. */
export const DELETE = handler(async (ctx) => {
  const deal = await getDeal(ctx.orgId, ctx.params.id!, true);
  await batchDeals(ctx.orgId, { ids: [deal.id], action: ctx.url.searchParams.has("purge") ? "purge" : "delete" }, ctx.locals.user?.id ?? null);
  ctx.audit("crm.deal.delete", { target: deal.title });
  return json({ ok: true });
});
