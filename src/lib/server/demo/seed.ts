/**
 * The public demo: one fresh org per visitor (`/demo`), built from `content.ts` (or `content-pl.ts`) through the apps' own server functions,
 * deleted after a day (daily task `demo`). The same build makes the org the marketing screenshots are taken in.
 * Demo orgs are marked by their slug (`demo-…`); their domain ends in `.example`, which can never receive real mail.
 */
import { createDeal } from "@/lib/server/crm/deals";
import { createCompany } from "@/lib/server/crm/companies";
import { createPipeline, requirePipeline } from "@/lib/server/crm/pipelines";
import { createTask } from "@/lib/server/crm/tasks";
import { companyDomain } from "@/lib/crm/rules";
import { addDate, addDocuments, createClient, getSettings as getCrmSettings } from "@/lib/server/crm/clients";
import { sweepClientsOf } from "@/lib/server/crm/reminders";
import { withLocale } from "@/lib/server/i18n";
import { env } from "cloudflare:workers";
import {
  and, chatMessages, collectionRecords, count, db, eq, gte, inArray, kbChunks, kbDocuments, like, lt, mailboxAccess, mailboxes, mailDomains, mailThreads, member, organization, subscriptions, user,
  crmDeals,
  crmClients,
  crmClientDocuments,
  crmActivity,
} from "@/db";
import { personalCalendar } from "@/lib/server/calendar/access";
import { createEvent, rsvp } from "@/lib/server/calendar/events";
import { meetingNote } from "@/lib/server/calendar/meeting-notes";
import { createChannel, openDm, patchChannel } from "@/lib/server/chat/channels";
import { patchMessage, sendMessage } from "@/lib/server/chat/messages";
import { addRelation } from "@/lib/server/collection-relations";
import { createAutomation } from "@/lib/server/collection-automations";
import { createRecurrence } from "@/lib/server/collection-planning";
import { createView } from "@/lib/server/collection-views";
import { addComment, addLink, createCollection, createRecord, updateCollection, type Collection } from "@/lib/server/collections";
import { importContacts } from "@/lib/server/contacts";
import { createFolder as createDriveFolder, shareItem } from "@/lib/server/drive/items";
import { putFile } from "@/lib/server/drive/uploads";
import { setSignatureBrand, updateOwnMailbox } from "@/lib/server/mail/admin";
import { saveAutoReply } from "@/lib/server/mail/auto-reply";
import { viewerMailboxes, type Mailbox } from "@/lib/server/mail/access";
import { saveDraft } from "@/lib/server/mail/drafts";
import { assignLabel, saveFilter, saveLabel, saveTemplate } from "@/lib/server/mail/filters";
import { handleOrgMail } from "@/lib/server/mail/store";
import { createFolder as createNoteFolder, createNote, shareNote } from "@/lib/server/notes/notes";
import { deleteOrganization } from "@/lib/server/org";
import type { CollectionField } from "@/lib/collections/fields";
import { chunkText } from "@/lib/knowledge/rules";
import { refToken } from "@/lib/mentions";
import * as EN from "./content";
import * as PL from "./content-pl";
import { pdf } from "./files";
import { DEMO_SLUG, isDemoSlug } from "./guard";

/** Demo orgs live this long, then the daily task deletes them. */
export const DEMO_TTL_MS = 24 * 3_600_000;

type Role = "owner" | "member";
type PersonKey = EN.PersonKey;
/** One story per language, the same shape (a missing or different export fails the typecheck here). */
type Story = typeof EN;
export const DEMO_LOCALES = ["en", "pl"] as const;
export type DemoLocale = (typeof DEMO_LOCALES)[number];
const STORIES: Record<DemoLocale, Story> = { en: EN, pl: PL };
type Viewer = { orgId: string; userId: string; role: Role };

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

/**
 * Builds a demo org and returns it with the visitor (Anna). `domain` is for the screenshots (dev only): a fixed
 * domain replaces the demo org that had it.
 */
