/**
 * MCP tools for the organization's mail setup (Admin console → Mail and People): domains, their DNS, shared
 * mailboxes, catch-all and mailbox access. Owners and admins only; the same lib/server functions as /api/app/mail/settings.
 */
import { z } from "zod";
import { HttpError } from "@/lib/server/api";
import * as admin from "@/lib/server/mail/admin";
import { defineTool, type Tools } from "./define";

type Setup = Awaited<ReturnType<typeof admin.listMailSetup>>;
type Domain = Setup["domains"][number];

const domainView = (d: Pick<Domain, "id" | "domain" | "status" | "checks" | "checkedAt" | "provider" | "catchAllMailboxId">, setup: Setup) => ({
  id: d.id,
  domain: d.domain,
  status: d.status,
  checks: d.checks,
  checkedAt: d.checkedAt,
  provider: d.provider,
  catchAll: setup.mailboxes.find((b) => b.id === d.catchAllMailboxId)?.address ?? null,
});
const mailboxView = (b: Setup["mailboxes"][number], setup: Setup) => ({
  id: b.id,
  address: b.address,
  kind: b.kind,
  displayName: b.displayName,
  access: b.access.map((u) => setup.members.find((m) => m.userId === u)?.email ?? u),
});

/** The org's mailbox by id or address (always within the org's own setup). */
const findMailbox = (setup: Setup, ref: string) => {
  const r = ref.trim().toLowerCase();
  const b = setup.mailboxes.find((m) => m.id === ref || m.address === r);
  if (!b) throw new HttpError(404, "Not found");
  return b;
};
/** A member of the org by user id or e-mail. */
const findMember = (setup: Setup, ref: string) => {
  const r = ref.trim().toLowerCase();
  const m = setup.members.find((x) => x.userId === ref || x.email.toLowerCase() === r);
  if (!m) throw new HttpError(422, "This person isn't a member of the organization");
  return m;
};

const accessInput = z.object({
  mailbox: z.string().trim().min(1).max(254).describe("Mailbox id or address"),
  user: z.string().trim().min(1).max(254).describe("The member's e-mail or user id"),
});

async function changeAccess(orgId: string, input: z.output<typeof accessInput>, grant: boolean) {
  const setup = await admin.listMailSetup(orgId);
  const box = findMailbox(setup, input.mailbox);
  const person = findMember(setup, input.user);
  const userIds = grant ? [...new Set([...box.access, person.userId])] : box.access.filter((u) => u !== person.userId);
  const mb = await admin.setMailboxAccess(orgId, box.id, userIds);
  return { mb, userIds, setup: await admin.listMailSetup(orgId) };
}

