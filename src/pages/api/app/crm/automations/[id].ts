import { handler, json, parseBody } from "@/lib/server/api";
import { deleteAutomation, saveAutomation } from "@/lib/server/crm/automations";
import { automationSchema } from "@/lib/validation-crm";

export const PUT = handler(async (ctx) => {
  const input = await parseBody(ctx.request, automationSchema);
  await saveAutomation(ctx.orgId, ctx.params.id!, input, ctx.locals.user!.id);
  ctx.audit("crm.automation.change", { target: input.name });
  return json({ ok: true });
});

export const DELETE = handler(async (ctx) => {
  await deleteAutomation(ctx.orgId, ctx.params.id!);
  ctx.audit("crm.automation.change", { target: ctx.params.id });
  return json({ ok: true });
});