export async function createDemoOrg(opts: { domain?: string; locale?: DemoLocale } = {}) {
  const C = STORIES[opts.locale ?? "en"];
  const domain = (opts.domain ?? `acme-${hex(3)}.example`).toLowerCase();
  if (opts.domain) {
    const [old] = await db.select({ orgId: mailDomains.orgId }).from(mailDomains).where(eq(mailDomains.domain, domain));
    if (old) await deleteDemoOrg(old.orgId);
  }
  const orgId = crypto.randomUUID();
  const domainId = crypto.randomUUID();
  const supportId = crypto.randomUUID();
  const ids = Object.fromEntries(Object.keys(C.PEOPLE).map((k) => [k, crypto.randomUUID()])) as Record<PersonKey, string>;
  const people = Object.entries(C.PEOPLE) as [PersonKey, (typeof C.PEOPLE)[PersonKey]][];
  const address = (local: string) => `${local}@${domain}`;
  // Written directly: no passwords (the visitor gets a session, nobody else signs in), no Paddle (a plan row without a
  // Paddle subscription is never billed or synced), no seat jobs.
  await db.batch([
    db.insert(organization).values({ id: orgId, name: C.ORG_NAME, slug: `${DEMO_SLUG}${orgId.slice(0, 8)}` }),
    db.insert(subscriptions).values({ orgId, plan: "business", status: "active" }),
    db.insert(mailDomains).values({ id: domainId, orgId, domain, status: "active" }),
    ...people.flatMap(([key, p]) => [
      db.insert(user).values({ id: ids[key], name: p.name, email: address(p.local), emailVerified: true, locale: opts.locale === "pl" ? "pl" : null }),
      db.insert(member).values({ id: crypto.randomUUID(), organizationId: orgId, userId: ids[key], role: p.role }),
      db.insert(mailboxes).values({
        orgId, domainId, address: address(p.local), kind: "personal", userId: ids[key], displayName: p.name,
        signatureCard: { name: p.name, role: p.title, phone: "" },
      }),
    ]),
    db.insert(mailboxes).values({ id: supportId, orgId, domainId, address: address(C.SUPPORT), kind: "shared", displayName: C.SUPPORT_NAME }),
    ...(["anna", "diana", "tomasz"] as const).map((k) => db.insert(mailboxAccess).values({ mailboxId: supportId, userId: ids[k] })),
  ]);
  const as = (key: PersonKey): Viewer => ({ orgId, userId: ids[key], role: C.PEOPLE[key].role });
  const ctx = { C, orgId, domain, ids, as, address, locale: opts.locale ?? "en" };

  await seedMail(ctx);
  const drive = await seedDrive(ctx);
  await importContacts(orgId, C.CONTACTS.map(([name, company, title, email, phone]) => ({
    name, company, title, note: "", emails: [{ value: email, label: "work" }], phones: phone ? [{ value: phone, label: "work" }] : [], groups: [C.CONTACT_GROUP],
  })), ids.anna);
  const events = await seedCalendar(ctx);
  const tasks = await seedCollections(ctx);
  const notes = await seedNotes(ctx, { file: drive.contract, event: events.kickoff, record: tasks.copy });
  const channelId = await seedChat(ctx, { file: drive.brief, note: notes.client });
  // After the records, so the rule doesn't fire on the story's own writes.
  const status = tasks.collection.fields[0]!.id;
  await createAutomation(ctx.as("marek"), tasks.collection.id, { trigger: { on: "changed", field: status, value: C.TASK_DONE }, action: { kind: "chat", channelId } });
  await seedKnowledge(ctx);
  return { orgId, domain, userId: ids.anna, ownerId: ids.marek };
}

type Ctx = { C: Story; orgId: string; domain: string; ids: Record<PersonKey, string>; as: (k: PersonKey) => Viewer; address: (local: string) => string; locale: DemoLocale };

