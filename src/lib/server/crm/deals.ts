/**
 * CRM deals: list (board), get, create (also from a mail: the sender becomes a contact and their company),
 * change (every field change and stage move lands in crm_activity), bulk moves, soft delete. Writes publish
 * `{ type: "crm" }` so open boards refetch, and queue `crm.automation` for the org's rules.
 */
import { and, asc, contactEmails, contacts, crmActivity, crmCompanies, crmDealContacts, crmDeals, crmStages, db, desc, eq, inArray, isNotNull, isNull, like, sql } from "@/db";
import type { CrmActivityKind } from "@/db/schema/crm";
import { HttpError } from "@/lib/server/api";
import { createContact } from "@/lib/server/contacts";
import { normalizeEmail } from "@/lib/contacts/rules";
import { publish } from "@/lib/server/chat/sync";
import { enqueue } from "@/lib/server/queue";
import type { DealCreate, DealList, DealPatch } from "@/lib/validation-crm";
import { companiesOfContacts, companyForEmail } from "./companies";
import { pickStage, requirePipeline } from "./pipelines";

type Row = typeof crmDeals.$inferSelect;
export interface DealPerson {
  id: string;
  name: string;
  email: string;
  role: string;
}
export type Deal = Omit<Row, "createdAt" | "updatedAt" | "stageChangedAt" | "closedAt" | "nextStepAt" | "deletedAt" | "lastClientMailAt" | "nudgedAt"> & {
  createdAt: number;
  updatedAt: number;
  stageChangedAt: number;
  closedAt: number | null;
  nextStepAt: number | null;
  deletedAt: number | null;
  lastClientMailAt: number | null;
  companyName: string | null;
  companyDomain: string | null;
  people: DealPerson[];
};

const ms = (d: Date | null) => (d ? d.getTime() : null);
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

async function shape(rows: Row[]): Promise<Deal[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const companyIds = [...new Set(rows.map((r) => r.companyId).filter((x): x is string => !!x))];
  const [people, companies] = await Promise.all([
    chunked(ids, (part) =>
      db
        .select({ dealId: crmDealContacts.dealId, id: contacts.id, name: contacts.name, emails: contacts.emails, role: crmDealContacts.role })
        .from(crmDealContacts)
        .innerJoin(contacts, eq(contacts.id, crmDealContacts.contactId))
        .where(inArray(crmDealContacts.dealId, part)),
    ),
    chunked(companyIds, (part) => db.select({ id: crmCompanies.id, name: crmCompanies.name, domain: crmCompanies.domain }).from(crmCompanies).where(inArray(crmCompanies.id, part))),
  ]);
  return rows.map(({ nudgedAt: _n, ...r }) => {
    const company = companies.find((c) => c.id === r.companyId);
    return {
      ...r,
      createdAt: r.createdAt.getTime(),
      updatedAt: r.updatedAt.getTime(),
      stageChangedAt: r.stageChangedAt.getTime(),
      closedAt: ms(r.closedAt),
      nextStepAt: ms(r.nextStepAt),
      deletedAt: ms(r.deletedAt),
      lastClientMailAt: ms(r.lastClientMailAt),
      companyName: company?.name ?? null,
      companyDomain: company?.domain || null,
      people: people.filter((p) => p.dealId === r.id).map((p) => ({ id: p.id, name: p.name, email: p.emails[0]?.value ?? "", role: p.role })),
    };
  });
}

/** D1 allows 100 bound parameters per query. */
async function chunked<T>(ids: string[], run: (part: string[]) => Promise<T[]>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 90) out.push(...(await run(ids.slice(i, i + 90))));
  return out;
}

