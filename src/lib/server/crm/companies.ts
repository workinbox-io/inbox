/**
 * CRM companies: name, domain (one company per domain) and their people (contacts linked in crm_company_contacts).
 * A company found by a contact's address is made on the fly (`companyForEmail`), named from its domain.
 */
import { and, asc, contactEmails, contacts, crmCompanies, crmCompanyContacts, crmDeals, crmStages, db, eq, inArray, isNull, like, or, sql } from "@/db";
import { HttpError } from "@/lib/server/api";
import { cleanDomain, companyDomain, nameFromDomain } from "@/lib/crm/rules";
import type { CompanyInput } from "@/lib/validation-crm";

type Row = typeof crmCompanies.$inferSelect;
export type Company = Omit<Row, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
  people: number;
  openDeals: number;
  openValue: number;
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

async function stats(ids: string[]) {
  if (!ids.length) return new Map<string, { people: number; openDeals: number; openValue: number }>();
  const [people, deals] = await Promise.all([
    db.select({ id: crmCompanyContacts.companyId, n: sql<number>`count(*)` }).from(crmCompanyContacts).where(inArray(crmCompanyContacts.companyId, ids)).groupBy(crmCompanyContacts.companyId),
    db
      .select({ id: crmDeals.companyId, n: sql<number>`count(*)`, v: sql<number>`coalesce(sum(${crmDeals.value}), 0)` })
      .from(crmDeals)
      .innerJoin(crmStages, eq(crmStages.id, crmDeals.stageId))
      .where(and(inArray(crmDeals.companyId, ids), isNull(crmDeals.deletedAt), eq(crmStages.kind, "open")))
      .groupBy(crmDeals.companyId),
  ]);
  return new Map(ids.map((id) => {
    const d = deals.find((x) => x.id === id);
    return [id, { people: people.find((x) => x.id === id)?.n ?? 0, openDeals: d?.n ?? 0, openValue: d?.v ?? 0 }];
  }));
}

const out = (r: Row, s = { people: 0, openDeals: 0, openValue: 0 }): Company => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), ...s });

export async function listCompanies(orgId: string, q?: string, limit = 500) {
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const rows = await db
    .select()
    .from(crmCompanies)
    .where(and(eq(crmCompanies.orgId, orgId), pattern ? or(like(crmCompanies.name, pattern), like(crmCompanies.domain, pattern)) : undefined))
    .orderBy(asc(crmCompanies.name))
    .limit(limit);
  const s = await stats(rows.map((r) => r.id));
  return rows.map((r) => out(r, s.get(r.id)));
}

export async function requireCompany(orgId: string, id: string) {
  const [row] = await db.select().from(crmCompanies).where(and(eq(crmCompanies.id, id), eq(crmCompanies.orgId, orgId)));
  if (!row) throw new HttpError(404, "Company not found");
  return row;
}

export async function getCompany(orgId: string, id: string) {
  const row = await requireCompany(orgId, id);
  const people = await db
    .select({ id: contacts.id, name: contacts.name, title: contacts.title, emails: contacts.emails, phones: contacts.phones })
    .from(crmCompanyContacts)
    .innerJoin(contacts, eq(contacts.id, crmCompanyContacts.contactId))
    .where(eq(crmCompanyContacts.companyId, id))
    .orderBy(asc(contacts.name));
  return { ...out(row, (await stats([id])).get(id)), contacts: people };
}

async function assertDomainFree(orgId: string, domain: string, except?: string) {
  if (!domain) return;
  const [other] = await db.select({ id: crmCompanies.id, name: crmCompanies.name }).from(crmCompanies).where(and(eq(crmCompanies.orgId, orgId), eq(crmCompanies.domain, domain)));
  if (other && other.id !== except) throw new HttpError(409, "Another company already has this domain");
}

/** Links contacts to a company; a contact moves from its previous one. */
async function linkContacts(orgId: string, companyId: string, contactIds: string[]) {
  if (!contactIds.length) return;
  const ours = await db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.orgId, orgId), inArray(contacts.id, contactIds.slice(0, 90))));
  if (!ours.length) return;
  await db
    .insert(crmCompanyContacts)
    .values(ours.map((c) => ({ contactId: c.id, companyId })))
    .onConflictDoUpdate({ target: crmCompanyContacts.contactId, set: { companyId } });
}

/** Contacts with an address at the domain join the company (people from before it existed). */
async function adoptByDomain(orgId: string, companyId: string, domain: string) {
  if (!domain) return;
  const rows = await db
    .select({ id: contactEmails.contactId })
    .from(contactEmails)
    .leftJoin(crmCompanyContacts, eq(crmCompanyContacts.contactId, contactEmails.contactId))
    .where(and(eq(contactEmails.orgId, orgId), like(contactEmails.email, `%@${escapeLike(domain)}`), isNull(crmCompanyContacts.companyId)))
    .limit(90);
  await linkContacts(orgId, companyId, [...new Set(rows.map((r) => r.id))]);
}

export async function createCompany(orgId: string, input: CompanyInput, userId: string | null) {
  const domain = cleanDomain(input.domain || input.website || "");
  await assertDomainFree(orgId, domain);
  const id = crypto.randomUUID();
  await db.insert(crmCompanies).values({
    id,
    orgId,
    name: input.name,
    domain,
    industry: input.industry ?? "",
    size: input.size ?? "",
    website: input.website ?? (domain ? `https://${domain}` : ""),
    note: input.note ?? "",
    ownerId: input.ownerId ?? userId,
    createdBy: userId,
  });
  await linkContacts(orgId, id, input.contactIds ?? []);
  await adoptByDomain(orgId, id, domain);
  return getCompany(orgId, id);
}

export async function updateCompany(orgId: string, id: string, input: Partial<CompanyInput>) {
  const row = await requireCompany(orgId, id);
  const domain = input.domain !== undefined ? cleanDomain(input.domain) : row.domain;
  if (domain !== row.domain) await assertDomainFree(orgId, domain, id);
  const { contactIds, ...fields } = input;
  await db.update(crmCompanies).set({ ...fields, domain, updatedAt: new Date() }).where(eq(crmCompanies.id, id));
  if (contactIds) {
    await db.delete(crmCompanyContacts).where(and(eq(crmCompanyContacts.companyId, id)));
    await linkContacts(orgId, id, contactIds);
  }
  if (domain !== row.domain) await adoptByDomain(orgId, id, domain);
  return getCompany(orgId, id);
}

export async function deleteCompany(orgId: string, id: string) {
  const row = await requireCompany(orgId, id);
  await db.delete(crmCompanies).where(eq(crmCompanies.id, id));
  return row;
}

/** The company of an address: the contact's linked one, else the one with its domain, else a new one (free mail: none). */
export async function companyForEmail(orgId: string, email: string, userId: string | null, create = true) {
  const domain = companyDomain(email);
  if (!domain) return null;
  const [byDomain] = await db.select().from(crmCompanies).where(and(eq(crmCompanies.orgId, orgId), eq(crmCompanies.domain, domain)));
  if (byDomain) return byDomain;
  if (!create) return null;
  const c = await createCompany(orgId, { name: nameFromDomain(domain), domain }, userId);
  return requireCompany(orgId, c.id);
}

/** Company ids of contacts. */
export async function companiesOfContacts(contactIds: string[]) {
  if (!contactIds.length) return new Map<string, string>();
  const rows = await db.select().from(crmCompanyContacts).where(inArray(crmCompanyContacts.contactId, contactIds.slice(0, 90)));
  return new Map(rows.map((r) => [r.contactId, r.companyId]));
}
