import { handler, json, parseBody } from "@/lib/server/api";
import { createPipeline, listPipelines } from "@/lib/server/crm/pipelines";
import { pipelineSchema } from "@/lib/validation-crm";

/** Sales pipelines with their stages (an org's first call makes the default one). */
export const GET = handler(async (ctx) => json(await listPipelines(ctx.orgId)));

export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, pipelineSchema);
  const id = await createPipeline(ctx.orgId, input);
  ctx.audit("crm.pipeline.change", { target: input.name });
  return json({ id }, 201);
});
