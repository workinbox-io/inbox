/**
 * CRM clients: people (rows of `contacts`) the team looks after, with an owner, a follow-up rhythm, dates on the card,
 * requested documents (files in the client's Drive folder) and notes/calls. The org's settings (reminder defaults,
 * channels, document checklists) live here too.
 */
import { and, asc, contactEmails, contacts, crmActivity, crmClientDates, crmClientDocuments, crmClients, crmSettings, db, desc, eq, inArray, like, or, sql } from "@/db";
import type { CrmChannels, CrmDocTemplate } from "@/db/schema/crm";
import { HttpError } from "@/lib/server/api";
import { createContact } from "@/lib/server/contacts";
import { normalizeEmail } from "@/lib/contacts/rules";
import { followUp } from "@/lib/crm/reminders";
import { t } from "@/lib/i18n/panel";
import { createFolder, getItem, shareItem } from "@/lib/server/drive/items";
import type { OrgRole } from "@/lib/server/roles";
import { listDeals } from "./deals";
import { listTasks } from "./tasks";

export type CrmViewer = { orgId: string; userId: string | null; role: OrgRole };
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// ---- Settings ----

export async function getSettings(orgId: string) {
  const [row] = await db.select().from(crmSettings).where(eq(crmSettings.orgId, orgId));
  if (row) return row;
  await db.insert(crmSettings).values({ orgId }).onConflictDoNothing();
  const [made] = await db.select().from(crmSettings).where(eq(crmSettings.orgId, orgId));
  return made!;
}

export async function saveSettings(orgId: string, input: { followUpDays?: number; missingDocsDays?: number; channels?: CrmChannels; templates?: CrmDocTemplate[] }) {
  await getSettings(orgId);
  await db.update(crmSettings).set(input).where(eq(crmSettings.orgId, orgId));
  return getSettings(orgId);
}

// ---- Clients ----

export interface ClientRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  ownerId: string | null;
  status: "open" | "active" | "closed";
  followUpDays: number;
  ownDays: number | null;
  lastContactAt: number | null;
  /** When the next follow-up is due (ms). */
  dueAt: number;
  due: boolean;
  missingDocs: number;
  totalDocs: number;
  createdAt: number;
}

async function rows(orgId: string, where: ReturnType<typeof and>, limit = 1000): Promise<ClientRow[]> {
  const [settings, list] = await Promise.all([
    getSettings(orgId),
    db
      .select({ c: crmClients, name: contacts.name, emails: contacts.emails, phones: contacts.phones })
      .from(crmClients)
      .innerJoin(contacts, eq(contacts.id, crmClients.contactId))
      .where(and(eq(crmClients.orgId, orgId), where))
      .orderBy(asc(contacts.name))
      .limit(limit),
  ]);
  const ids = list.map((r) => r.c.contactId);
  const docs = new Map<string, { missing: number; total: number }>();
  for (let i = 0; i < ids.length; i += 90) {
    const part = await db
      .select({ id: crmClientDocuments.contactId, total: sql<number>`count(*)`, missing: sql<number>`sum(case when ${crmClientDocuments.receivedAt} is null then 1 else 0 end)` })
      .from(crmClientDocuments)
      .where(inArray(crmClientDocuments.contactId, ids.slice(i, i + 90)))
      .groupBy(crmClientDocuments.contactId);
    for (const d of part) docs.set(d.id, { missing: d.missing ?? 0, total: d.total });
  }
  const now = Date.now();
  return list.map(({ c, name, emails, phones }) => {
    const every = c.followUpDays ?? settings.followUpDays;
    const f = followUp(c.lastContactAt?.getTime() ?? null, c.createdAt.getTime(), every, now);
    return {
      id: c.contactId,
      name: name || emails[0]?.value.split("@")[0] || "",
      email: emails[0]?.value ?? "",
      phone: phones[0]?.value ?? "",
      ownerId: c.ownerId,
      status: c.status,
      followUpDays: every,
      ownDays: c.followUpDays,
      lastContactAt: c.lastContactAt?.getTime() ?? null,
      dueAt: f.dueAt,
      due: c.status !== "closed" && f.due,
      missingDocs: docs.get(c.contactId)?.missing ?? 0,
      totalDocs: docs.get(c.contactId)?.total ?? 0,
      createdAt: c.createdAt.getTime(),
    };
  });
}

