/**
 * What happened around a deal or a company, newest first: the CRM's own activity, mail threads with its people (or
 * anyone at the company's domain) from the mailboxes the viewer may open, and calendar events with them as guests.
 * Mail and events are read live, never copied.
 */
import { type SQL, and, calendarAttendees, calendarEvents, crmActivity, crmCompanies, crmCompanyContacts, crmDealContacts, contacts, db, desc, eq, inArray, isNull, like, mailboxes, mailThreads, or, user } from "@/db";
import { requireDeal } from "./deals";
import { requireCompany } from "./companies";

export type TimelineItem =
  | { kind: "activity"; id: string; type: string; at: number; actor: string | null; data: Record<string, unknown> }
  | { kind: "mail"; id: string; at: number; subject: string; mailbox: string; contact: string; unread: boolean }
  | { kind: "event"; id: string; at: number; title: string; endsAt: number };

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

async function addressesOf(contactIds: string[]) {
  if (!contactIds.length) return [];
  const rows = await db.select({ emails: contacts.emails }).from(contacts).where(inArray(contacts.id, contactIds.slice(0, 90)));
  return [...new Set(rows.flatMap((r) => r.emails.map((e) => e.value.toLowerCase())))].slice(0, 40);
}

async function mailAndEvents(orgId: string, emails: string[], domain: string, boxIds: string[], since: number | null) {
  const who = [emails.length ? inArray(mailThreads.contactEmail, emails) : undefined, domain ? like(mailThreads.contactEmail, `%@${escapeLike(domain)}`) : undefined].filter(Boolean);
  const [threads, events] = await Promise.all([
    who.length && boxIds.length
      ? db
          .select({ id: mailThreads.id, subject: mailThreads.subject, mailbox: mailboxes.address, contact: mailThreads.contactEmail, unread: mailThreads.unread, at: mailThreads.lastMessageAt })
          .from(mailThreads)
          .innerJoin(mailboxes, eq(mailboxes.id, mailThreads.mailboxId))
          .where(and(inArray(mailThreads.mailboxId, boxIds.slice(0, 50)), or(...who), isNull(mailThreads.trashedAt), eq(mailThreads.spam, false)))
          .orderBy(desc(mailThreads.lastMessageAt))
          .limit(30)
      : [],
    emails.length
      ? db
          .selectDistinct({ id: calendarEvents.id, title: calendarEvents.title, at: calendarEvents.startsAt, endsAt: calendarEvents.endsAt })
          .from(calendarAttendees)
          .innerJoin(calendarEvents, eq(calendarEvents.id, calendarAttendees.eventId))
          .where(and(eq(calendarEvents.orgId, orgId), inArray(calendarAttendees.email, emails)))
          .orderBy(desc(calendarEvents.startsAt))
          .limit(20)
      : [],
  ]);
  const items: TimelineItem[] = [
    ...threads.map((t) => ({ kind: "mail" as const, id: t.id, at: t.at.getTime(), subject: t.subject, mailbox: t.mailbox, contact: t.contact, unread: t.unread })),
    ...events.map((e) => ({ kind: "event" as const, id: e.id, at: e.at.getTime(), title: e.title, endsAt: e.endsAt.getTime() })),
  ];
  // Only mail and meetings from around the deal's life; a company page shows everything.
  return since ? items.filter((i) => i.at >= since - 90 * 86_400_000) : items;
}

async function activity(where: SQL) {
  const rows = await db
    .select({ id: crmActivity.id, type: crmActivity.kind, at: crmActivity.at, data: crmActivity.data, actor: user.name })
    .from(crmActivity)
    .leftJoin(user, eq(user.id, crmActivity.actorId))
    .where(where)
    .orderBy(desc(crmActivity.at))
    .limit(200);
  return rows.map((r): TimelineItem => ({ kind: "activity", id: r.id, type: r.type, at: r.at.getTime(), actor: r.actor, data: r.data }));
}

const newestFirst = (items: TimelineItem[]) => items.sort((a, b) => b.at - a.at);

export async function dealTimeline(orgId: string, dealId: string, boxIds: string[]) {
  const deal = await requireDeal(orgId, dealId, true);
  const people = await db.select({ id: crmDealContacts.contactId }).from(crmDealContacts).where(eq(crmDealContacts.dealId, dealId));
  const emails = await addressesOf(people.map((p) => p.id));
  const [company] = deal.companyId ? await db.select({ domain: crmCompanies.domain }).from(crmCompanies).where(eq(crmCompanies.id, deal.companyId)) : [];
  const [acts, rest] = await Promise.all([activity(eq(crmActivity.dealId, dealId)), mailAndEvents(orgId, emails, emails.length ? "" : company?.domain ?? "", boxIds, deal.createdAt.getTime())]);
  return newestFirst([...acts, ...rest]);
}

export async function companyTimeline(orgId: string, companyId: string, boxIds: string[]) {
  const c = await requireCompany(orgId, companyId);
  const people = await db.select({ id: crmCompanyContacts.contactId }).from(crmCompanyContacts).where(eq(crmCompanyContacts.companyId, companyId));
  const emails = await addressesOf(people.map((p) => p.id));
  const [acts, rest] = await Promise.all([activity(eq(crmActivity.companyId, companyId)), mailAndEvents(orgId, emails, c.domain, boxIds, null)]);
  return newestFirst([...acts, ...rest]);
}

/** Every address of a deal's people, for "Write" in the deal panel. */
export async function dealAddresses(dealId: string) {
  const people = await db.select({ id: crmDealContacts.contactId }).from(crmDealContacts).where(eq(crmDealContacts.dealId, dealId));
  return addressesOf(people.map((p) => p.id));
}

/** A client's own notes and calls, their deals' activity, and mail and meetings with them. */
export async function clientTimeline(orgId: string, contactId: string, boxIds: string[]) {
  const deals = await db.select({ id: crmDealContacts.dealId }).from(crmDealContacts).where(eq(crmDealContacts.contactId, contactId));
  const emails = await addressesOf([contactId]);
  const where = deals.length ? or(eq(crmActivity.contactId, contactId), inArray(crmActivity.dealId, deals.map((d) => d.id).slice(0, 80))) : eq(crmActivity.contactId, contactId);
  const [acts, rest] = await Promise.all([activity(and(eq(crmActivity.orgId, orgId), where)!), mailAndEvents(orgId, emails, "", boxIds, null)]);
  return newestFirst([...acts, ...rest]);
}
