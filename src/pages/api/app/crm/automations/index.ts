import { handler, json, parseBody } from "@/lib/server/api";
import { listAutomations, saveAutomation } from "@/lib/server/crm/automations";
import { automationSchema } from "@/lib/validation-crm";

export const GET = handler(async (ctx) => json(await listAutomations(ctx.orgId)));

export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, automationSchema);
  const id = await saveAutomation(ctx.orgId, null, input, ctx.locals.user!.id);
  ctx.audit("crm.automation.change", { target: input.name });
  return json({ id }, 201);
});
