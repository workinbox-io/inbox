/** MCP tools for the CRM: the same lib/server/crm functions as /api/app/crm. Money is in minor units (cents). */
import { z } from "zod";
import { createCompany, getCompany, listCompanies } from "@/lib/server/crm/companies";
import { createDeal, getDeal, listDeals, updateDeal } from "@/lib/server/crm/deals";
import { listPipelines } from "@/lib/server/crm/pipelines";
import { addDocuments, createClient, getClient, listClients, logClientActivity } from "@/lib/server/crm/clients";
import { createTask } from "@/lib/server/crm/tasks";
import { dealTimeline } from "@/lib/server/crm/timeline";
import { viewerMailboxes } from "@/lib/server/mail/access";
import { clientCreateSchema, companySchema, dealCreateSchema, dealListSchema, dealPatchSchema, taskSchema } from "@/lib/validation-crm";
import { defineTool, type McpModule, type Tools } from "./define";

const dealId = z.string().describe("Deal id from crm_deals_search");

export const crmTools: Tools = {
  crm_pipelines: defineTool({
    title: "List sales pipelines",
    description: "The organization's sales pipelines with their stages (id, name, chance to win in %, kind open/won/lost). Use a stage id to move a deal.",
    input: z.object({}),
    async run(_input, ctx) {
      return { pipelines: (await listPipelines(ctx.orgId)).map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name, probability: s.probability, kind: s.kind })) })) };
    },
  }),

  crm_deals_search: defineTool({
    title: "Search deals",
    description: "Deals by title (`q`), stage, owner, company, a person's e-mail address or status (open/won/lost). `value` is in minor units (cents).",
    input: dealListSchema.pick({ pipelineId: true, stageId: true, ownerId: true, companyId: true, email: true, status: true, q: true }).extend({ limit: z.number().int().min(1).max(100).default(25) }),
    async run(input, ctx) {
      return { deals: await listDeals(ctx.orgId, { ...input, status: input.status ?? "all" }) };
    },
  }),

  crm_deal_get: defineTool({
    title: "Read deal",
    description: "One deal with its people, company, notes and stage history, plus the latest mail threads with its people and meetings with them (only from mailboxes the signed-in person may open).",
    input: z.object({ id: dealId }),
    async run({ id }, ctx) {
      const boxes = ctx.userId || ctx.apiKeyId ? await viewerMailboxes({ orgId: ctx.orgId, role: ctx.role, userId: ctx.userId ?? "", apiKeyId: ctx.apiKeyId }) : [];
      const [deal, timeline] = await Promise.all([getDeal(ctx.orgId, id), dealTimeline(ctx.orgId, id, boxes.map((b) => b.id))]);
      return { ...deal, timeline: timeline.slice(0, 40) };
    },
  }),

  crm_deal_create: defineTool({
    title: "Create deal",
    description: "Adds a deal. Give `contactEmail` (and `contactName`) to attach the person: they become a contact if they aren't one, and their company is found or made from the domain. Without `stageId` the deal lands in the first open stage.",
    input: dealCreateSchema.omit({ source: true }),
    scope: "write",
    async run(input, ctx) {
      const deal = await createDeal(ctx.orgId, { ...input, source: "mcp" }, ctx.userId ?? null);
      ctx.audit("crm.deal.create", { target: deal.title });
      return deal;
    },
  }),

  crm_deal_update: defineTool({
    title: "Edit deal",
    description: "Changes a deal: move it to another stage (`stageId`, a won or lost stage closes it), value, owner, company, expected close (YYYY-MM-DD), next step, lost reason. Only the fields sent change; `contactIds` replaces the whole list.",
    input: dealPatchSchema.omit({ position: true }).extend({ id: dealId }),
    scope: "write",
    async run({ id, ...patch }, ctx) {
      const deal = await updateDeal(ctx.orgId, id, patch, ctx.userId ?? null);
      ctx.audit("crm.deal.update", { target: deal.title });
      return deal;
    },
  }),

  crm_companies_search: defineTool({
    title: "Search companies",
    description: "Companies in the CRM by name or domain, with their open deals and value.",
    input: z.object({ q: z.string().max(200).optional() }),
    async run({ q }, ctx) {
      return { companies: await listCompanies(ctx.orgId, q, 50) };
    },
  }),

  crm_company_get: defineTool({
    title: "Read company",
    description: "One company with its people.",
    input: z.object({ id: z.string().describe("Company id from crm_companies_search") }),
    async run({ id }, ctx) {
      return getCompany(ctx.orgId, id);
    },
  }),

  crm_company_create: defineTool({
    title: "Create company",
    description: "Adds a company. People in the address book with an address at its domain join it.",
    input: companySchema.omit({ contactIds: true }),
    scope: "write",
    async run(input, ctx) {
      const company = await createCompany(ctx.orgId, input, ctx.userId ?? null);
      ctx.audit("crm.company.create", { target: company.name });
      return company;
    },
  }),

  crm_task_create: defineTool({
    title: "Create CRM task",
    description: "A follow-up (call back, send the offer) on a deal, for someone (default: the signed-in person), due at a time in ms since the epoch. The assignee is reminded when it's due.",
    input: taskSchema,
    scope: "write",
    async run(input, ctx) {
      return createTask(ctx.orgId, input, ctx.userId ?? null);
    },
  }),
};

