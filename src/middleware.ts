import type { APIContext, MiddlewareNext } from "astro";
import { env } from "cloudflare:workers";
import { defineMiddleware } from "astro:middleware";
import { and, asc, db, eq, member, session as sessionTable } from "@/db";
import { authenticateApiKey, withinRateLimit } from "@/lib/server/api-keys";
import { clientIp } from "@/lib/server/api";
import { getAuth } from "@/lib/server/auth";
import { mustChangePassword } from "@/lib/server/mail/account-security";
import { reportError } from "@/lib/server/errors";
import { subscriptionUsable } from "@/lib/server/billing";
import { createPersonalOrg, getSubscription } from "@/lib/server/org";
import { featureUpsell, hasFeature, planById } from "@/config/plans";
import { toRole } from "@/lib/server/roles";
import { resolveLocale, withLocale } from "@/lib/server/i18n";
import { LOCALE_COOKIE, isSiteLocale } from "@/lib/i18n/locales";
import { t } from "@/lib/i18n/panel";
import { proxyTapll } from "@/lib/server/tapll-proxy";
import { autoconfigResponse, isAutoconfigPath } from "@/lib/server/mail/autoconfig";
import { disabledModules } from "@/lib/server/modules";
import { moduleOfPath } from "@/config/modules";
import { DEMO_REFUSAL, demoBlocked, isDemoOrg } from "@/lib/server/demo/guard";

const PROTECTED = ["/app", "/admin", "/staff", "/api/app"];
/** /api/v1 paths that don't need a key. */
const PUBLIC_V1 = ["/api/v1/openapi.json"];
/** Better Auth endpoints that send mail or check passwords; limited per IP (AUTH_RATE_LIMIT). */
const AUTH_LIMITED = /^\/api\/auth\/(sign-in|sign-up|request-password-reset|forget-password|send-verification-email|two-factor)/;

/** API paths of an app the organization turned off (pages: lib/server/app-page.ts). */
async function moduleOff(orgId: string, path: string) {
  const mod = path.startsWith("/api/") ? moduleOfPath(path) : null;
  return mod !== null && (await disabledModules(orgId)).includes(mod);
}

const apiError = (status: number, error: string, headers: Record<string, string> = {}) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** The public API only takes API keys, never session cookies, so it can't be driven cross-site. */
async function apiKeyAuth(ctx: APIContext, next: MiddlewareNext) {
  const key = await authenticateApiKey(ctx.request.headers.get("authorization"));
  if (!key) {
    return apiError(401, "Missing or invalid API key. Send it as: Authorization: Bearer <key>", { "WWW-Authenticate": "Bearer" });
  }
  if (!(await withinRateLimit(key.id))) return apiError(429, "Too many requests", { "Retry-After": "60" });
  if (env.DEPLOY_MODE !== "self") {
    const sub = await getSubscription(key.orgId);
    if (!sub || !subscriptionUsable(sub) || !hasFeature(planById(sub.plan), "apiAccess")) {
      return apiError(402, `${featureUpsell("apiAccess")} Check Billing in the dashboard.`);
    }
  }
  if (await moduleOff(key.orgId, ctx.url.pathname)) return apiError(404, "This app is turned off for the organization.");
  ctx.locals.orgId = key.orgId;
  ctx.locals.role = key.role;
  ctx.locals.apiKeyId = key.id;
  return next();
}

/** Errors that escape a page or a route not wrapped in handler() (which reports its own). */
export const onRequest = defineMiddleware(async (ctx, next) => {
  try {
    return secureHeaders(await route(ctx, next), ctx.url);
  } catch (e) {
    await reportError("web", e, { route: `${ctx.request.method} ${ctx.url.pathname}`, orgId: ctx.locals.orgId });
    throw e;
  }
});

