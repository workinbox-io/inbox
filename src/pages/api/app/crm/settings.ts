import { handler, json, manageHandler, parseBody } from "@/lib/server/api";
import { getSettings, saveSettings } from "@/lib/server/crm/clients";
import { crmSettingsSchema } from "@/lib/validation-crm";

/** Reminder defaults, where reminders go, document checklists. Everyone reads; owners and admins change. */
export const GET = handler(async (ctx) => json(await getSettings(ctx.orgId)));

export const PUT = manageHandler(async (ctx) => {
  const settings = await saveSettings(ctx.orgId, await parseBody(ctx.request, crmSettingsSchema));
  ctx.audit("crm.settings.change");
  return json(settings);
});