export const crmClientTools: Tools = {
  crm_clients_search: defineTool({
    title: "Search clients",
    description: "People the team looks after in the CRM, by name or e-mail: owner, status, days since the last contact, whether a follow-up is due, how many documents are missing.",
    input: z.object({ q: z.string().max(200).optional(), mine: z.boolean().optional() }),
    async run({ q, mine }, ctx) {
      return { clients: await listClients(ctx.orgId, { q, ownerId: mine ? (ctx.userId ?? undefined) : undefined }) };
    },
  }),

  crm_client_get: defineTool({
    title: "Read client",
    description: "One client: contact details, owner, keep-in-touch rhythm, dates on the card, requested documents (received or missing), deals and tasks.",
    input: z.object({ id: z.string().describe("Client id from crm_clients_search") }),
    async run({ id }, ctx) {
      return getClient(ctx.orgId, id);
    },
  }),

  crm_client_create: defineTool({
    title: "Add client",
    description: "Adds a person to the CRM (found in the address book by e-mail, else added there). `template` asks for a document checklist by its name (see the CRM settings).",
    input: clientCreateSchema,
    scope: "write",
    async run(input, ctx) {
      const client = await createClient({ orgId: ctx.orgId, userId: ctx.userId ?? null, role: ctx.role }, input);
      ctx.audit("crm.client.create", { target: client.name });
      return client;
    },
  }),

  crm_client_log: defineTool({
    title: "Log contact with a client",
    description: "Records a note, call or meeting with the client; it counts as contact, so the follow-up reminder starts again.",
    input: z.object({ id: z.string(), kind: z.enum(["note", "call", "meeting"]), text: z.string().min(1).max(5000) }),
    scope: "write",
    async run({ id, kind, text }, ctx) {
      await logClientActivity(ctx.orgId, id, kind, text, ctx.userId ?? null);
      return { ok: true };
    },
  }),

  crm_client_documents_request: defineTool({
    title: "Ask a client for documents",
    description: "Adds documents to the client's checklist (names; ones already there are skipped). Their owner is reminded while they're missing.",
    input: z.object({ id: z.string(), names: z.array(z.string().min(1).max(200)).min(1).max(50) }),
    scope: "write",
    async run({ id, names }, ctx) {
      await addDocuments(ctx.orgId, id, names);
      return { ok: true };
    },
  }),
};

export const crmModule: McpModule = {
  name: "crm",
  instructions: "CRM: clients (people the team looks after, their documents and follow-ups) and sales pipelines of deals with companies and tasks; crm_pipelines gives stage ids, money is in cents.",
  tools: { ...crmTools, ...crmClientTools },
};
