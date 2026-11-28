import { expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ env: { ADMIN_EMAILS: " staff@example.com " } }));
vi.mock("@/db", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { drizzle } = await import("drizzle-orm/sqlite-proxy");
  const { desc } = await import("drizzle-orm");
  const { user } = await import("@/db/schema/core");
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT, email TEXT, email_verified INTEGER, created_at INTEGER);
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM ids WHERE n < 51)
    INSERT INTO user SELECT printf('%02d', n), 'Test user', n || '@example.com', 1, 1700000000000 FROM ids;
  `);
  const db = drizzle(async (query, params) => {
    const stmt = sqlite.prepare(query);
    stmt.setReturnArrays(true);
    return { rows: stmt.all(...params) as unknown as unknown[][] };
  });
  return { db, desc, user };
});

import { isAdmin, listStaffAccounts } from "@/lib/server/admin";

it("requires a verified address on the platform staff list", () => {
  const user = { id: "1", name: "Staff", email: "Staff@example.com", emailVerified: true, twoFactorEnabled: false, createdAt: new Date(), updatedAt: new Date() };
  expect(isAdmin(user)).toBe(true);
  expect(isAdmin({ ...user, emailVerified: false })).toBe(false);
  expect(isAdmin({ ...user, email: "owner@example.com" })).toBe(false);
  expect(isAdmin(null)).toBe(false);
});

it("paginates all accounts in a stable order when creation dates tie", async () => {
  const first = await listStaffAccounts("-1");
  const second = await listStaffAccounts("2");

  expect(first).toMatchObject({ page: 1, hasMore: true });
  expect(first.accounts.map(({ id }) => id)).toEqual(Array.from({ length: 50 }, (_, i) => String(51 - i).padStart(2, "0")));
  expect(second).toMatchObject({ page: 2, hasMore: false, accounts: [{ id: "01" }] });
});