export async function listDeals(orgId: string, q: DealList) {
  const conds = [eq(crmDeals.orgId, orgId), q.trash ? isNotNull(crmDeals.deletedAt) : isNull(crmDeals.deletedAt)];
  if (q.pipelineId) conds.push(eq(crmDeals.pipelineId, q.pipelineId));
  if (q.stageId) conds.push(eq(crmDeals.stageId, q.stageId));
  if (q.ownerId) conds.push(eq(crmDeals.ownerId, q.ownerId));
  if (q.companyId) conds.push(eq(crmDeals.companyId, q.companyId));
  if (q.status !== "all") conds.push(eq(crmStages.kind, q.status));
  if (q.ids) conds.push(inArray(crmDeals.id, q.ids.split(",").slice(0, 90)));
  if (q.q) conds.push(like(crmDeals.title, `%${escapeLike(q.q)}%`));
  let contactIds = q.contactId ? [q.contactId] : [];
  if (q.email) {
    const email = normalizeEmail(q.email);
    const [row] = email ? await db.select({ id: contactEmails.contactId }).from(contactEmails).where(and(eq(contactEmails.orgId, orgId), eq(contactEmails.email, email))) : [];
    if (!row) return [];
    contactIds = [row.id];
  }
  if (contactIds.length) conds.push(inArray(crmDeals.id, db.select({ id: crmDealContacts.dealId }).from(crmDealContacts).where(inArray(crmDealContacts.contactId, contactIds))));
  const rows = await db
    .select({ d: crmDeals })
    .from(crmDeals)
    .innerJoin(crmStages, eq(crmStages.id, crmDeals.stageId))
    .where(and(...conds))
    .orderBy(asc(crmDeals.position))
    .limit(q.limit);
  return shape(rows.map((r) => r.d));
}

export async function requireDeal(orgId: string, id: string, withDeleted = false) {
  const [row] = await db.select().from(crmDeals).where(and(eq(crmDeals.id, id), eq(crmDeals.orgId, orgId), withDeleted ? undefined : isNull(crmDeals.deletedAt)));
  if (!row) throw new HttpError(404, "Deal not found");
  return row;
}

export async function getDeal(orgId: string, id: string, withDeleted = false) {
  return (await shape([await requireDeal(orgId, id, withDeleted)]))[0];
}

/** Our contacts among `ids` (other orgs' ids are dropped). */
async function ownContacts(orgId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.orgId, orgId), inArray(contacts.id, ids.slice(0, 50))));
  return rows.map((r) => r.id);
}

/** The contact with this address, made when missing. */
export async function contactForEmail(orgId: string, email: string, name: string | undefined, userId: string | null) {
  const addr = normalizeEmail(email);
  if (!addr) throw new HttpError(422, "Enter a valid e-mail address");
  const [row] = await db.select({ id: contactEmails.contactId }).from(contactEmails).where(and(eq(contactEmails.orgId, orgId), eq(contactEmails.email, addr)));
  if (row) return row.id;
  return (await createContact(orgId, { name: name ?? "", emails: [{ value: addr }] }, userId)).id;
}

const log = (orgId: string, dealId: string, kind: CrmActivityKind, actorId: string | null, data: Record<string, unknown> = {}) =>
  db.insert(crmActivity).values({ orgId, dealId, kind, actorId, data });

export function announce(orgId: string, dealIds: string[], by: string | null, deleted = false) {
  return publish(orgId, { type: "crm", dealIds, deleted, by }).catch(() => undefined);
}

