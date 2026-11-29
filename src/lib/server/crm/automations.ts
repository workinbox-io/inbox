/**
 * CRM rules (crm_automations): when a deal is added, moves to a stage, is won or lost → e-mail people, post in a
 * chat channel as the rule's creator, or add a task. Run by job `crm.automation`. Plus the hourly sweep: stale deals
 * and clients who went quiet tell the owner once (`nudgedAt`, cleared by any change).
 */
import { and, crmAutomations, crmDealContacts, crmDeals, crmStages, contacts, db, desc, eq, inArray, isNull, mailMessages, mailThreads, member, sql } from "@/db";
import type { CrmAction, CrmTrigger } from "@/db/schema/crm";
import { crmAutomationEmail } from "@/emails/crm";
import { clientQuiet, formatMoney, staleness } from "@/lib/crm/rules";
import { t } from "@/lib/i18n/panel";
import { refToken } from "@/lib/mentions";
import { HttpError } from "@/lib/server/api";
import { sendMessage } from "@/lib/server/chat/messages";
import { sendEmail } from "@/lib/server/email";
import { userLocale, withLocale } from "@/lib/server/i18n";
import { moduleOn } from "@/lib/server/modules";
import { notePeople } from "@/lib/server/notes/notes";
import { notify } from "@/lib/server/notifications";
import { toRole } from "@/lib/server/roles";
import { createTask } from "./tasks";

export type CrmEvent = { on: "created" | "won" | "lost" } | { on: "stage"; stageId?: string };
const MAX_RULES = 50;

export const fires = (trigger: CrmTrigger, event: CrmEvent) =>
  trigger.on === event.on && (trigger.on !== "stage" || !trigger.stageId || trigger.stageId === (event as { stageId?: string }).stageId);

export async function listAutomations(orgId: string) {
  return db.select().from(crmAutomations).where(eq(crmAutomations.orgId, orgId)).orderBy(desc(crmAutomations.createdAt));
}

export async function saveAutomation(orgId: string, id: string | null, input: { name: string; trigger: CrmTrigger; action: CrmAction; enabled: boolean; pipelineId?: string | null }, userId: string) {
  if (id) {
    const [row] = await db.select({ id: crmAutomations.id }).from(crmAutomations).where(and(eq(crmAutomations.id, id), eq(crmAutomations.orgId, orgId)));
    if (!row) throw new HttpError(404, "Automation not found");
    await db.update(crmAutomations).set(input).where(eq(crmAutomations.id, id));
    return id;
  }
  if ((await listAutomations(orgId)).length >= MAX_RULES) throw new HttpError(409, "Too many automations");
  const newId = crypto.randomUUID();
  await db.insert(crmAutomations).values({ id: newId, orgId, ...input, createdBy: userId });
  return newId;
}

export async function deleteAutomation(orgId: string, id: string) {
  await db.delete(crmAutomations).where(and(eq(crmAutomations.id, id), eq(crmAutomations.orgId, orgId)));
}

const EVENT_TEXT: Record<CrmEvent["on"], string> = { created: "New deal", stage: "Deal moved", won: "Deal won", lost: "Deal lost" };

