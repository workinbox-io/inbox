import { env } from "cloudflare:workers";
import { db, desc, user } from "@/db";

/** Staff, from ADMIN_EMAILS (comma-separated). They see /app/admin; nobody else learns it exists. */
export function isAdmin(user: App.Locals["user"]) {
  if (!user?.emailVerified) return false;
  const admins = (env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return admins.includes(user.email.toLowerCase());
}

/** Our own addresses staff read and send from at /app/admin-mail (ADMIN_MAILBOXES, comma-separated). */
export function adminMailboxes() {
  return (env.ADMIN_MAILBOXES ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export async function listStaffAccounts(requestedPage: string | null) {
  const pageSize = 50;
  const requested = Number(requestedPage);
  const page = Number.isSafeInteger(requested) && requested >= 1 && requested <= Math.floor(Number.MAX_SAFE_INTEGER / pageSize) ? requested : 1;
  const accounts = await db.select({
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  }).from(user).orderBy(desc(user.createdAt), desc(user.id)).limit(pageSize + 1).offset((page - 1) * pageSize);
  return { accounts: accounts.slice(0, pageSize), page, hasMore: accounts.length > pageSize };
}