export async function listClients(orgId: string, q: { ownerId?: string; q?: string; status?: string } = {}) {
  const pattern = q.q ? `%${escapeLike(q.q)}%` : null;
  return rows(
    orgId,
    and(
      q.ownerId ? eq(crmClients.ownerId, q.ownerId) : undefined,
      q.status === "closed" ? eq(crmClients.status, "closed") : q.status === "all" ? undefined : sql`${crmClients.status} != 'closed'`,
      pattern ? or(like(contacts.name, pattern), inArray(crmClients.contactId, db.select({ id: contactEmails.contactId }).from(contactEmails).where(and(eq(contactEmails.orgId, orgId), like(contactEmails.email, pattern))))) : undefined,
    ),
  );
}

async function requireClient(orgId: string, contactId: string) {
  const [row] = await db.select().from(crmClients).where(and(eq(crmClients.contactId, contactId), eq(crmClients.orgId, orgId)));
  if (!row) throw new HttpError(404, "Client not found");
  return row;
}

export async function getClient(orgId: string, contactId: string) {
  await requireClient(orgId, contactId);
  const [[row], [contact], dates, documents, deals, tasks] = await Promise.all([
    rows(orgId, eq(crmClients.contactId, contactId), 1),
    db.select({ title: contacts.title, company: contacts.company, emails: contacts.emails, phones: contacts.phones, note: contacts.note }).from(contacts).where(eq(contacts.id, contactId)),
    db.select().from(crmClientDates).where(eq(crmClientDates.contactId, contactId)).orderBy(asc(crmClientDates.date)),
    db.select().from(crmClientDocuments).where(eq(crmClientDocuments.contactId, contactId)).orderBy(asc(crmClientDocuments.position), asc(crmClientDocuments.requestedAt)),
    listDeals(orgId, { contactId, status: "all", limit: 50 }),
    listTasks(orgId, { contactId }),
  ]);
  const [client] = await db.select({ note: crmClients.note, driveFolderId: crmClients.driveFolderId }).from(crmClients).where(eq(crmClients.contactId, contactId));
  return {
    ...row!,
    note: client!.note,
    driveFolderId: client!.driveFolderId,
    contact: contact!,
    dates,
    documents: documents.map((d) => ({ ...d, requestedAt: d.requestedAt.getTime(), receivedAt: d.receivedAt?.getTime() ?? null })),
    deals,
    tasks,
  };
}

/** A client from an existing contact, or a new contact (found by address first). Already a client: returned as is. */
export async function createClient(v: CrmViewer, input: { contactId?: string; name?: string; email?: string; phone?: string; ownerId?: string | null; template?: string; followUpDays?: number | null }) {
  let contactId = input.contactId ?? null;
  if (contactId) {
    const [own] = await db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.id, contactId), eq(contacts.orgId, v.orgId)));
    if (!own) throw new HttpError(404, "Contact not found");
  } else {
    const email = input.email ? normalizeEmail(input.email) : null;
    if (input.email && !email) throw new HttpError(422, "Enter a valid e-mail address");
    const [found] = email ? await db.select({ id: contactEmails.contactId }).from(contactEmails).where(and(eq(contactEmails.orgId, v.orgId), eq(contactEmails.email, email))) : [];
    contactId = found?.id ?? (await createContact(v.orgId, { name: input.name ?? "", emails: email ? [{ value: email }] : [], phones: input.phone ? [{ value: input.phone }] : [] }, v.userId)).id;
  }
  await db
    .insert(crmClients)
    .values({ contactId, orgId: v.orgId, ownerId: input.ownerId === undefined ? v.userId : input.ownerId, followUpDays: input.followUpDays ?? null, createdBy: v.userId })
    .onConflictDoNothing();
  if (input.template) {
    const settings = await getSettings(v.orgId);
    const tpl = settings.templates.find((x) => x.name === input.template);
    if (tpl) await addDocuments(v.orgId, contactId, tpl.documents);
  }
  return getClient(v.orgId, contactId);
}

export async function updateClient(orgId: string, contactId: string, patch: { ownerId?: string | null; status?: "open" | "active" | "closed"; followUpDays?: number | null; note?: string }) {
  await requireClient(orgId, contactId);
  await db.update(crmClients).set(patch).where(eq(crmClients.contactId, contactId));
  return getClient(orgId, contactId);
}

/** Leaves the CRM; the contact, its mail and files stay. */
export async function removeClient(orgId: string, contactId: string) {
  await requireClient(orgId, contactId);
  await db.delete(crmClients).where(eq(crmClients.contactId, contactId));
}