/** One message as an .eml (plain text, an optional PDF), placed by the import path: dated, flagged, no rules or pings. */
async function deliver(ctx: Ctx, mail: { fromName: string; from: string; to: string; subject: string; text: string; date: Date; messageId: string; inReplyTo?: string; attach?: string; auto?: boolean }, flags: { unread?: boolean; starred?: boolean; spam?: boolean }) {
  const C = ctx.C;
  const head = [
    `From: ${mail.fromName} <${mail.from}>`, `To: ${mail.to}`, `Subject: ${mail.subject}`, `Date: ${mail.date.toUTCString()}`,
    `Message-ID: ${mail.messageId}`, ...(mail.inReplyTo ? [`In-Reply-To: ${mail.inReplyTo}`, `References: ${mail.inReplyTo}`] : []), ...(mail.auto ? ["Auto-Submitted: auto-replied"] : []), "MIME-Version: 1.0",
  ];
  const utf8 = "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit";
  let body: string;
  if (mail.attach) {
    const file = C.fileBody(mail.attach);
    const b64 = btoa(String.fromCharCode(...file.bytes)).replace(/.{76}/g, "$&\r\n");
    body = [
      'Content-Type: multipart/mixed; boundary="demo"', "", "--demo", utf8, "", mail.text, "--demo",
      `Content-Type: ${file.type}; name="${mail.attach}"`, `Content-Disposition: attachment; filename="${mail.attach}"`, "Content-Transfer-Encoding: base64", "", b64, "--demo--", "",
    ].join("\r\n");
  } else body = `${utf8}\r\n\r\n${mail.text}\r\n`;
  const raw = new TextEncoder().encode(`${head.join("\r\n")}\r\n${body}`);
  const headers = new Headers({ from: mail.from, to: mail.to, subject: mail.subject, date: mail.date.toUTCString(), "message-id": mail.messageId, ...(mail.auto ? { "auto-submitted": "auto-replied" } : {}) });
  let rejected: string | null = null;
  await handleOrgMail(
    { to: mail.to.replace(/^.*<|>$/g, ""), from: mail.from, raw: new Blob([raw]).stream(), rawSize: raw.byteLength, headers, setReject: (r: string) => void (rejected = r) },
    { date: mail.date, archived: false, flags: { unread: !!flags.unread, starred: !!flags.starred, spam: !!flags.spam, archived: false, trashed: false } },
  );
  if (rejected) throw new Error(`demo mail "${mail.subject}": ${rejected}`);
}

async function seedMail(ctx: Ctx) {
  const C = ctx.C;
  const local = (s: string) => (s.includes("@") ? s : ctx.address(s));
  for (const mail of C.MAIL) {
    const to = ctx.address(mail.to);
    const messageId = `<${crypto.randomUUID()}@demo>`;
    await deliver(ctx, { ...mail, from: local(mail.from), to, date: minutesAgo(mail.ago), messageId }, mail);
    if (mail.reply) {
      const name = mail.to === C.SUPPORT ? C.SUPPORT_NAME : C.PEOPLE.anna.name;
      await deliver(ctx, {
        fromName: name, from: to, to: `${mail.fromName} <${local(mail.from)}>`, subject: mail.subject.startsWith("Re:") ? mail.subject : `Re: ${mail.subject}`,
        text: mail.reply.text, date: minutesAgo(mail.reply.ago), messageId: `<${crypto.randomUUID()}@demo>`, inReplyTo: messageId,
      }, {});
    }
  }
  // The newest message of a thread with a reply is ours, but the story wants the thread at its last incoming time.
  const anna = await viewerMailboxes(ctx.as("anna"));
  const box = (address: string) => anna.find((b) => b.address === address)!;
  const annaBox = box(ctx.address("anna"));
  const supportBox = box(ctx.address(C.SUPPORT));
  const thread = async (mailbox: Mailbox, subject: string) => {
    const [row] = await db.select({ id: mailThreads.id }).from(mailThreads).where(and(eq(mailThreads.mailboxId, mailbox.id), like(mailThreads.subject, `%${subject.replace(/^Re: /, "")}`)));
    if (!row) throw new Error(`demo thread "${subject}" missing`);
    return row.id;
  };

  for (const name of C.LABELS) {
    const label = (await saveLabel(anna, { mailboxId: annaBox.id, name }))!;
    const threadIds = await Promise.all(C.MAIL.filter((m) => m.label === name).map((m) => thread(annaBox, m.subject)));
    if (threadIds.length) await assignLabel(anna, { labelId: label.id, threadIds, remove: false });
    if (name === C.LABELS[0])
      await saveFilter(anna, { mailboxId: annaBox.id, name: C.FILTER_NAME, position: 0, enabled: true, conditions: [{ field: "from", value: "brightloop.io" }], actions: { labelId: label.id } });
  }
  await saveTemplate(anna, { mailboxId: supportBox.id, ...C.TEMPLATES.support });
  await saveTemplate(anna, { mailboxId: annaBox.id, ...C.TEMPLATES.anna });
  await setSignatureBrand(ctx.orgId, { company: C.ORG_NAME, website: "https://workinbox.io", color: "#ff6b5b", footer: C.SIGNATURE_FOOTER });
  await updateOwnMailbox([annaBox.id], annaBox.id, { signatureCard: { name: C.PEOPLE.anna.name, role: C.PEOPLE.anna.title, phone: "+48 600 100 200" } });

  // Marek's out-of-office, on for two days (his reply to Anna is in MAIL).
  const marekBoxes = await viewerMailboxes(ctx.as("marek"));
  await saveAutoReply(marekBoxes, {
    mailboxId: marekBoxes.find((b) => b.address === ctx.address("marek"))!.id, enabled: true, ...C.OUT_OF_OFFICE,
    startsAt: minutesAgo(120), endsAt: minutesAgo(-2 * 1440),
  });

  // Drafts: one of Anna's own, one an AI app left, and Diana answering in support@ ("Draft by Diana").
  const owner = (k: PersonKey) => viewerMailboxes(ctx.as(k)).then((boxes) => ({ orgId: ctx.orgId, userId: ctx.ids[k], boxes }));
  const base = { cc: [], mode: "new" as const };
  const { own, ai, support } = C.DRAFTS;
  await saveDraft(await owner("anna"), `d-${crypto.randomUUID()}`, { ...base, from: annaBox.address, to: [own.to], subject: own.subject, text: own.text });
  await saveDraft(await owner("anna"), `d-${crypto.randomUUID()}`, { ...base, from: annaBox.address, to: [ai.to], subject: ai.subject, text: ai.text }, { source: "ai", via: "Claude" });
  const oliver = await thread(supportBox, support.thread);
  const diana = await owner("diana");
  await saveDraft(diana, oliver, { ...base, mode: "reply", from: supportBox.address, to: [support.to], subject: `Re: ${support.thread}`, text: support.text });
}

