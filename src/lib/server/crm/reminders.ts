/**
 * Client reminders, hourly (src/app-worker.ts): refresh when each client was last in touch (mail either way, notes,
 * calls), then tell the owner what's due: no contact for N days, a card date coming up, documents still missing, and
 * (every minute, from tasks.ts) tasks due. Each reminder goes out once (crm_reminder_log) and through the org's
 * channels (crm_settings): the bell (and push), one e-mail per owner, a DM from Work Inbox, a post in a team channel.
 */
import { and, crmActivity, crmClientDates, crmClientDocuments, crmClients, crmReminderLog, db, eq, inArray, mailMessages, mailThreads, sql, user } from "@/db";
import type { CrmChannels } from "@/db/schema/crm";
import { crmReminderEmail } from "@/emails/crm";
import { dateDue, docsOverdue, followUp, reminderKey, todayIso, type Reminder } from "@/lib/crm/reminders";
import { t, tp } from "@/lib/i18n/panel";
import { refToken } from "@/lib/mentions";
import { systemDm } from "@/lib/server/chat/channels";
import { postSystemMessage } from "@/lib/server/chat/messages";
import { sendEmail } from "@/lib/server/email";
import { userLocale, withLocale } from "@/lib/server/i18n";
import { moduleOn } from "@/lib/server/modules";
import { notify } from "@/lib/server/notifications";
import { activeClients, getSettings } from "./clients";

const clientHref = (id: string) => `/app/crm?view=clients&client=${id}`;

/** The newest mail either way with any of the addresses, and the newest note/call/meeting with the client. */
async function lastContact(orgId: string, contactId: string, emails: string[]) {
  const [[mail], [act]] = await Promise.all([
    emails.length
      ? db
          .select({ at: sql<number | null>`max(${mailMessages.createdAt})` })
          .from(mailThreads)
          .innerJoin(mailMessages, eq(mailMessages.threadId, mailThreads.id))
          .where(and(eq(mailThreads.orgId, orgId), inArray(mailThreads.contactEmail, emails)))
      : [{ at: null }],
    db.select({ at: sql<number | null>`max(${crmActivity.at})` }).from(crmActivity).where(and(eq(crmActivity.contactId, contactId), inArray(crmActivity.kind, ["note", "call", "meeting"]))),
  ]);
  return Math.max(mail?.at ?? 0, act?.at ?? 0) || null;
}

/** Hourly: every org's open and active clients. */
export async function sweepClients(now = Date.now()) {
  const today = todayIso(now);
  const byOrg = new Map<string, Awaited<ReturnType<typeof activeClients>>>();
  for (const row of await activeClients()) byOrg.set(row.c.orgId, [...(byOrg.get(row.c.orgId) ?? []), row]);
  for (const [orgId, list] of byOrg) {
    if (!(await moduleOn(orgId, "crm"))) continue;
    await sweepOrg(orgId, list, now, today);
  }
}

/** One org now (the demo's seed), optionally through other channels than its settings'. */
export async function sweepClientsOf(orgId: string, channels?: CrmChannels, now = Date.now()) {
  const list = (await activeClients()).filter((r) => r.c.orgId === orgId);
  await sweepOrg(orgId, list, now, todayIso(now), channels);
}