/** A note, call or meeting with the client; it counts as contact. */
export async function logClientActivity(orgId: string, contactId: string, kind: "note" | "call" | "meeting", text: string, userId: string | null) {
  await requireClient(orgId, contactId);
  await db.batch([
    db.insert(crmActivity).values({ orgId, contactId, kind, actorId: userId, data: { text } }),
    db.update(crmClients).set({ lastContactAt: new Date() }).where(eq(crmClients.contactId, contactId)),
  ]);
}

// ---- Dates ----

export async function addDate(orgId: string, contactId: string, input: { label: string; date: string; yearly: boolean; remindDays: number }) {
  await requireClient(orgId, contactId);
  await db.insert(crmClientDates).values({ contactId, ...input });
}

export async function deleteDate(orgId: string, contactId: string, id: string) {
  await requireClient(orgId, contactId);
  await db.delete(crmClientDates).where(and(eq(crmClientDates.id, id), eq(crmClientDates.contactId, contactId)));
}

// ---- Documents ----

export async function addDocuments(orgId: string, contactId: string, names: string[]) {
  await requireClient(orgId, contactId);
  const have = new Set((await db.select({ name: crmClientDocuments.name }).from(crmClientDocuments).where(eq(crmClientDocuments.contactId, contactId))).map((d) => d.name.toLowerCase()));
  const fresh = [...new Set(names.map((n) => n.trim()).filter(Boolean))].filter((n) => !have.has(n.toLowerCase()));
  if (fresh.length) await db.insert(crmClientDocuments).values(fresh.map((name, i) => ({ contactId, name, position: have.size + i })));
}

/** Marks a document received (optionally with its file on Drive), or back to missing. */
export async function updateDocument(v: CrmViewer, contactId: string, id: string, patch: { received?: boolean; driveItemId?: string | null; name?: string }) {
  await requireClient(v.orgId, contactId);
  if (patch.driveItemId) await getItem({ orgId: v.orgId, userId: v.userId ?? "", role: v.role }, patch.driveItemId);
  const set: Partial<typeof crmClientDocuments.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.driveItemId !== undefined) set.driveItemId = patch.driveItemId;
  if (patch.received !== undefined || patch.driveItemId) set.receivedAt = patch.received === false ? null : new Date();
  await db.update(crmClientDocuments).set(set).where(and(eq(crmClientDocuments.id, id), eq(crmClientDocuments.contactId, contactId)));
}

export async function deleteDocument(orgId: string, contactId: string, id: string) {
  await requireClient(orgId, contactId);
  await db.delete(crmClientDocuments).where(and(eq(crmClientDocuments.id, id), eq(crmClientDocuments.contactId, contactId)));
}

/**
 * The client's folder on Drive: "Clients/<name>", both shared with the team (edit). Made on first use; a folder
 * that was deleted is made again.
 */
export async function clientFolder(v: CrmViewer, contactId: string) {
  const client = await requireClient(v.orgId, contactId);
  if (!v.userId) throw new HttpError(403, "Sign in to open the client's files");
  const dv = { orgId: v.orgId, userId: v.userId, role: v.role };
  const alive = async (id: string | null) => (id ? getItem(dv, id).then((i) => (i.trashed ? null : i.id), () => null) : null);
  let folderId = await alive(client.driveFolderId);
  if (folderId) return folderId;
  const settings = await getSettings(v.orgId);
  let rootId = await alive(settings.driveRootId);
  if (!rootId) {
    rootId = (await createFolder(dv, { name: t("Clients") })).id;
    await shareItem(dv, rootId, { sharing: "team", teamRole: "edit", people: [] });
    await db.update(crmSettings).set({ driveRootId: rootId }).where(eq(crmSettings.orgId, v.orgId));
  }
  const [c] = await db.select({ name: contacts.name, emails: contacts.emails }).from(contacts).where(eq(contacts.id, contactId));
  folderId = (await createFolder(dv, { parentId: rootId, name: c?.name || c?.emails[0]?.value || t("Client") })).id;
  await db.update(crmClients).set({ driveFolderId: folderId }).where(eq(crmClients.contactId, contactId));
  return folderId;
}

/** Clients for the reminder sweep: every org's open and active ones. */
export async function activeClients(limit = 5000) {
  return db
    .select({ c: crmClients, name: contacts.name, emails: contacts.emails })
    .from(crmClients)
    .innerJoin(contacts, eq(contacts.id, crmClients.contactId))
    .where(sql`${crmClients.status} != 'closed'`)
    .orderBy(desc(crmClients.createdAt))
    .limit(limit);
}

