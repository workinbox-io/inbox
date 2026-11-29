/**
 * CRM: pipelines of deals with companies, the people (rows of `contacts`, never copied), tasks and an activity log.
 * The whole org reads and edits it, like Contacts. Mail is never copied either: a deal's threads are read live from
 * the viewer's mailboxes by its people's addresses (lib/server/crm/timeline.ts). Pure rules in lib/crm/*.
 */
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { contacts } from "./contacts";
import { createdAt, id, organization, time, updatedAt, user } from "./core";

const orgRef = () =>
  text("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const userRef = (name: string) => text(name).references(() => user.id, { onDelete: "set null" });

export const crmPipelines = sqliteTable(
  "crm_pipelines",
  {
    id: id(),
    orgId: orgRef(),
    name: text("name").notNull(),
    position: real("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("crm_pipelines_org_idx").on(t.orgId, t.position)],
);

export const crmStages = sqliteTable(
  "crm_stages",
  {
    id: id(),
    orgId: orgRef(),
    pipelineId: text("pipeline_id")
      .notNull()
      .references(() => crmPipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: real("position").notNull().default(0),
    /** Chance to win, 0–100: weights the column's sum and the forecast. */
    probability: integer("probability").notNull().default(0),
    kind: text("kind", { enum: ["open", "won", "lost"] }).notNull().default("open"),
    /** Days without a change after which an open deal reads as stale; 0 = never. */
    rotDays: integer("rot_days").notNull().default(0),
  },
  (t) => [index("crm_stages_pipeline_idx").on(t.pipelineId, t.position)],
);

export const crmCompanies = sqliteTable(
  "crm_companies",
  {
    id: id(),
    orgId: orgRef(),
    name: text("name").notNull(),
    /** Lower case, no www.; one company per domain. Empty for companies without one. */
    domain: text("domain").notNull().default(""),
    industry: text("industry").notNull().default(""),
    size: text("size").notNull().default(""),
    website: text("website").notNull().default(""),
    note: text("note").notNull().default(""),
    ownerId: userRef("owner_id"),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("crm_companies_org_idx").on(t.orgId, t.name), index("crm_companies_domain_idx").on(t.orgId, t.domain)],
);

export const crmDeals = sqliteTable(
  "crm_deals",
  {
    id: id(),
    orgId: orgRef(),
    pipelineId: text("pipeline_id")
      .notNull()
      .references(() => crmPipelines.id, { onDelete: "cascade" }),
    stageId: text("stage_id")
      .notNull()
      .references(() => crmStages.id),
    title: text("title").notNull(),
    /** Minor units (cents) in the org's currency. */
    value: integer("value").notNull().default(0),
    currency: text("currency").notNull().default("EUR"),
    ownerId: userRef("owner_id"),
    companyId: text("company_id").references(() => crmCompanies.id, { onDelete: "set null" }),
    /** `YYYY-MM-DD`. */
    expectedClose: text("expected_close"),
    nextStep: text("next_step").notNull().default(""),
    nextStepAt: time("next_step_at"),
    /** Order in its column (ascending); new deals on top. */
    position: real("position").notNull().default(0).$defaultFn(() => -Date.now()),
    stageChangedAt: time("stage_changed_at").notNull().$defaultFn(() => new Date()),
    closedAt: time("closed_at"),
    lostReason: text("lost_reason").notNull().default(""),
    note: text("note").notNull().default(""),
    source: text("source", { enum: ["manual", "mail", "form", "import", "mcp"] }).notNull().default("manual"),
    /** The last time someone at the client wrote, kept by the hourly sweep for "client went quiet". */
    lastClientMailAt: time("last_client_mail_at"),
    /** When the owner was last told the deal is stale or quiet, so it's said once per stretch. */
    nudgedAt: time("nudged_at"),
    deletedAt: time("deleted_at"),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("crm_deals_board_idx").on(t.orgId, t.pipelineId, t.stageId, t.position),
    index("crm_deals_company_idx").on(t.companyId),
    index("crm_deals_owner_idx").on(t.orgId, t.ownerId),
  ],
);

export const crmDealContacts = sqliteTable(
  "crm_deal_contacts",
  {
    dealId: text("deal_id")
      .notNull()
      .references(() => crmDeals.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    role: text("role").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.contactId] }), index("crm_deal_contacts_contact_idx").on(t.contactId)],
);

/** Which company a contact works for (a contact belongs to at most one). */
export const crmCompanyContacts = sqliteTable(
  "crm_company_contacts",
  {
    contactId: text("contact_id")
      .primaryKey()
      .references(() => contacts.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => crmCompanies.id, { onDelete: "cascade" }),
  },
  (t) => [index("crm_company_contacts_company_idx").on(t.companyId)],
);

export type CrmActivityKind = "created" | "stage" | "field" | "note" | "call" | "meeting" | "task" | "won" | "lost";

export const crmActivity = sqliteTable(
  "crm_activity",
  {
    id: id(),
    orgId: orgRef(),
    dealId: text("deal_id").references(() => crmDeals.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => crmCompanies.id, { onDelete: "cascade" }),
    /** A client's note, call or meeting (no deal). */
    contactId: text("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    kind: text("kind").$type<CrmActivityKind>().notNull(),
    actorId: userRef("actor_id"),
    /** stage: { from, to }; field: { field, from, to }; note/call/meeting: { text }. */
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    at: createdAt(),
  },
  (t) => [index("crm_activity_deal_idx").on(t.dealId, t.at), index("crm_activity_org_idx").on(t.orgId, t.kind, t.at), index("crm_activity_contact_idx").on(t.contactId, t.at)],
);

export const crmTasks = sqliteTable(
  "crm_tasks",
  {
    id: id(),
    orgId: orgRef(),
    dealId: text("deal_id").references(() => crmDeals.id, { onDelete: "cascade" }),
    companyId: text("company_id").references(() => crmCompanies.id, { onDelete: "cascade" }),
    /** A client's task (call back on a date). */
    contactId: text("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    assigneeId: userRef("assignee_id"),
    dueAt: time("due_at"),
    doneAt: time("done_at"),
    /** Set once the assignee was reminded. */
    remindedAt: time("reminded_at"),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("crm_tasks_assignee_idx").on(t.orgId, t.assigneeId, t.doneAt, t.dueAt), index("crm_tasks_deal_idx").on(t.dealId)],
);

export type CrmTrigger = { on: "created" } | { on: "stage"; stageId?: string } | { on: "won" } | { on: "lost" };
export type CrmAction =
  | { type: "email"; userIds: string[] }
  | { type: "chat"; channelId: string }
  | { type: "task"; title: string; days: number; assignee: "owner" | string };

export const crmAutomations = sqliteTable(
  "crm_automations",
  {
    id: id(),
    orgId: orgRef(),
    pipelineId: text("pipeline_id").references(() => crmPipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull().default(""),
    trigger: text("trigger", { mode: "json" }).$type<CrmTrigger>().notNull(),
    action: text("action", { mode: "json" }).$type<CrmAction>().notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("crm_automations_org_idx").on(t.orgId)],
);

/** A public lead form: `/f/<token>` makes a contact and a deal in `stageId`. */
export const crmForms = sqliteTable(
  "crm_forms",
  {
    id: id(),
    orgId: orgRef(),
    name: text("name").notNull(),
    token: text("token").notNull(),
    pipelineId: text("pipeline_id")
      .notNull()
      .references(() => crmPipelines.id, { onDelete: "cascade" }),
    stageId: text("stage_id")
      .notNull()
      .references(() => crmStages.id, { onDelete: "cascade" }),
    ownerId: userRef("owner_id"),
    /** Shown after sending. */
    thanks: text("thanks").notNull().default(""),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("crm_forms_token_idx").on(t.token), index("crm_forms_org_idx").on(t.orgId)],
);

/** A person the team looks after (a contact in the CRM): who owns them and how often to get back in touch. */
export const crmClients = sqliteTable(
  "crm_clients",
  {
    contactId: text("contact_id")
      .primaryKey()
      .references(() => contacts.id, { onDelete: "cascade" }),
    orgId: orgRef(),
    ownerId: userRef("owner_id"),
    status: text("status", { enum: ["open", "active", "closed"] }).notNull().default("open"),
    /** Days without contact before the owner is reminded; null = the org's default (crm_settings). */
    followUpDays: integer("follow_up_days"),
    /** Latest mail either way, note, call or meeting; kept by the hourly sweep and by logging. */
    lastContactAt: time("last_contact_at"),
    /** The client's folder on Drive (under the team folder "Clients"), made on first use. */
    driveFolderId: text("drive_folder_id"),
    note: text("note").notNull().default(""),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("crm_clients_org_idx").on(t.orgId, t.ownerId)],
);

/** Dates on a client's card (end of a contract, of a fixed rate, a birthday), reminded `remindDays` before. */
export const crmClientDates = sqliteTable(
  "crm_client_dates",
  {
    id: id(),
    contactId: text("contact_id")
      .notNull()
      .references(() => crmClients.contactId, { onDelete: "cascade" }),
    label: text("label").notNull(),
    /** `YYYY-MM-DD`. */
    date: text("date").notNull(),
    yearly: integer("yearly", { mode: "boolean" }).notNull().default(false),
    remindDays: integer("remind_days").notNull().default(7),
  },
  (t) => [index("crm_client_dates_contact_idx").on(t.contactId)],
);

/** Documents asked of a client; a file on Drive marks one received. */
export const crmClientDocuments = sqliteTable(
  "crm_client_documents",
  {
    id: id(),
    contactId: text("contact_id")
      .notNull()
      .references(() => crmClients.contactId, { onDelete: "cascade" }),
    name: text("name").notNull(),
    driveItemId: text("drive_item_id"),
    requestedAt: time("requested_at").notNull().$defaultFn(() => new Date()),
    receivedAt: time("received_at"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("crm_client_documents_contact_idx").on(t.contactId, t.position)],
);

export interface CrmChannels {
  bell: boolean;
  email: boolean;
  dm: boolean;
  /** A team channel for reminders, the owner mentioned; null = none. */
  channelId: string | null;
}
export interface CrmDocTemplate {
  name: string;
  documents: string[];
}

/** The org's CRM settings: reminder defaults and where reminders go, document checklists. */
export const crmSettings = sqliteTable("crm_settings", {
  orgId: text("org_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  followUpDays: integer("follow_up_days").notNull().default(30),
  missingDocsDays: integer("missing_docs_days").notNull().default(7),
  channels: text("channels", { mode: "json" }).$type<CrmChannels>().notNull().default({ bell: true, email: true, dm: false, channelId: null }),
  templates: text("templates", { mode: "json" }).$type<CrmDocTemplate[]>().notNull().default([]),
  /** The team folder on Drive that holds every client's folder. */
  driveRootId: text("drive_root_id"),
});

/** Reminders already sent, one row per `<subject>:<reason>:<period>`, so each goes out once. */
export const crmReminderLog = sqliteTable(
  "crm_reminder_log",
  {
    key: text("key").primaryKey(),
    orgId: orgRef(),
    sentAt: createdAt(),
  },
  (t) => [index("crm_reminder_log_org_idx").on(t.orgId, t.sentAt)],
);