/** No framing by other sites (clickjacking), no MIME sniffing, no full URLs to other origins, HTTPS only. */
function secureHeaders(res: Response, url: URL) {
  if (res.status === 101 || (res as Response & { webSocket?: unknown }).webSocket) return res;
  const add: Record<string, string> = {
    // Lead forms (/f/<token>) are made to sit in an iframe on the company's own site.
    ...(url.pathname.startsWith("/f/") ? {} : { "X-Frame-Options": "SAMEORIGIN" }),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...(url.protocol === "https:" ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
  };
  let out = res;
  try {
    for (const [k, v] of Object.entries(add)) if (!out.headers.has(k)) out.headers.set(k, v);
  } catch {
    // Immutable headers (Response.redirect, fetched responses): copy once, then set.
    out = new Response(res.body, res);
    for (const [k, v] of Object.entries(add)) if (!out.headers.has(k)) out.headers.set(k, v);
  }
  return out;
}

async function route(ctx: APIContext, next: MiddlewareNext) {
  // Our own analytics: hosted only, a self-hosted instance never sends anything to it.
  if (ctx.url.pathname.startsWith("/_tapll/")) return env.DEPLOY_MODE === "self" ? new Response(null, { status: 404 }) : proxyTapll(ctx.request);
  if (isAutoconfigPath(ctx.url.pathname)) return autoconfigResponse(ctx.request, ctx.url);
  ctx.locals.user = null;
  ctx.locals.session = null;
  ctx.locals.orgId = null;
  ctx.locals.role = null;
  ctx.locals.apiKeyId = null;
  ctx.locals.locale = "en";

  const path = ctx.url.pathname;
  if (ctx.isPrerendered) return next();
  if (path.startsWith("/api/v1/") && !PUBLIC_V1.includes(path)) return apiKeyAuth(ctx, next);
  if (ctx.request.method === "POST" && AUTH_LIMITED.test(path)) {
    const { success } = await env.AUTH_RATE_LIMIT.limit({ key: clientIp(ctx.request) || "unknown" });
    if (!success) return withLocale(resolveLocale(ctx.request), () => apiError(429, t("Too many attempts. Wait a minute and try again."), { "Retry-After": "60" }));
  }
  if (!PROTECTED.some((p) => path === p || path.startsWith(`${p}/`))) return publicPage(ctx, next);

  const result = await getAuth().api.getSession({ headers: ctx.request.headers });
  // The active org (and the role in it) is re-checked against membership on every request,
  // so removed or demoted members lose access right away.
  const active = result?.session.activeOrganizationId;
  const membership =
    result &&
    ((active && (await findMembership(result.user.id, active))) || (await resolveOrg(result.session.id, result.user.id, result.user.name)));
  const orgId = membership?.orgId;
  if (!result || !orgId) {
    if (path.startsWith("/api/")) return apiError(401, "Unauthorized");
    return ctx.redirect(`/login?next=${encodeURIComponent(path + ctx.url.search)}`);
  }

  const passwordScreen = path === "/app/change-password" ||
    (path === "/api/app/page" && ctx.url.searchParams.get("path")?.split("?")[0] === "/app/change-password");
  if (!passwordScreen && await mustChangePassword(result.user.id)) {
    if (path.startsWith("/api/")) return Response.json({ error: "Change your temporary password first", redirect: "/app/change-password" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    return ctx.redirect("/app/change-password");
  }
  if (await moduleOff(orgId, path)) return apiError(404, "This app is turned off for the organization.");
  if (demoBlocked(ctx.request.method, path) && (await isDemoOrg(orgId))) return withLocale(resolveLocale(ctx.request), () => apiError(403, t(DEMO_REFUSAL)));
  ctx.locals.user = result.user;
  ctx.locals.session = result.session;
  ctx.locals.orgId = orgId;
  ctx.locals.role = toRole(membership.role);
  // The dashboard's language (lib/server/i18n.ts): the user's setting, else the website's or the browser's.
  ctx.locals.locale = resolveLocale(ctx.request, (result.user as { locale?: string | null }).locale);
  return withLocale(ctx.locals.locale, next);
}

/**
 * Pages without a session (sign-in, sign-up, invitations…) speak the website's language. `?lang=pl` on a link
 * from a translated page picks it and remembers it (the switcher's cookie), so the account starts in it.
 */
async function publicPage(ctx: APIContext, next: MiddlewareNext) {
  const asked = ctx.url.searchParams.get("lang");
  const pick = isSiteLocale(asked) ? asked : null;
  const locale = pick ?? resolveLocale(ctx.request);
  ctx.locals.locale = locale;
  const response = await withLocale(locale, next);
  if (pick && !ctx.url.pathname.startsWith("/api/")) {
    try {
      response.headers.append("Set-Cookie", `${LOCALE_COOKIE}=${pick}; Path=/; Max-Age=31536000; SameSite=Lax`);
    } catch {
      // Immutable headers (a fetched response passed through): the cookie just isn't set.
    }
  }
  return response;
}

async function findMembership(userId: string, orgId: string) {
  const [m] = await db
    .select({ orgId: member.organizationId, role: member.role })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, orgId)));
  return m ?? null;
}

/**
 * Sessions created at sign-up predate the personal org, so pick it up lazily. Users who signed up
 * through an invitation they never accepted have no org at all and get a personal one now.
 */
async function resolveOrg(sessionId: string, userId: string, userName: string) {
  const [m] = await db
    .select({ orgId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, userId))
    .orderBy(asc(member.createdAt))
    .limit(1);
  // A personal org is always owned by the user.
  const found = m ?? { orgId: await createPersonalOrg(userId, userName), role: "owner" };
  await db.update(sessionTable).set({ activeOrganizationId: found.orgId }).where(eq(sessionTable.id, sessionId));
  return found;
}
