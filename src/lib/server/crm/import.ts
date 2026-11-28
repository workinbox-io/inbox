/**
 * Deals from a CSV (the browser maps the columns and posts 200 rows a call) or from an old "Deals" collection (the
 * template `crm` in lib/collections/fields.ts), matched by field names. Stages by name, owners by e-mail or name,
 * contacts and companies found or made by address. Imports don't run automations.
 */
import { and, crmActivity, crmDealContacts, crmDeals, db, eq, member, user } from "@/db";
import { cleanContact } from "@/lib/contacts/rules";
import type { ImportInput } from "@/lib/validation-crm";
import { getCollection, listRecords, type CollectionViewer } from "@/lib/server/collections";
import { companyForEmail, createCompany, listCompanies } from "./companies";
import { contactForEmail } from "./deals";
import { listPipelines } from "./pipelines";

const norm = (s: string) => s.trim().toLowerCase();

export async function importRows(orgId: string, input: ImportInput, userId: string | null) {
  const pipelines = await listPipelines(orgId);
  const p = pipelines.find((x) => x.id === input.pipelineId) ?? pipelines[0]!;
  const people = await db.select({ id: user.id, name: user.name, email: user.email }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, orgId));
  const companies = new Map((await listCompanies(orgId)).map((c) => [norm(c.name), c.id]));
  const firstOpen = p.stages.find((s) => s.kind === "open") ?? p.stages[0]!;
  let added = 0;
  const failed: { row: number; error: string }[] = [];
  for (const [i, r] of input.rows.entries()) {
    try {
      const stage = (r.stage && p.stages.find((s) => norm(s.name) === norm(r.stage!))) || firstOpen;
      const owner = r.owner ? people.find((x) => norm(x.email) === norm(r.owner!) || norm(x.name) === norm(r.owner!)) : null;
      const email = r.email && cleanContact({ emails: [{ value: r.email }] }).emails[0]?.value;
      let companyId = r.company ? companies.get(norm(r.company)) ?? null : null;
      if (!companyId && email) companyId = (await companyForEmail(orgId, email, userId))?.id ?? null;
      if (!companyId && r.company) {
        companyId = (await createCompany(orgId, { name: r.company }, userId)).id;
        companies.set(norm(r.company), companyId);
      }
      const contactId = email ? await contactForEmail(orgId, email, r.name, userId) : null;
      const id = crypto.randomUUID();
      const now = new Date();
      await db.batch([
        db.insert(crmDeals).values({
          id,
          orgId,
          pipelineId: p.id,
          stageId: stage.id,
          title: r.title,
          value: r.value ?? 0,
          ownerId: owner?.id ?? userId,
          companyId,
          expectedClose: r.expectedClose ?? null,
          note: r.note ?? "",
          source: "import",
          closedAt: stage.kind === "open" ? null : now,
          createdBy: userId,
        }),
        db.insert(crmActivity).values({ orgId, dealId: id, kind: "created", actorId: userId, data: { to: stage.id, import: true } }),
        ...(contactId ? [db.insert(crmDealContacts).values({ dealId: id, contactId })] : []),
      ]);
      added++;
    } catch (e) {
      failed.push({ row: i, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { added, failed };
}

/** Rows of a collection, its fields read by the names of the old CRM template (and their Polish names). */
export async function rowsFromCollection(v: CollectionViewer, collectionId: string): Promise<ImportInput["rows"]> {
  const c = await getCollection(v, collectionId, "view");
  const field = (...names: string[]) => c.fields.find((f) => names.includes(norm(f.name)))?.id;
  const f = {
    stage: field("stage", "status", "etap"),
    company: field("company", "firma"),
    value: field("value", "amount", "wartość", "kwota"),
    owner: field("owner", "właściciel", "opiekun"),
    email: c.fields.find((x) => x.type === "email")?.id,
    close: field("close date", "expected close", "data zamknięcia"),
  };
  const people = new Map((await db.select({ id: user.id, email: user.email }).from(user).innerJoin(member, eq(member.userId, user.id)).where(and(eq(member.organizationId, v.orgId)))).map((p) => [p.id, p.email]));
  const { records } = await listRecords(v.orgId, c, { limit: 1000, offset: 0 } as Parameters<typeof listRecords>[2]);
  const str = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");
  return records.map((r) => {
    const val = (k?: string) => (k ? r.values[k] : undefined);
    const value = val(f.value);
    return {
      title: r.title || "—",
      stage: str(val(f.stage)) || undefined,
      company: str(val(f.company)) || undefined,
      value: typeof value === "number" ? Math.round(value * 100) : undefined,
      owner: people.get(str(val(f.owner))) || undefined,
      email: str(val(f.email)) || undefined,
      expectedClose: /^\d{4}-\d{2}-\d{2}$/.test(str(val(f.close))) ? str(val(f.close)) : undefined,
    };
  });
}

