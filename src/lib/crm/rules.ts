/**
 * Pure CRM rules (no cloudflare imports): money, column sums, stale deals, a company's domain, the default pipeline
 * and the reports' numbers. Tested in test/crm.test.ts.
 */
import { FREE_MAIL } from "@/lib/sender-logo";
import { msg } from "@/lib/i18n/panel";

export type StageKind = "open" | "won" | "lost";
export interface StageLike {
  id: string;
  kind: StageKind;
  probability: number;
  rotDays: number;
}
export interface DealLike {
  stageId: string;
  value: number;
  ownerId?: string | null;
  expectedClose?: string | null;
  stageChangedAt: number;
  updatedAt?: number;
  closedAt?: number | null;
  createdAt?: number;
}

const DAY = 86_400_000;

/** The pipeline a new org starts with. */
export const DEFAULT_STAGES: { name: string; probability: number; kind: StageKind; rotDays: number }[] = [
  { name: msg("Lead"), probability: 10, kind: "open", rotDays: 14 },
  { name: msg("Qualified"), probability: 25, kind: "open", rotDays: 14 },
  { name: msg("Proposal"), probability: 50, kind: "open", rotDays: 10 },
  { name: msg("Negotiation"), probability: 75, kind: "open", rotDays: 7 },
  { name: msg("Won"), probability: 100, kind: "won", rotDays: 0 },
  { name: msg("Lost"), probability: 0, kind: "lost", rotDays: 0 },
];

/** "12 500,50" / "12,500.50" / "12500" → minor units; null when it isn't a number. */
export function parseMoney(input: string): number | null {
  let s = input.replace(/[\s ']/g, "").replace(/[^\d.,-]/g, "");
  if (!s) return null;
  const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  // A separator followed by 1–2 digits is the decimal one; the rest are thousands.
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) s = s.slice(0, lastSep).replace(/[.,]/g, "") + "." + s.slice(lastSep + 1);
  else s = s.replace(/[.,]/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function formatMoney(minor: number, currency: string, locale = "en") {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

/** A column's total and the total weighted by the stage's chance. */
export function columnSum(deals: Pick<DealLike, "value">[], stage: Pick<StageLike, "probability">) {
  const total = deals.reduce((s, d) => s + d.value, 0);
  return { count: deals.length, total, weighted: Math.round((total * stage.probability) / 100) };
}

/** Days an open deal has gone without a change, and whether that's past its stage's limit. */
export function staleness(deal: DealLike, stage: StageLike, now: number) {
  const last = Math.max(deal.stageChangedAt, deal.updatedAt ?? 0);
  const days = Math.floor((now - last) / DAY);
  return { days, stale: stage.kind === "open" && stage.rotDays > 0 && days >= stage.rotDays };
}

/** The company domain of an address, or null for free mail and junk. */
export function companyDomain(email: string): string | null {
  const domain = email.trim().toLowerCase().split("@")[1]?.replace(/^www\./, "");
  if (!domain || !domain.includes(".") || FREE_MAIL.has(domain)) return null;
  return domain;
}

/** "acme-studio.co.uk" → "Acme Studio": a first guess at a company's name. */
export function nameFromDomain(domain: string) {
  const parts = domain.split(".");
  const base = parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[parts.length - 2] ?? parts[0];
  return base.split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

/** Normalises what people type as a website or domain: "https://www.Acme.com/about" → "acme.com". */
export function cleanDomain(input: string) {
  return input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].replace(/\.$/, "");
}

/** Open deals' value by expected close month (`YYYY-MM`), raw and weighted; deals without a date go to "". */
export function forecast(deals: DealLike[], stages: Map<string, StageLike>) {
  const months = new Map<string, { total: number; weighted: number; count: number }>();
  for (const d of deals) {
    const stage = stages.get(d.stageId);
    if (!stage || stage.kind !== "open") continue;
    const key = d.expectedClose?.slice(0, 7) ?? "";
    const m = months.get(key) ?? { total: 0, weighted: 0, count: 0 };
    m.total += d.value;
    m.weighted += Math.round((d.value * stage.probability) / 100);
    m.count++;
    months.set(key, m);
  }
  return [...months].map(([month, v]) => ({ month, ...v })).sort((a, b) => (a.month || "9999").localeCompare(b.month || "9999"));
}

/** Won / (won + lost) among deals closed since `since`; null with none closed. */
export function winRate(deals: DealLike[], stages: Map<string, StageLike>, since = 0) {
  let won = 0;
  let lost = 0;
  let wonValue = 0;
  for (const d of deals) {
    const kind = stages.get(d.stageId)?.kind;
    if (!d.closedAt || d.closedAt < since) continue;
    if (kind === "won") (won++, (wonValue += d.value));
    else if (kind === "lost") lost++;
  }
  return { won, lost, wonValue, rate: won + lost ? won / (won + lost) : null };
}

export interface StageChange {
  dealId: string;
  from: string | null;
  to: string;
  at: number;
}

/**
 * Average days deals spent in each stage, from the stage changes in order (the "created" entry has `from: null`).
 * A deal still in a stage counts until `now`.
 */
export function timeInStage(changes: StageChange[], now: number) {
  const byDeal = new Map<string, StageChange[]>();
  for (const c of [...changes].sort((a, b) => a.at - b.at)) byDeal.set(c.dealId, [...(byDeal.get(c.dealId) ?? []), c]);
  const sums = new Map<string, { days: number; n: number }>();
  for (const list of byDeal.values()) {
    list.forEach((c, i) => {
      const end = list[i + 1]?.at ?? now;
      const s = sums.get(c.to) ?? { days: 0, n: 0 };
      s.days += (end - c.at) / DAY;
      s.n++;
      sums.set(c.to, s);
    });
  }
  return new Map([...sums].map(([stage, s]) => [stage, s.days / s.n]));
}

/** Tasks for "My tasks": overdue, today, this week (7 days), later, no date; done ones are left out. */
export function taskBucket(dueAt: number | null, now: number, tzOffsetMin = 0): "overdue" | "today" | "week" | "later" | "none" {
  if (dueAt == null) return "none";
  const local = now - tzOffsetMin * 60_000;
  const startOfDay = local - (local % DAY) + tzOffsetMin * 60_000;
  if (dueAt < startOfDay) return "overdue";
  if (dueAt < startOfDay + DAY) return "today";
  if (dueAt < startOfDay + 7 * DAY) return "week";
  return "later";
}

/** A client counts as quiet when nobody there wrote for `days` while the deal is open. */
export const QUIET_DAYS = 10;
export function clientQuiet(lastClientMailAt: number | null, now: number, days = QUIET_DAYS) {
  return lastClientMailAt != null && now - lastClientMailAt >= days * DAY;
}
