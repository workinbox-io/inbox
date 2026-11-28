import { handler, json, parseBody } from "@/lib/server/api";
import { deletePipeline, updatePipeline } from "@/lib/server/crm/pipelines";
import { pipelineSchema } from "@/lib/validation-crm";

export const PUT = handler(async (ctx) => {
  const input = await parseBody(ctx.request, pipelineSchema);
  await updatePipeline(ctx.orgId, ctx.params.id!, input);
  ctx.audit("crm.pipeline.change", { target: input.name });
  return json({ ok: true });
});

export const DELETE = handler(async (ctx) => {
  await deletePipeline(ctx.orgId, ctx.params.id!);
  ctx.audit("crm.pipeline.change", { target: ctx.params.id });
  return json({ ok: true });
});
