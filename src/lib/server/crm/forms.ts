/**
 * Public lead forms (crm_forms): `/f/<token>` (pages/f/[token].astro) shows a small form or takes a POST from a
 * company's own site, then makes a contact (and company) and a deal in the form's stage, tells the owner. Pure checks
 * in lib/crm/forms.ts.
 */
import { and, crmForms, db, eq } from "@/db";
import { HttpError } from "@/lib/server/api";
import { leadTitle, type Lead } from "@/lib/crm/forms";
import { moduleOn } from "@/lib/server/modules";
import { notify } from "@/lib/server/notifications";
import { t } from "@/lib/i18n/panel";
import { addActivity, createDeal } from "./deals";
import { requirePipeline, pickStage } from "./pipelines";

const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);

export async function listForms(orgId: string) {
  return db.select().from(crmForms).where(eq(crmForms.orgId, orgId));
}

export async function saveForm(orgId: string, id: string | null, input: { name: string; pipelineId: string; stageId: string; ownerId: string | null; thanks: string; enabled: boolean }) {
  pickStage(await requirePipeline(orgId, input.pipelineId), input.stageId);
  if (id) {
    const [row] = await db.select({ id: crmForms.id }).from(crmForms).where(and(eq(crmForms.id, id), eq(crmForms.orgId, orgId)));
    if (!row) throw new HttpError(404, "Form not found");
    await db.update(crmForms).set(input).where(eq(crmForms.id, id));
    return id;
  }
  const newId = crypto.randomUUID();
  await db.insert(crmForms).values({ id: newId, orgId, token: newToken(), ...input });
  return newId;
}

export async function deleteForm(orgId: string, id: string) {
  await db.delete(crmForms).where(and(eq(crmForms.id, id), eq(crmForms.orgId, orgId)));
}

export async function openForm(token: string) {
  const [form] = await db.select().from(crmForms).where(eq(crmForms.token, token));
  if (!form?.enabled || !(await moduleOn(form.orgId, "crm"))) return null;
  return form;
}

export async function submitLead(form: typeof crmForms.$inferSelect, lead: Lead) {
  const deal = await createDeal(
    form.orgId,
    { title: leadTitle(lead), value: 0, pipelineId: form.pipelineId, stageId: form.stageId, ownerId: form.ownerId, contactEmail: lead.email, contactName: lead.name, source: "form" },
    null,
  );
  const lines = [lead.company && `${t("Company")}: ${lead.company}`, lead.phone && `${t("Phone")}: ${lead.phone}`, lead.message].filter(Boolean).join("\n");
  if (lines) await addActivity(form.orgId, deal.id, "note", lines, null);
  if (form.ownerId) await notify(form.orgId, [form.ownerId], { kind: "assign", app: "crm", actorId: null, title: deal.title, body: t("New lead from {form}", { form: form.name }), href: `/app/crm?deal=${deal.id}`, groupKey: `crm:${deal.id}` });
  return deal;
}