export async function createDeal(orgId: string, input: DealCreate, userId: string | null) {
  const pipeline = await requirePipeline(orgId, input.pipelineId);
  const stage = pickStage(pipeline, input.stageId);
  let contactIds = await ownContacts(orgId, input.contactIds ?? []);
  let companyId = input.companyId ?? null;
  if (input.contactEmail) {
    contactIds = [...new Set([await contactForEmail(orgId, input.contactEmail, input.contactName, userId), ...contactIds])];
    if (!companyId) companyId = (await companyForEmail(orgId, input.contactEmail, userId))?.id ?? null;
  }
  if (!companyId && contactIds.length) companyId = (await companiesOfContacts(contactIds)).get(contactIds[0]) ?? null;
  if (companyId) await assertCompany(orgId, companyId);
  const id = crypto.randomUUID();
  const now = new Date();
  const closed = stage.kind !== "open";
  await db.batch([
    db.insert(crmDeals).values({
      id,
      orgId,
      pipelineId: pipeline.id,
      stageId: stage.id,
      title: input.title,
      value: input.value,
      currency: input.currency ?? (await orgCurrency(orgId)),
      ownerId: input.ownerId === undefined ? userId : input.ownerId,
      companyId,
      expectedClose: input.expectedClose ?? null,
      nextStep: input.nextStep ?? "",
      nextStepAt: input.nextStepAt ? new Date(input.nextStepAt) : null,
      note: input.note ?? "",
      lostReason: input.lostReason ?? "",
      source: input.source ?? "manual",
      stageChangedAt: now,
      closedAt: closed ? now : null,
      createdBy: userId,
    }),
    log(orgId, id, "created", userId, { to: stage.id }),
    ...contactIds.map((contactId) => db.insert(crmDealContacts).values({ dealId: id, contactId })),
  ]);
  await announce(orgId, [id], userId);
  await queueRules(orgId, id, { on: "created" });
  if (stage.kind !== "open") await queueRules(orgId, id, { on: stage.kind });
  return getDeal(orgId, id);
}

async function assertCompany(orgId: string, companyId: string) {
  const [c] = await db.select({ id: crmCompanies.id }).from(crmCompanies).where(and(eq(crmCompanies.id, companyId), eq(crmCompanies.orgId, orgId)));
  if (!c) throw new HttpError(422, "Company not found");
}

/** The currency of the org's latest deal, EUR for the first. shortcut: one currency per org, add a setting when asked. */
async function orgCurrency(orgId: string) {
  const [row] = await db.select({ c: crmDeals.currency }).from(crmDeals).where(eq(crmDeals.orgId, orgId)).orderBy(desc(crmDeals.createdAt)).limit(1);
  return row?.c ?? "EUR";
}

const LOGGED: (keyof DealPatch)[] = ["title", "value", "ownerId", "companyId", "expectedClose", "nextStep", "lostReason"];

export async function updateDeal(orgId: string, id: string, patch: DealPatch, userId: string | null) {
  const row = await requireDeal(orgId, id);
  const { contactIds, stageId, nextStepAt, position, ...fields } = patch;
  if (fields.companyId) await assertCompany(orgId, fields.companyId);
  const set: Partial<typeof crmDeals.$inferInsert> = { ...fields, updatedAt: new Date() };
  if (position !== undefined) set.position = position;
  if (nextStepAt !== undefined) set.nextStepAt = nextStepAt ? new Date(nextStepAt) : null;
  const stmts: ReturnType<typeof log>[] = [];
  let moved: { kind: string } | null = null;
  if (stageId && stageId !== row.stageId) {
    const [stage] = await db.select().from(crmStages).where(and(eq(crmStages.id, stageId), eq(crmStages.pipelineId, row.pipelineId)));
    if (!stage) throw new HttpError(422, "Stage not found");
    set.stageId = stageId;
    set.stageChangedAt = new Date();
    set.closedAt = stage.kind === "open" ? null : new Date();
    set.nudgedAt = null;
    stmts.push(log(orgId, id, stage.kind === "open" ? "stage" : stage.kind, userId, { from: row.stageId, to: stageId }));
    moved = stage;
  }
  for (const k of LOGGED) {
    const v = (fields as Record<string, unknown>)[k];
    if (v !== undefined && v !== (row as Record<string, unknown>)[k]) stmts.push(log(orgId, id, "field", userId, { field: k, from: (row as Record<string, unknown>)[k], to: v }));
  }
  const batch = [db.update(crmDeals).set(set).where(eq(crmDeals.id, id)), ...stmts] as const;
  if (contactIds) {
    const own = await ownContacts(orgId, contactIds);
    await db.batch([...batch, db.delete(crmDealContacts).where(eq(crmDealContacts.dealId, id)), ...own.map((contactId) => db.insert(crmDealContacts).values({ dealId: id, contactId }))]);
  } else await db.batch(batch);
  await announce(orgId, [id], userId);
  if (moved) {
    await queueRules(orgId, id, { on: "stage", stageId });
    if (moved.kind !== "open") await queueRules(orgId, id, { on: moved.kind as "won" | "lost" });
  }
  return getDeal(orgId, id);
}

