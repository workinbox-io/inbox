import { handler, HttpError, json, parseBody } from "@/lib/server/api";
import { createDeal, listDeals } from "@/lib/server/crm/deals";
import { dealCreateSchema, dealListSchema } from "@/lib/validation-crm";

/** Deals: ?pipelineId=&stageId=&ownerId=&companyId=&contactId=&email=&status=open|won|lost|all&q=&ids=&trash=1 */
export const GET = handler(async (ctx) => {
  const query = dealListSchema.safeParse(Object.fromEntries(ctx.url.searchParams));
  if (!query.success) throw new HttpError(422, query.error.issues[0]?.message ?? "Invalid query");
  return json(await listDeals(ctx.orgId, query.data));
});

export const POST = handler(async (ctx) => {
  const deal = await createDeal(ctx.orgId, await parseBody(ctx.request, dealCreateSchema), ctx.locals.user?.id ?? null);
  ctx.audit("crm.deal.create", { target: deal.title });
  return json(deal, 201);
});
