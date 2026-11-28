import { handler, json, parseBody } from "@/lib/server/api";
import { createCompany, listCompanies } from "@/lib/server/crm/companies";
import { companySchema } from "@/lib/validation-crm";

/** Companies: ?q= by name or domain. */
export const GET = handler(async (ctx) => json(await listCompanies(ctx.orgId, ctx.url.searchParams.get("q")?.slice(0, 200) || undefined)));

export const POST = handler(async (ctx) => {
  const company = await createCompany(ctx.orgId, await parseBody(ctx.request, companySchema), ctx.locals.user?.id ?? null);
  ctx.audit("crm.company.create", { target: company.name });
  return json(company, 201);
});