export async function addActivity(orgId: string, dealId: string, kind: "note" | "call" | "meeting", text: string, userId: string | null) {
  await requireDeal(orgId, dealId);
  await db.batch([log(orgId, dealId, kind, userId, { text }), db.update(crmDeals).set({ updatedAt: new Date(), nudgedAt: null }).where(eq(crmDeals.id, dealId))]);
  await announce(orgId, [dealId], userId);
}

export async function batchDeals(orgId: string, input: { ids: string[]; action: "move" | "owner" | "delete" | "restore" | "purge"; stageId?: string; ownerId?: string | null; positions?: number[] }, userId: string | null) {
  const ids = input.ids;
  const own = await chunked(ids, (part) => db.select({ id: crmDeals.id }).from(crmDeals).where(and(eq(crmDeals.orgId, orgId), inArray(crmDeals.id, part))));
  const ok = new Set(own.map((r) => r.id));
  const failed = ids.filter((id) => !ok.has(id));
  const done: string[] = [];
  for (const [i, id] of ids.entries()) {
    if (!ok.has(id)) continue;
    if (input.action === "move") await updateDeal(orgId, id, { stageId: input.stageId, position: input.positions?.[i] }, userId);
    else if (input.action === "owner") await updateDeal(orgId, id, { ownerId: input.ownerId ?? null }, userId);
    done.push(id);
  }
  if (input.action === "delete" || input.action === "restore" || input.action === "purge") {
    const list = [...ok];
    await chunked(list, async (part) => {
      if (input.action === "purge") await db.delete(crmDeals).where(and(inArray(crmDeals.id, part), isNotNull(crmDeals.deletedAt)));
      else await db.update(crmDeals).set({ deletedAt: input.action === "delete" ? new Date() : null }).where(inArray(crmDeals.id, part));
      return [];
    });
    done.push(...list);
    await announce(orgId, list, userId, input.action !== "restore");
  }
  return { done, failed };
}

/** Deals in the trash longer than 30 days go for good (daily). */
export async function purgeDealTrash(now = Date.now()) {
  await db.delete(crmDeals).where(and(isNotNull(crmDeals.deletedAt), sql`${crmDeals.deletedAt} < ${now - 30 * 86_400_000}`));
}

export async function queueRules(orgId: string, dealId: string, event: { on: "created" | "won" | "lost" } | { on: "stage"; stageId?: string }) {
  await enqueue("crm.automation", { orgId, dealId, event }).catch(() => undefined);
}

/** Deals a contact or any address takes part in, for mail's sender panel and Contacts. */
export async function dealsOfEmail(orgId: string, email: string) {
  return listDeals(orgId, { email, status: "all", limit: 20 });
}


/** Adds a person by address (a contact is made when missing) and, when the deal has none, their company. */
export async function addDealPerson(orgId: string, dealId: string, email: string, name: string | undefined, userId: string | null) {
  const deal = await requireDeal(orgId, dealId);
  const contactId = await contactForEmail(orgId, email, name, userId);
  const companyId = deal.companyId ?? (await companyForEmail(orgId, email, userId))?.id ?? null;
  await db.batch([
    db.insert(crmDealContacts).values({ dealId, contactId }).onConflictDoNothing(),
    db.update(crmDeals).set({ companyId, updatedAt: new Date() }).where(eq(crmDeals.id, dealId)),
  ]);
  await announce(orgId, [dealId], userId);
  return getDeal(orgId, dealId);
}