export const mailAdminTools: Tools = {
  mail_domains_list: defineTool({
    title: "List mail domains and mailboxes",
    description: "The organization's mail domains with their status (pending, active, failing), DNS checks and catch-all mailbox, and its mailboxes with who can open them. Call this first to get domain and mailbox ids.",
    manage: true,
    async run(_input, ctx) {
      const setup = await admin.listMailSetup(ctx.orgId);
      return { domains: setup.domains.map((d) => domainView(d, setup)), mailboxes: setup.mailboxes.map((b) => mailboxView(b, setup)) };
    },
  }),

  mail_domain_add: defineTool({
    title: "Add a mail domain",
    description: "Adds a domain the organization owns (like acme.com) for mail and returns the DNS records it needs. Give the person the records to add at their DNS host, or offer mail_domain_connect_cloudflare if the domain is on Cloudflare; then mail_domain_check.",
    input: z.object({ domain: z.string().trim().min(1).max(253) }),
    scope: "write",
    manage: true,
    async run({ domain }, ctx) {
      const d = await admin.addDomain(ctx.orgId, domain);
      ctx.audit("mail_domain.add", { target: d.domain });
      const setup = await admin.listMailSetup(ctx.orgId);
      return { domain: domainView(d, setup), records: setup.domains.find((x) => x.id === d.id)?.records ?? [] };
    },
  }),

  mail_domain_connect_cloudflare: defineTool({
    title: "Add a domain's DNS records through Cloudflare",
    description: "Writes the domain's mail records into its Cloudflare zone with a Cloudflare API token the person creates (Zone Read and DNS Edit on that zone), then checks them. The token is used for this request only: it is never stored or logged. Existing MX records of another mail provider are only replaced with replaceMx true, after the person confirms moving their mail.",
    input: z.object({ domainId: z.string().uuid(), token: z.string().trim().min(20).max(200), replaceMx: z.boolean().default(false) }),
    scope: "write",
    manage: true,
    async run({ domainId, token, replaceMx }, ctx) {
      const r = await admin.connectCloudflare(ctx.orgId, domainId, token, replaceMx);
      ctx.audit("mail_domain.connect_cloudflare", { target: r.domain.domain, details: { created: r.created, replaced: r.replaced } });
      return { domain: domainView(r.domain, await admin.listMailSetup(ctx.orgId)), created: r.created, replaced: r.replaced };
    },
  }),

  mail_domain_check: defineTool({
    title: "Check a mail domain's DNS",
    description: "Looks up the domain's DNS records again and returns its status and each check. DNS changes can take a few minutes to show.",
    input: z.object({ domainId: z.string().uuid() }),
    persists: true,
    manage: true,
    async run({ domainId }, ctx) {
      const d = await admin.checkDomain(ctx.orgId, domainId);
      return { domain: domainView(d, await admin.listMailSetup(ctx.orgId)) };
    },
  }),

  mailbox_create_shared: defineTool({
    title: "Create a shared mailbox",
    description: "Creates a shared mailbox like support@ or office@ on one of the organization's domains. Nobody can open it until access is granted with mailbox_access_grant (owners and admins always can).",
    input: z.object({
      domainId: z.string().uuid().optional(),
      domain: z.string().trim().toLowerCase().max(253).optional().describe("The domain's name, instead of domainId"),
      local: z.string().trim().min(1).max(64).describe("The part before @, like support"),
      displayName: z.string().trim().max(100).optional(),
    }),
    scope: "write",
    manage: true,
    async run({ domainId, domain, local, displayName }, ctx) {
      const setup = await admin.listMailSetup(ctx.orgId);
      const d = setup.domains.find((x) => (domainId ? x.id === domainId : x.domain === domain));
      if (!d) throw new HttpError(domainId || domain ? 404 : 422, domainId || domain ? "Not found" : "Pick a domain");
      const mb = await admin.createMailbox(ctx.orgId, { domainId: d.id, local, kind: "shared", displayName });
      ctx.audit("mailbox.create", { target: mb.address, details: { kind: mb.kind } });
      return { mailbox: { id: mb.id, address: mb.address, kind: mb.kind, displayName: mb.displayName, access: [] } };
    },
  }),

  mail_domain_set_catch_all: defineTool({
    title: "Set a domain's catch-all mailbox",
    description: "Mail to any unknown address on the domain lands in this mailbox. mailboxId null turns catch-all off, so unknown addresses are rejected.",
    input: z.object({ domainId: z.string().uuid(), mailboxId: z.string().uuid().nullable() }),
    scope: "write",
    manage: true,
    async run({ domainId, mailboxId }, ctx) {
      const d = await admin.setCatchAll(ctx.orgId, domainId, mailboxId);
      ctx.audit("mail_domain.catch_all", { target: d.domain });
      const setup = await admin.listMailSetup(ctx.orgId);
      return { domain: domainView({ ...d, catchAllMailboxId: mailboxId }, setup) };
    },
  }),

  mailbox_access_grant: defineTool({
    title: "Give someone access to a mailbox",
    description: "Lets a member of the organization open a mailbox (a shared one, or someone's personal one delegated). A person given a mailbox counts as a billed person.",
    input: accessInput,
    scope: "write",
    manage: true,
    async run(input, ctx) {
      const { mb, userIds, setup } = await changeAccess(ctx.orgId, input, true);
      ctx.audit("mailbox.access", { target: mb.address, details: { members: userIds.length } });
      return { mailbox: mailboxView(findMailbox(setup, mb.id), setup) };
    },
  }),

  mailbox_access_revoke: defineTool({
    title: "Remove someone's access to a mailbox",
    description: "Stops a member from opening a mailbox they were given. A personal mailbox's owner always keeps it.",
    input: accessInput,
    scope: "write",
    manage: true,
    destructive: true,
    async run(input, ctx) {
      const { mb, userIds, setup } = await changeAccess(ctx.orgId, input, false);
      ctx.audit("mailbox.access", { target: mb.address, details: { members: userIds.length } });
      return { mailbox: mailboxView(findMailbox(setup, mb.id), setup) };
    },
  }),
};