async function sweepOrg(orgId: string, list: Awaited<ReturnType<typeof activeClients>>, now: number, today: string, channelsOverride?: CrmChannels) {
  {
    const settings = await getSettings(orgId);
    const ids = list.map((r) => r.c.contactId);
    const [dates, docs] = await Promise.all([inChunks(ids, (part) => db.select().from(crmClientDates).where(inArray(crmClientDates.contactId, part))), inChunks(ids, (part) => db.select().from(crmClientDocuments).where(inArray(crmClientDocuments.contactId, part)))]);
    const due = new Map<string, Reminder[]>();
    const add = (ownerId: string | null, r: Reminder) => ownerId && due.set(ownerId, [...(due.get(ownerId) ?? []), r]);
    for (const { c, name, emails } of list) {
      const addresses = emails.map((e) => e.value.toLowerCase()).slice(0, 20);
      const last = await lastContact(orgId, c.contactId, addresses);
      if (last && last !== c.lastContactAt?.getTime()) await db.update(crmClients).set({ lastContactAt: new Date(last) }).where(eq(crmClients.contactId, c.contactId));
      const title = name || addresses[0] || t("Client");
      const base = { contactId: c.contactId, title, href: clientHref(c.contactId), email: addresses[0] };
      const f = followUp(last, c.createdAt.getTime(), c.followUpDays ?? settings.followUpDays, now);
      if (f.due) add(c.ownerId, { ...base, key: reminderKey.quiet(c.contactId, f.dueAt), reason: "quiet", detail: last ? tp(f.days, { one: "No contact for {n} day", other: "No contact for {n} days" }) : t("Not contacted yet") });
      for (const d of dates.filter((x) => x.contactId === c.contactId)) {
        const r = dateDue(d.date, d.yearly, d.remindDays, today);
        if (r.due) add(c.ownerId, { ...base, key: reminderKey.date(d.id, r.occurs), reason: "date", detail: r.daysLeft ? t("{label} in {n} days ({date})", { label: d.label, n: r.daysLeft, date: r.occurs }) : t("{label} today", { label: d.label }) });
      }
      const missing = docs.filter((x) => x.contactId === c.contactId && docsOverdue(x.requestedAt.getTime(), x.receivedAt?.getTime() ?? null, settings.missingDocsDays, now));
      if (missing.length) add(c.ownerId, { ...base, key: reminderKey.docs(c.contactId, now), reason: "docs", detail: t("Still missing: {docs}", { docs: missing.map((x) => x.name).join(", ") }) });
    }
    for (const [ownerId, items] of due) await deliverReminders(orgId, ownerId, items, channelsOverride ?? settings.channels);
  }
}

async function inChunks<T>(ids: string[], run: (part: string[]) => Promise<T[]>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 90) out.push(...(await run(ids.slice(i, i + 90))));
  return out;
}

/** Keeps the reminders not sent before and marks them sent (insert-or-ignore on their keys). */
async function fresh(orgId: string, items: Reminder[]) {
  const out: Reminder[] = [];
  for (const r of items) {
    const [row] = await db.insert(crmReminderLog).values({ key: r.key, orgId }).onConflictDoNothing().returning({ key: crmReminderLog.key });
    if (row) out.push(r);
  }
  return out;
}

/** Sends one owner's new reminders through the org's channels; a failing channel doesn't stop the others. */
export async function deliverReminders(orgId: string, ownerId: string, all: Reminder[], channels: CrmChannels) {
  const items = await fresh(orgId, all);
  if (!items.length) return 0;
  const tries: Promise<unknown>[] = [];
  if (channels.bell)
    for (const r of items)
      tries.push(notify(orgId, [ownerId], { kind: "update", app: "crm", actorId: null, title: r.title, body: r.detail, href: r.href, groupKey: r.contactId ? `crm:client:${r.contactId}` : `crm:${r.key}` }));
  const [owner] = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, ownerId));
  if (channels.email && owner)
    tries.push(withLocale(await userLocale({ id: ownerId }), () => crmReminderEmail({ name: owner.name, items })).then((mail) => sendEmail({ to: owner.email, ...mail })));
  const lines = (mention: boolean) =>
    `${mention ? `<@${ownerId}> ` : ""}${t("Time to get in touch:")}\n${items.map((r) => `• ${r.contactId ? refToken({ kind: "contact", id: r.contactId, title: r.title }) : r.title}: ${r.detail}`).join("\n")}`;
  if (channels.dm) tries.push(systemDm(orgId, ownerId).then((id) => postSystemMessage(orgId, id, lines(false))));
  if (channels.channelId) tries.push(postSystemMessage(orgId, channels.channelId, lines(true)));
  for (const r of await Promise.allSettled(tries)) if (r.status === "rejected") console.error("[crm] reminder", r.reason);
  return items.length;
}
