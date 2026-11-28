import { manageHandler, json, parseBody } from "@/lib/server/api";
import { listForms, saveForm } from "@/lib/server/crm/forms";
import { formSchema } from "@/lib/validation-crm";

/** Public lead forms; owners and admins, since they put a page on the internet. */
export const GET = manageHandler(async (ctx) => json(await listForms(ctx.orgId)));

export const POST = manageHandler(async (ctx) => {
  const input = await parseBody(ctx.request, formSchema);
  const id = await saveForm(ctx.orgId, null, input);
  ctx.audit("crm.form.change", { target: input.name });
  return json({ id }, 201);
});
