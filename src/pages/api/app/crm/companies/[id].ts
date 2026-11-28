import { handler, json, parseBody } from "@/lib/server/api";
import { deleteCompany, getCompany, updateCompany } from "@/lib/server/crm/companies";
import { companyPatchSchema } from "@/lib/validation-crm";

export const GET = handler(async (ctx) => json(await getCompany(ctx.orgId, ctx.params.id!)));

export const PATCH = handler(async (ctx) => {
  const company = await updateCompany(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, companyPatchSchema));
  ctx.audit("crm.company.update", { target: company.name });
  return json(company);
});

/** Deletes the company; its deals and people stay, unlinked. */
export const DELETE = handler(async (ctx) => {
  const company = await deleteCompany(ctx.orgId, ctx.params.id!);
  ctx.audit("crm.company.delete", { target: company.name });
  return json({ ok: true });
});
