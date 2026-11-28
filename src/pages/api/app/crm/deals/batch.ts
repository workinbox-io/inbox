import { handler, json, parseBody } from "@/lib/server/api";
import { batchDeals } from "@/lib/server/crm/deals";
import { dealBatchSchema } from "@/lib/validation-crm";

/** Board drops and bulk actions: move | owner | delete | restore | purge; ids not found come back in `failed`. */
export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, dealBatchSchema);
  const res = await batchDeals(ctx.orgId, input, ctx.locals.user?.id ?? null);
  ctx.audit(input.action === "delete" || input.action === "purge" ? "crm.deal.delete" : "crm.deal.update", { target: `${res.done.length} deals` });
  return json(res);
});
