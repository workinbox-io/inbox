import { manageHandler, json, parseBody } from "@/lib/server/api";
import { deleteForm, saveForm } from "@/lib/server/crm/forms";
import { formSchema } from "@/lib/validation-crm";

export const PUT = manageHandler(async (ctx) => {
  const input = await parseBody(ctx.request, formSchema);
  await saveForm(ctx.orgId, ctx.params.id!, input);
  ctx.audit("crm.form.change", { target: input.name });
  return json({ ok: true });
});

export const DELETE = manageHandler(async (ctx) => {
  await deleteForm(ctx.orgId, ctx.params.id!);
  ctx.audit("crm.form.change", { target: ctx.params.id });
  return json({ ok: true });
});