export async function runCrmAutomations({ orgId, dealId, event }: { orgId: string; dealId: string; event: CrmEvent }) {
  if (!(await moduleOn(orgId, "crm"))) return;
  const [deal] = await db.select().from(crmDeals).where(and(eq(crmDeals.id, dealId), eq(crmDeals.orgId, orgId), isNull(crmDeals.deletedAt)));
  if (!deal) return;
  const rules = (await listAutomations(orgId)).filter((r) => r.enabled && (!r.pipelineId || r.pipelineId === deal.pipelineId) && fires(r.trigger, event));
  if (!rules.length) return;
  const [stage] = await db.select({ name: crmStages.name }).from(crmStages).where(eq(crmStages.id, deal.stageId));
  const people = await notePeople(orgId);
  const owner = people.find((p) => p.id === deal.ownerId);
  const rows = [
    { label: t("Stage"), value: stage?.name ?? "" },
    { label: t("Value"), value: formatMoney(deal.value, deal.currency) },
    ...(owner ? [{ label: t("Owner"), value: owner.name }] : []),
  ];
  const what = t(EVENT_TEXT[event.on]);
  for (const rule of rules) {
    const a = rule.action;
    if (a.type === "email") {
      for (const p of people.filter((p) => a.userIds.includes(p.id))) {
        const mail = await withLocale(await userLocale({ id: p.id }), () => crmAutomationEmail({ title: deal.title, event: t(EVENT_TEXT[event.on]), rows, dealId }));
        await sendEmail({ to: p.email, ...mail });
      }
    } else if (a.type === "task") {
      const assigneeId = a.assignee === "owner" ? deal.ownerId : a.assignee;
      await createTask(orgId, { title: a.title, dealId, assigneeId, dueAt: Date.now() + a.days * 86_400_000 }, null);
    } else if (rule.createdBy && (await moduleOn(orgId, "chat"))) {
      const [creator] = await db.select({ role: member.role }).from(member).where(and(eq(member.organizationId, orgId), eq(member.userId, rule.createdBy)));
      if (!creator) continue;
      const text = `${what}: ${refToken({ kind: "deal", id: dealId, title: deal.title })}\n${rows.map((r) => `${r.label}: ${r.value}`).join(" · ")}`;
      await sendMessage({ orgId, userId: rule.createdBy, role: toRole(creator.role) }, { channelId: a.channelId, text }).catch((e) => {
        if (!(e instanceof HttpError)) throw e;
      });
    }
  }
}

/** Hourly: refresh when each open deal's client last wrote, then tell owners of stale or quiet deals once. */
export async function sweepDeals(now = Date.now()) {
  const open = await db
    .select({ d: crmDeals, kind: crmStages.kind, probability: crmStages.probability, rotDays: crmStages.rotDays })
    .from(crmDeals)
    .innerJoin(crmStages, eq(crmStages.id, crmDeals.stageId))
    .where(and(isNull(crmDeals.deletedAt), eq(crmStages.kind, "open"), isNull(crmDeals.nudgedAt)))
    .limit(2000);
  for (const { d, kind, probability, rotDays } of open) {
    const last = await lastClientMail(d.orgId, d.id);
    if (last && last !== d.lastClientMailAt?.getTime()) await db.update(crmDeals).set({ lastClientMailAt: new Date(last) }).where(eq(crmDeals.id, d.id));
    const stale = staleness({ stageId: d.stageId, value: d.value, stageChangedAt: d.stageChangedAt.getTime(), updatedAt: d.updatedAt.getTime() }, { id: d.stageId, kind, probability, rotDays }, now);
    const quiet = clientQuiet(last, now) && (!d.updatedAt || now - d.updatedAt.getTime() > 3 * 86_400_000);
    if (!d.ownerId || (!stale.stale && !quiet)) continue;
    if (!(await moduleOn(d.orgId, "crm"))) continue;
    await db.update(crmDeals).set({ nudgedAt: new Date(now) }).where(eq(crmDeals.id, d.id));
    const body = stale.stale ? t("No change for {n} days", { n: stale.days }) : t("The client hasn't written for {n} days", { n: Math.floor((now - last!) / 86_400_000) });
    await notify(d.orgId, [d.ownerId], { kind: "update", app: "crm", actorId: null, title: d.title, body, href: `/app/crm?deal=${d.id}`, groupKey: `crm:${d.id}` });
  }
}

/** The newest mail received from any of the deal's people. */
async function lastClientMail(orgId: string, dealId: string) {
  const people = await db.select({ emails: contacts.emails }).from(crmDealContacts).innerJoin(contacts, eq(contacts.id, crmDealContacts.contactId)).where(eq(crmDealContacts.dealId, dealId));
  const emails = [...new Set(people.flatMap((p) => p.emails.map((e) => e.value.toLowerCase())))].slice(0, 40);
  if (!emails.length) return null;
  const [row] = await db
    .select({ at: sql<number | null>`max(${mailMessages.createdAt})` })
    .from(mailThreads)
    .innerJoin(mailMessages, eq(mailMessages.threadId, mailThreads.id))
    .where(and(eq(mailThreads.orgId, orgId), inArray(mailThreads.contactEmail, emails), eq(mailMessages.direction, "in")));
  return row?.at ?? null;
}
