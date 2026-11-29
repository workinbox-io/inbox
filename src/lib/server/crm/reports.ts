/** The CRM's reports for one pipeline: the funnel, the forecast, win rate, days per stage, per owner, lost reasons. */
import { and, crmActivity, crmDeals, db, eq, inArray, isNull } from "@/db";
import { columnSum, forecast, timeInStage, winRate, type StageChange, type StageLike } from "@/lib/crm/rules";
import { requirePipeline } from "./pipelines";

export async function pipelineReport(orgId: string, pipelineId: string | undefined, sinceDays = 90, now = Date.now()) {
  const p = await requirePipeline(orgId, pipelineId);
  const rows = await db.select().from(crmDeals).where(and(eq(crmDeals.orgId, orgId), eq(crmDeals.pipelineId, p.id), isNull(crmDeals.deletedAt))).limit(5000);
  const deals = rows.map((d) => ({ ...d, stageChangedAt: d.stageChangedAt.getTime(), closedAt: d.closedAt?.getTime() ?? null, createdAt: d.createdAt.getTime(), updatedAt: d.updatedAt.getTime() }));
  const stages = new Map<string, StageLike>(p.stages.map((s) => [s.id, s]));
  const since = now - sinceDays * 86_400_000;
  const ids = deals.map((d) => d.id);
  const changes: StageChange[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const part = await db
      .select({ dealId: crmActivity.dealId, kind: crmActivity.kind, data: crmActivity.data, at: crmActivity.at })
      .from(crmActivity)
      .where(and(inArray(crmActivity.dealId, ids.slice(i, i + 90)), inArray(crmActivity.kind, ["created", "stage", "won", "lost"])));
    for (const a of part) if (a.dealId && typeof a.data.to === "string") changes.push({ dealId: a.dealId, from: (a.data.from as string) ?? null, to: a.data.to, at: a.at.getTime() });
  }
  const days = timeInStage(changes, now);
  const owners = new Map<string, { open: number; openValue: number; won: number; wonValue: number; lost: number }>();
  const lostReasons = new Map<string, number>();
  for (const d of deals) {
    const kind = stages.get(d.stageId)?.kind;
    const o = owners.get(d.ownerId ?? "") ?? { open: 0, openValue: 0, won: 0, wonValue: 0, lost: 0 };
    if (kind === "open") (o.open++, (o.openValue += d.value));
    else if (d.closedAt && d.closedAt >= since) {
      if (kind === "won") (o.won++, (o.wonValue += d.value));
      else if (kind === "lost") {
        o.lost++;
        const r = d.lostReason.trim() || "";
        lostReasons.set(r, (lostReasons.get(r) ?? 0) + 1);
      }
    }
    owners.set(d.ownerId ?? "", o);
  }
  return {
    pipelineId: p.id,
    currency: deals[0]?.currency ?? "EUR",
    sinceDays,
    funnel: p.stages.map((s) => ({ stageId: s.id, name: s.name, kind: s.kind, ...columnSum(deals.filter((d) => d.stageId === s.id), s), avgDays: days.get(s.id) ?? null })),
    forecast: forecast(deals, stages),
    win: winRate(deals, stages, since),
    owners: [...owners].map(([ownerId, v]) => ({ ownerId: ownerId || null, ...v })).sort((a, b) => b.wonValue - a.wonValue || b.openValue - a.openValue),
    lostReasons: [...lostReasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}
