/** Request bodies of the CRM API (/api/app/crm, /api/v1/crm, MCP). Money is in minor units (cents). */
import { z } from "zod";

const id = z.string().min(1).max(64);
const text = (max = 200) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const dealListSchema = z.object({
  pipelineId: id.optional(),
  stageId: id.optional(),
  ownerId: id.optional(),
  companyId: id.optional(),
  contactId: id.optional(),
  /** Deals of the people with this address (mail's sender panel). */
  email: z.string().trim().max(320).optional(),
  status: z.enum(["open", "won", "lost", "all"]).default("all"),
  q: text().optional(),
  ids: z.string().max(4000).optional(),
  trash: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
export type DealList = z.infer<typeof dealListSchema>;

const dealFields = {
  title: text().min(1, "Give the deal a name"),
  value: z.number().int().min(0).max(1e13),
  currency: z.string().regex(/^[A-Z]{3}$/),
  ownerId: id.nullable(),
  companyId: id.nullable(),
  expectedClose: day.nullable(),
  nextStep: text(300),
  nextStepAt: z.number().int().nullable(),
  note: text(5000),
  lostReason: text(300),
};

export const dealCreateSchema = z.object({
  ...dealFields,
  title: dealFields.title,
  value: dealFields.value.default(0),
  currency: dealFields.currency.optional(),
  ownerId: id.nullable().optional(),
  companyId: id.nullable().optional(),
  expectedClose: day.nullable().optional(),
  nextStep: dealFields.nextStep.optional(),
  nextStepAt: dealFields.nextStepAt.optional(),
  note: dealFields.note.optional(),
  lostReason: dealFields.lostReason.optional(),
  pipelineId: id.optional(),
  stageId: id.optional(),
  contactIds: z.array(id).max(50).optional(),
  /** Finds or creates a contact (and its company) by address: "Add deal" from a mail. */
  contactEmail: z.string().trim().email().max(320).optional(),
  contactName: text().optional(),
  source: z.enum(["manual", "mail", "form", "import", "mcp"]).optional(),
});
export type DealCreate = z.infer<typeof dealCreateSchema>;

export const dealPatchSchema = z
  .object({
    ...dealFields,
    stageId: id,
    position: z.number(),
    contactIds: z.array(id).max(50),
  })
  .partial();
export type DealPatch = z.infer<typeof dealPatchSchema>;

export const dealBatchSchema = z.object({
  ids: z.array(id).min(1).max(500),
  action: z.enum(["move", "owner", "delete", "restore", "purge"]),
  stageId: id.optional(),
  ownerId: id.nullable().optional(),
  /** Board drops: one position per id, in order. */
  positions: z.array(z.number()).optional(),
});

export const activitySchema = z.object({
  kind: z.enum(["note", "call", "meeting"]),
  text: text(5000).min(1),
});

export const companySchema = z.object({
  name: text().min(1, "Give the company a name"),
  domain: text(253).optional(),
  industry: text().optional(),
  size: text(40).optional(),
  website: text(500).optional(),
  note: text(5000).optional(),
  ownerId: id.nullable().optional(),
  contactIds: z.array(id).max(200).optional(),
});
export type CompanyInput = z.infer<typeof companySchema>;
export const companyPatchSchema = companySchema.partial();

export const stageSchema = z.object({
  id: id.optional(),
  name: text(60).min(1),
  probability: z.number().int().min(0).max(100),
  kind: z.enum(["open", "won", "lost"]),
  rotDays: z.number().int().min(0).max(365),
});
export const pipelineSchema = z.object({
  name: text(80).min(1),
  stages: z.array(stageSchema).min(1).max(20),
});
export type PipelineInput = z.infer<typeof pipelineSchema>;

export const taskSchema = z.object({
  title: text(300).min(1),
  dealId: id.nullable().optional(),
  companyId: id.nullable().optional(),
  contactId: id.nullable().optional(),
  assigneeId: id.nullable().optional(),
  dueAt: z.number().int().nullable().optional(),
});
export const taskPatchSchema = taskSchema.partial().extend({ done: z.boolean().optional() });

const trigger = z.discriminatedUnion("on", [
  z.object({ on: z.literal("created") }),
  z.object({ on: z.literal("stage"), stageId: id.optional() }),
  z.object({ on: z.literal("won") }),
  z.object({ on: z.literal("lost") }),
]);
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), userIds: z.array(id).min(1).max(50) }),
  z.object({ type: z.literal("chat"), channelId: id }),
  z.object({ type: z.literal("task"), title: text(300).min(1), days: z.number().int().min(0).max(365), assignee: id }),
]);
export const automationSchema = z.object({ name: text(120).default(""), trigger, action, enabled: z.boolean().default(true), pipelineId: id.nullable().optional() });

export const formSchema = z.object({
  name: text(120).min(1),
  pipelineId: id,
  stageId: id,
  ownerId: id.nullable(),
  thanks: text(500).default(""),
  enabled: z.boolean().default(true),
});

/** One CSV row a browser mapped by column name (lib/crm/import.ts); 200 per request. */
export const importSchema = z.object({
  pipelineId: id.optional(),
  rows: z
    .array(
      z.object({
        title: text().min(1),
        value: z.number().int().min(0).max(1e13).optional(),
        stage: text(60).optional(),
        owner: text(320).optional(),
        company: text().optional(),
        email: z.string().trim().max(320).optional(),
        name: text().optional(),
        expectedClose: day.optional(),
        note: text(5000).optional(),
      }),
    )
    .min(1)
    .max(200),
});
export type ImportInput = z.infer<typeof importSchema>;

export const clientCreateSchema = z.object({
  contactId: id.optional(),
  name: text().optional(),
  email: z.string().trim().max(320).optional(),
  phone: text(60).optional(),
  ownerId: id.nullable().optional(),
  template: text(120).optional(),
  followUpDays: z.number().int().min(0).max(3650).nullable().optional(),
});
export const clientPatchSchema = z.object({
  ownerId: id.nullable(),
  status: z.enum(["open", "active", "closed"]),
  followUpDays: z.number().int().min(0).max(3650).nullable(),
  note: text(5000),
}).partial();
export const clientDateSchema = z.object({ label: text(120).min(1), date: day, yearly: z.boolean().default(false), remindDays: z.number().int().min(0).max(365).default(7) });
export const clientDocumentsSchema = z.object({ names: z.array(text(200).min(1)).min(1).max(50) });
export const clientDocumentPatchSchema = z.object({ received: z.boolean(), driveItemId: id.nullable(), name: text(200).min(1) }).partial();
export const crmSettingsSchema = z.object({
  followUpDays: z.number().int().min(0).max(3650),
  missingDocsDays: z.number().int().min(0).max(365),
  channels: z.object({ bell: z.boolean(), email: z.boolean(), dm: z.boolean(), channelId: id.nullable() }),
  templates: z.array(z.object({ name: text(120).min(1), documents: z.array(text(200).min(1)).max(50) })).max(30),
}).partial();
