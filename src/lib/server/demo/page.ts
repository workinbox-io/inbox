/**
 * "Open the demo" (pages/demo.astro and pages/pl/demo.astro): builds a fresh demo org (seed.ts) and signs the visitor
 * in as Anna, a member. The story is in the page's language: /pl/demo, or `?lang=` on a form posted from elsewhere.
 * In dev, `?domain=acme.test` rebuilds the org the marketing screenshots use (scripts/marketing-shots.ts).
 * Returns the redirect into the app, or an error to show.
 */
import { env } from "cloudflare:workers";
import type { AstroGlobal } from "astro";
import { makeSignature } from "better-auth/crypto";
import { siteLocale, tFor } from "@/lib/i18n/site";
import { clientIp } from "@/lib/server/api";
import { getAuth } from "@/lib/server/auth";
import { DEMO_LOCALES, createDemoOrg, demoOrgsSince, type DemoLocale } from "./seed";

/** New demo orgs a day, all visitors together; beyond it the page asks to come back later. */
const DAILY_LIMIT = 500;

export function demoLocale(url: URL): DemoLocale {
  const own = siteLocale(url);
  const asked = own === "en" ? url.searchParams.get("lang") : own;
  return (DEMO_LOCALES as readonly string[]).includes(asked ?? "") ? (asked as DemoLocale) : "en";
}

export async function openDemo(Astro: AstroGlobal): Promise<Response | string> {
  const locale = demoLocale(Astro.url);
  const t = tFor(locale);
  const domain = import.meta.env.DEV ? (Astro.url.searchParams.get("domain") ?? undefined) : undefined;
  const { success } = await env.AUTH_RATE_LIMIT.limit({ key: `demo:${clientIp(Astro.request) || "unknown"}` });
  if (!success && !domain) return t("Too many attempts. Wait a minute and try again.");
  if (!domain && (await demoOrgsSince(new Date(Date.now() - 86_400_000))) >= DAILY_LIMIT) return t("The demo is busy right now. Try again in a few hours, or start free.");
  const demo = await createDemoOrg({ domain, locale });
  const ctx = await getAuth().$context;
  const session = await ctx.internalAdapter.createSession(demo.userId, true, { activeOrganizationId: demo.orgId });
  const cookie = ctx.authCookies.sessionToken;
  Astro.cookies.set(cookie.name, `${session.token}.${await makeSignature(session.token, ctx.secret)}`, {
    ...cookie.attributes,
    sameSite: "lax",
    encode: encodeURIComponent,
    expires: session.expiresAt,
  });
  return Astro.redirect("/app/mail", 303);
}