async function seedDrive(ctx: Ctx) {
  const C = ctx.C;
  const anna = ctx.as("anna");
  const folders = new Map<string, string>();
  for (const name of C.FOLDERS) {
    // The shared folder is Diana's, so Anna sees "Shared with me" too.
    const v = name === C.SHARED_FOLDER ? ctx.as("diana") : anna;
    const folder = await createDriveFolder(v, { name });
    if (name === C.SHARED_FOLDER) await shareItem(v, folder.id, { sharing: "team", teamRole: "edit", people: [] });
    folders.set(name, folder.id);
  }
  const ids = new Map<string, string>();
  for (const [name, folder] of C.FILES) {
    const { bytes, type } = C.fileBody(name);
    const v = folder === C.SHARED_FOLDER ? ctx.as("diana") : anna;
    const item = await putFile(v, { name, parentId: folder ? folders.get(folder)! : null, size: bytes.byteLength, mediaType: type }, new Blob([bytes]).stream());
    ids.set(name, item.id);
  }
  return {
    brief: { id: ids.get(C.BRIEF_FILE)!, title: C.BRIEF_FILE },
    contract: { id: ids.get(C.CONTRACT_FILE)!, title: C.CONTRACT_FILE },
  };
}

type Ref = { id: string; title: string };

async function seedCalendar(ctx: Ctx) {
  const C = ctx.C;
  const timezone = "Europe/Warsaw";
  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  // Warsaw is UTC+1 in winter, +2 in summer; an hour off in summer is fine for a demo week.
  const at = (day: number, hour: number) => monday.getTime() + day * 86_400_000 + (hour - 1) * 3_600_000;
  const team = (by: PersonKey) => (["anna", "diana", "tomasz"] as const).filter((k) => k !== by).map((k) => ({ email: ctx.address(k) }));
  let kickoff: Ref | null = null;
  for (const e of C.EVENTS) {
    const by = e.by ?? "anna";
    const v = ctx.as(by);
    const event = await createEvent(v, {
      calendarId: (await personalCalendar(ctx.orgId, ctx.ids[by])).id, title: e.title, start: at(e.day, e.from), end: at(e.day, e.to), timezone,
      rrule: e.rrule ?? null, location: e.location ?? "", attendees: e.team ? team(by) : [],
    });
    if (e.notes) {
      await meetingNote(v, event.id, null, true);
      kickoff = { id: event.id, title: e.title };
    }
    // Diana and Tomasz said yes to Anna's meetings; Anna still has to answer the ones she's invited to.
    if (e.team && by === "anna") for (const k of ["diana", "tomasz"] as const) await rsvp(ctx.as(k), event.id, "accepted");
  }
  return { kickoff: kickoff! };
}

