import { handler, json } from "@/lib/server/api";
import { pipelineReport } from "@/lib/server/crm/reports";

/** ?pipelineId=&days=90: the funnel, forecast, win rate, days per stage, owners, lost reasons. */
export const GET = handler(async (ctx) => {
  const days = Math.min(730, Math.max(7, Number(ctx.url.searchParams.get("days")) || 90));
  return json(await pipelineReport(ctx.orgId, ctx.url.searchParams.get("pipelineId") ?? undefined, days));
});
