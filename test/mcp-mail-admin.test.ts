import { beforeEach, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/lib/server/api", () => ({ HttpError: class extends Error { constructor(public status: number, message: string) { super(message); } } }));
// SES, Cloudflare and D1 sit behind these: the tools only call them.
vi.mock("@/lib/server/mail/admin", () => ({ listMailSetup: vi.fn(), addDomain: vi.fn(), checkDomain: vi.fn(), connectCloudflare: vi.fn(), createMailbox: vi.fn(), setCatchAll: vi.fn(), setMailboxAccess: vi.fn() }));
import * as admin from "@/lib/server/mail/admin";
import { mailAdminTools } from "@/mcp/mail-admin";
import { workspaceModule } from "@/mcp/workspace";
import { canUseTool, type McpContext } from "@/mcp/define";

const D = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const domain = { id: D, domain: "acme.com", status: "pending", checks: {}, checkedAt: null, provider: "ses", catchAllMailboxId: null, records: [{ type: "MX", name: "acme.com", value: "inbound-smtp.eu-west-1.amazonaws.com" }] };
const box = { id: B, address: "support@acme.com", kind: "shared", displayName: "Support", access: ["u1"] };
const setup = { domains: [domain], mailboxes: [box], members: [{ userId: "u1", email: "anna@acme.com" }, { userId: "u2", email: "marek@acme.com" }] };
const ctx: McpContext = { orgId: "org", userId: "me", role: "owner", audit: vi.fn() };
const call = (name: string, input: unknown = {}) => { const t = mailAdminTools[name]!; return t.run(t.input ? t.input.parse(input) : {}, ctx); };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(admin.listMailSetup).mockResolvedValue(setup as never);
});

it("is for owners and admins only, and listed in the workspace module", () => {
  for (const [name, tool] of Object.entries(mailAdminTools)) {
    expect(workspaceModule.tools[name]).toBe(tool);
    expect(canUseTool(tool, new Set(["read", "write"]), "member")).toBe(false);
    expect(canUseTool(tool, new Set(["read", "write"]), "admin")).toBe(true);
  }
  expect(workspaceModule.instructions).toContain("mail_domain_add");
});

it("adds a domain in the caller's org and returns its DNS records", async () => {
  vi.mocked(admin.addDomain).mockResolvedValue(domain as never);
  const r = await call("mail_domain_add", { domain: "acme.com" });
  expect(admin.addDomain).toHaveBeenCalledWith("org", "acme.com");
  expect(admin.listMailSetup).toHaveBeenCalledWith("org");
  expect(r).toMatchObject({ domain: { id: D, domain: "acme.com", catchAll: null }, records: domain.records });
  expect(ctx.audit).toHaveBeenCalledWith("mail_domain.add", { target: "acme.com" });
});

it("passes the Cloudflare token through once and never into the audit log or result", async () => {
  vi.mocked(admin.connectCloudflare).mockResolvedValue({ domain, created: 5, replaced: 1 } as never);
  const token = "cf-token-0123456789abcdef";
  const r = await call("mail_domain_connect_cloudflare", { domainId: D, token, replaceMx: true });
  expect(admin.connectCloudflare).toHaveBeenCalledWith("org", D, token, true);
  expect(JSON.stringify(r)).not.toContain(token);
  expect(JSON.stringify(vi.mocked(ctx.audit).mock.calls)).not.toContain(token);
  await call("mail_domain_connect_cloudflare", { domainId: D, token });
  expect(admin.connectCloudflare).toHaveBeenLastCalledWith("org", D, token, false);
  expect(mailAdminTools.mail_domain_connect_cloudflare!.description).toMatch(/never stored or logged/);
});

it("checks a domain and sets its catch-all", async () => {
  vi.mocked(admin.checkDomain).mockResolvedValue({ ...domain, status: "active" } as never);
  expect(await call("mail_domain_check", { domainId: D })).toMatchObject({ domain: { status: "active" } });
  expect(admin.checkDomain).toHaveBeenCalledWith("org", D);
  vi.mocked(admin.setCatchAll).mockResolvedValue(domain as never);
  expect(await call("mail_domain_set_catch_all", { domainId: D, mailboxId: B })).toMatchObject({ domain: { catchAll: "support@acme.com" } });
  expect(admin.setCatchAll).toHaveBeenCalledWith("org", D, B);
  await call("mail_domain_set_catch_all", { domainId: D, mailboxId: null });
  expect(admin.setCatchAll).toHaveBeenLastCalledWith("org", D, null);
});

it("creates a shared mailbox by domain id or name, only on the org's own domains", async () => {
  vi.mocked(admin.createMailbox).mockResolvedValue({ ...box, access: undefined } as never);
  await call("mailbox_create_shared", { domain: "acme.com", local: "support", displayName: "Support" });
  expect(admin.createMailbox).toHaveBeenCalledWith("org", { domainId: D, local: "support", kind: "shared", displayName: "Support" });
  await call("mailbox_create_shared", { domainId: D, local: "office" });
  expect(admin.createMailbox).toHaveBeenLastCalledWith("org", { domainId: D, local: "office", kind: "shared", displayName: undefined });
  await expect(call("mailbox_create_shared", { domain: "other.com", local: "x" })).rejects.toMatchObject({ status: 404 });
  expect(admin.createMailbox).toHaveBeenCalledTimes(2);
});

it("grants and revokes access by e-mail, keeping the others, and refuses people outside the org", async () => {
  vi.mocked(admin.setMailboxAccess).mockResolvedValue(box as never);
  await call("mailbox_access_grant", { mailbox: "support@acme.com", user: "Marek@acme.com" });
  expect(admin.setMailboxAccess).toHaveBeenCalledWith("org", B, ["u1", "u2"]);
  await call("mailbox_access_revoke", { mailbox: B, user: "u1" });
  expect(admin.setMailboxAccess).toHaveBeenLastCalledWith("org", B, []);
  await expect(call("mailbox_access_grant", { mailbox: B, user: "eve@evil.com" })).rejects.toMatchObject({ status: 422 });
  await expect(call("mailbox_access_grant", { mailbox: "other@else.com", user: "u2" })).rejects.toMatchObject({ status: 404 });
  expect(admin.setMailboxAccess).toHaveBeenCalledTimes(2);
});