async function seedCollections(ctx: Ctx) {
  const C = ctx.C;
  const marek = ctx.as("marek");
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  // Two-week cycles from this week's Monday (open tasks in cycle 1) and triage for what AI apps and API keys add.
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const created = await createCollection(marek, { name: C.TASKS, fields: C.TASK_FIELDS });
  const [statusF, , , priorityF, labelsF] = created.fields as [CollectionField, CollectionField, CollectionField, CollectionField, CollectionField];
  const T = C.TASK_TEMPLATE;
  const tasks = await updateCollection(marek, created.id, {
    settings: {
      cycles: { weeks: 2, start: monday.toISOString().slice(0, 10) }, triage: true,
      sla: { field: priorityF.id, hours: { [priorityF.options![0]!]: 24, [priorityF.options![1]!]: 72 } },
      templates: [{ name: T.name, title: T.title, values: { [statusF.id]: T.status, [priorityF.id]: T.priority, [labelsF.id]: [T.label] } }],
    },
  });
  const backlog = tasks.fields[0]!.options![0];
  const records = new Map<string, string>();
  // Oldest first: the board puts new records on top.
  for (const [title, status, who, due, priority, labels] of [...C.TASK_ROWS].reverse()) {
    const r = await createRecord(ctx.orgId, tasks, ctx.ids.tomasz, { title, values: byOrder(C.TASK_FIELDS, [status, ctx.ids[who], day(due), priority, labels]), cycle: status === backlog ? null : 1 });
    records.set(title, r.id);
  }
  const id = (title: string) => records.get(title)!;
  for (const [title, status] of C.SUBTASKS)
    await createRecord(ctx.orgId, tasks, ctx.ids.anna, { title, values: byOrder(C.TASK_FIELDS, [status, ctx.ids.anna]), parentId: id(C.COPY_TASK) });
  await addRelation(ctx.as("tomasz"), tasks, id(C.BLOCKED[0]), { to: id(C.BLOCKED[1]), kind: "blockedBy" });
  await addLink(ctx.orgId, tasks, id(C.COPY_TASK), "https://github.com/acme/web/pull/482", ctx.ids.diana);
  for (const [who, text] of C.TASK_COMMENTS) await comment(ctx, tasks, id(C.COPY_TASK), who, mention(ctx, text));
  await createRecord(ctx.orgId, tasks, null, { title: C.TRIAGE_TASK, values: {} }, { triage: true });
  // The urgent bug came in 30 hours ago, so it's past its one-day SLA.
  const urgent = C.TASK_ROWS.find((r) => r[4] === priorityF.options![0])!;
  await db.update(collectionRecords).set({ createdAt: minutesAgo(30 * 60) }).where(eq(collectionRecords.id, id(urgent[0])));
  // Every Monday a new status report; the first one is on the board already.
  const weekly = await createRecord(ctx.orgId, tasks, ctx.ids.tomasz, { title: C.WEEKLY_TASK, values: byOrder(C.TASK_FIELDS, [C.TASK_TEMPLATE.status, ctx.ids.tomasz, day(0)]), cycle: 1 });
  const nextMonday = new Date(monday.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  await createRecurrence(ctx.orgId, tasks, ctx.ids.tomasz, { recordId: weekly.id, every: 1, unit: "week", start: nextMonday });
  await createView(marek, tasks, { name: C.TASK_VIEW, config: { layout: "board", group: tasks.fields[1]!.id }, team: true });

  await seedCrm(ctx, day);

  const rentals = await createCollection(marek, { name: C.RENTALS, fields: C.RENTAL_FIELDS, icon: "package", color: "#d97706" });
  for (const [title, status, category, who, customer, back, rate, serial] of [...C.RENTAL_ROWS].reverse())
    await createRecord(ctx.orgId, rentals, ctx.ids.marek, {
      title,
      values: byOrder(C.RENTAL_FIELDS, [status, category, who ? ctx.ids[who] : null, customer, back === null ? null : day(back), rate, serial]),
    });
  return { copy: { id: id(C.COPY_TASK), title: C.COPY_TASK }, collection: tasks };
}

/**
 * The CRM: one pipeline named and staged like the story's deals (Lead, Qualified, Proposal, Won, Lost in its
 * language), the deals with their contact and company, a stale proposal, a call logged and a task for Anna.
 */
async function seedCrm(ctx: Ctx, day: (n: number) => string) {
  const { C } = ctx;
  const STAGES = [[10, "open", 14], [25, "open", 14], [50, "open", 10], [100, "won", 0], [0, "lost", 0]] as const;
  const names = C.DEAL_FIELDS[0]!.options!;
  const pipelineId = await createPipeline(ctx.orgId, { name: C.DEALS, stages: names.map((name, i) => ({ name, probability: STAGES[i]![0], kind: STAGES[i]![1], rotDays: STAGES[i]![2] })) });
  const { stages } = await requirePipeline(ctx.orgId, pipelineId);
  const deals: Record<string, string> = {};
  for (const [title, stage, company, value, owner, contact] of C.DEAL_ROWS) {
    const co = await createCompany(ctx.orgId, { name: company, domain: companyDomain(contact) ?? undefined }, ctx.ids.marek);
    const d = await createDeal(ctx.orgId, { title, value: value * 100, currency: "EUR", pipelineId, stageId: stages[names.indexOf(stage)]!.id, ownerId: ctx.ids[owner], companyId: co.id, contactEmail: contact, expectedClose: day(14), source: "manual" }, ctx.ids.marek);
    deals[title] = d.id;
  }
  const proposal = C.DEAL_ROWS[1];
  // The proposal has waited 12 days, past its stage's 10: it shows as stale and its owner hears about it.
  await db.update(crmDeals).set({ stageChangedAt: minutesAgo(12 * 24 * 60), updatedAt: minutesAgo(12 * 24 * 60) }).where(eq(crmDeals.id, deals[proposal![0]]!));
  await createTask(ctx.orgId, { title: proposal![0], dealId: deals[proposal![0]]!, assigneeId: ctx.ids.anna, dueAt: Date.now() + 86_400_000 }, ctx.ids.marek);
  await withLocale(ctx.locale, () => seedClients(ctx));
}

/** Anna's clients: Felix with documents missing and a renewal soon, Marta up to date, Peter (phone only) due a call. */
async function seedClients(ctx: Ctx) {
  const { C } = ctx;
  const anna = { orgId: ctx.orgId, userId: ctx.ids.anna, role: "member" as const };
  await getCrmSettings(ctx.orgId);
  const [felix, marta] = [C.DEAL_ROWS[1]![5], C.DEAL_ROWS[0]![5]];
  const f = await createClient(anna, { email: felix, ownerId: ctx.ids.anna });
  const m = await createClient(anna, { email: marta, ownerId: ctx.ids.anna });
  const p = await createClient(anna, { name: C.CRM_PHONE_CLIENT[0], phone: C.CRM_PHONE_CLIENT[1], ownerId: ctx.ids.anna });
  await addDocuments(ctx.orgId, f.id, C.CLIENT_DOCS);
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await addDate(ctx.orgId, f.id, { label: C.CLIENT_DATE, date: soon, yearly: false, remindDays: 14 });
  const back = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.batch([
    db.update(crmClients).set({ status: "active", note: C.CRM_CLIENT_NOTE, lastContactAt: back(35), createdAt: back(60) }).where(eq(crmClients.contactId, f.id)),
    db.update(crmClients).set({ status: "active", lastContactAt: back(2), createdAt: back(90) }).where(eq(crmClients.contactId, m.id)),
    db.update(crmClients).set({ createdAt: back(60) }).where(eq(crmClients.contactId, p.id)),
    db.insert(crmActivity).values({ orgId: ctx.orgId, contactId: p.id, kind: "call", actorId: ctx.ids.anna, data: { text: C.CRM_CLIENT_NOTE }, at: back(35) }),
    db.update(crmClientDocuments).set({ requestedAt: back(12) }).where(eq(crmClientDocuments.contactId, f.id)),
    db.update(crmClientDocuments).set({ receivedAt: back(9) }).where(and(eq(crmClientDocuments.contactId, f.id), eq(crmClientDocuments.name, C.CLIENT_DOCS[0]!))),
  ]);
  // Anna sees the reminders right away: in the bell and from Work Inbox in Chat (mail to .example goes nowhere).
  await sweepClientsOf(ctx.orgId, { bell: true, email: false, dm: true, channelId: null });
}

/** Values in the fields' order, keyed by field name (the stories' field names differ by language). */
const byOrder = (fields: { name: string }[], values: unknown[]) => Object.fromEntries(values.map((v, i) => [fields[i]!.name, v]));
/** "@anna" in story text → a mention of Anna. */
const mention = (ctx: Ctx, text: string) => text.replaceAll("@anna", `<@${ctx.ids.anna}>`);

const comment = (ctx: Ctx, c: Collection, recordId: string, who: PersonKey, text: string) => addComment(ctx.as(who), c, recordId, text);

async function seedNotes(ctx: Ctx, refs: { file: Ref; event: Ref; record: Ref }) {
  const C = ctx.C;
  const anna = ctx.as("anna");
  const clients = (await createNoteFolder(ctx.orgId, C.NOTES.find((n) => n.folder)!.folder!))!;
  let client: Ref | null = null;
  const L = C.NOTE_LINKS;
  for (const n of [...C.NOTES].reverse()) {
    // The client call links the contract, the kickoff and the task it led to (notes only @mention people, so links).
    const link = (kind: string, r: Ref) => `[${r.title}](/app/open/${kind}/${r.id})`;
    const markdown = n.title === C.CLIENT_NOTE
      ? `${n.markdown}\n\n## ${L.heading}\n- ${L.contract}: ${link("file", refs.file)}\n- ${L.kickoff}: ${link("event", refs.event)}\n- ${L.task}: ${link("record", refs.record)}`
      : n.markdown;
    const by = n.title === C.CLIENT_NOTE ? ctx.as("tomasz") : anna;
    const note = await createNote(by, { title: n.title, markdown, folderId: n.folder ? clients.id : null, sharing: "team", teamRole: "edit" });
    if (n.title === C.CLIENT_NOTE) client = { id: note.id, title: n.title };
  }
  // A private note Diana shares with Anna alone: the bell shows the share.
  const brief = await createNote(ctx.as("diana"), { ...C.DIANA_NOTE, sharing: "private" });
  await shareNote(ctx.as("diana"), brief.id, { sharing: "people", teamRole: "edit", people: [{ userId: ctx.ids.anna, role: "edit" }] });
  return { client: client! };
}

async function seedChat(ctx: Ctx, refs: { file: Ref; note: Ref }) {
  const C = ctx.C;
  const p = { anna: ctx.as("anna"), diana: ctx.as("diana"), tomasz: ctx.as("tomasz"), marek: ctx.as("marek") };
  const T = C.CHAT;
  const channel = await createChannel(p.tomasz, { name: C.CHANNEL, topic: T.topic, memberIds: [ctx.ids.anna, ctx.ids.diana] });
  const general = await createChannel(p.marek, { name: "general", topic: T.generalTopic, memberIds: [ctx.ids.anna, ctx.ids.diana, ctx.ids.tomasz] });
  const stamps: [string, number][] = [];
  const say = async (v: Viewer, channelId: string, text: string, ago: number, parentId?: string) => {
    const m = await sendMessage(v, { channelId, text: mention(ctx, text), parentId });
    stamps.push([m.id, ago]);
    return m;
  };
  await say(p.marek, general.id, T.welcome, 3000);
  await say(p.diana, general.id, T.closed, 1500);
  const m1 = await say(p.anna, channel.id, T.signed.replace("{note}", refToken({ kind: "note", ...refs.note })), 95);
  await say(p.diana, channel.id, T.assets, 80);
  await say(p.anna, channel.id, T.friday, 74);
  const m4 = await say(p.tomasz, channel.id, T.questions, 41);
  await say(p.diana, channel.id, T.german, 35, m4.id);
  await say(p.tomasz, channel.id, T.approver, 30, m4.id);
  const m5 = await say(p.diana, channel.id, T.brief.replace("{file}", refToken({ kind: "file", ...refs.file })), 12);
  await patchMessage(p.tomasz, m1.id, { action: "react", emoji: "🎉" });
  await patchMessage(p.diana, m1.id, { action: "react", emoji: "🎉" });
  await patchMessage(p.marek, m1.id, { action: "react", emoji: "🙌" });
  await patchMessage(p.tomasz, m5.id, { action: "react", emoji: "👀" });
  await patchMessage(p.tomasz, m1.id, { action: "pin", pinned: true });
  const dm = await openDm(p.diana, [ctx.ids.anna]);
  await say(p.diana, dm.id, T.dm, 8);
  // Messages carry their arrival time; put them back at story time. Anna has read the older ones.
  for (const [id, ago] of stamps) await db.update(chatMessages).set({ createdAt: minutesAgo(ago) }).where(eq(chatMessages.id, id));
  await patchChannel(p.anna, general.id, { action: "read" });
  return channel.id;
}

/** Knowledge base files as if Marek uploaded and the job read them: no AI calls, no vectors (questions are blocked in the demo). */
async function seedKnowledge(ctx: Ctx) {
  for (const [i, k] of ctx.C.KNOWLEDGE.entries()) {
    const id = crypto.randomUUID();
    const r2Key = `knowledge/${ctx.orgId}/${id}`;
    const title = k.file.replace(/\.pdf$/, "");
    const bytes = pdf(title, k.lines);
    await env.FILES.put(r2Key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    const chunks = chunkText(`# ${title}\n\n${k.lines.join("\n\n")}`);
    await db.batch([
      db.insert(kbDocuments).values({
        id, orgId: ctx.orgId, title, fileName: k.file, mediaType: "application/pdf", size: bytes.byteLength, r2Key, status: "ready",
        category: k.category, summary: k.summary, tags: k.tags, chunkCount: chunks.length, createdBy: ctx.ids.marek, createdAt: minutesAgo((i + 1) * 1440),
      }),
      ...chunks.map((text, n) => db.insert(kbChunks).values({ id: `${id}:${n}`, orgId: ctx.orgId, documentId: id, position: n, text })),
    ]);
  }
}

/** Deletes a demo org with its people and files. Refuses anything that isn't a demo org. */
export async function deleteDemoOrg(orgId: string) {
  const [org] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, orgId));
  if (!org) return;
  if (!isDemoSlug(org.slug)) throw new Error(`Not a demo org: ${orgId}`);
  const people = await db.select({ id: member.userId }).from(member).where(eq(member.organizationId, orgId));
  for (const prefix of ["mail-raw", "mail-html", "attachments", "drive", "drive-snapshots", "knowledge"]) {
    let cursor: string | undefined;
    do {
      const page = await env.FILES.list({ prefix: `${prefix}/${orgId}/`, cursor });
      if (page.objects.length) await env.FILES.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  await deleteOrganization(orgId);
  // Demo people belong to this org only (their address is on its .example domain); sessions and accounts cascade.
  if (people.length) await db.delete(user).where(and(inArray(user.id, people.map((p) => p.id)), like(user.email, "%.example")));
}

/** Hourly: demo orgs older than a day go, 50 per run (1,200 a day, above the 500 a day /demo allows). */
export async function cleanDemoOrgs() {
  const old = await db
    .select({ id: organization.id })
    .from(organization)
    .where(and(like(organization.slug, `${DEMO_SLUG}%`), lt(organization.createdAt, new Date(Date.now() - DEMO_TTL_MS))))
    .limit(50);
  for (const o of old) await deleteDemoOrg(o.id);
  return { deleted: old.length };
}

/** Demo orgs made since `since`, for the daily ceiling on /demo. */
export async function demoOrgsSince(since: Date) {
  const [row] = await db.select({ n: count() }).from(organization).where(and(like(organization.slug, `${DEMO_SLUG}%`), gte(organization.createdAt, since)));
  return row?.n ?? 0;
}
