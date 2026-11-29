/** Sales pipelines and their stages. An org gets the default one (lib/crm/rules.ts `DEFAULT_STAGES`) on first use. */
import { and, asc, count, crmDeals, crmPipelines, crmStages, db, eq, inArray, isNull } from "@/db";
import { HttpError } from "@/lib/server/api";
import { DEFAULT_STAGES } from "@/lib/crm/rules";
import { t } from "@/lib/i18n/panel";
import type { PipelineInput } from "@/lib/validation-crm";

export type Stage = typeof crmStages.$inferSelect;
export type Pipeline = typeof crmPipelines.$inferSelect & { stages: Stage[] };

export async function listPipelines(orgId: string): Promise<Pipeline[]> {
  let pipes = await db.select().from(crmPipelines).where(eq(crmPipelines.orgId, orgId)).orderBy(asc(crmPipelines.position));
  if (!pipes.length) {
    await createPipeline(orgId, { name: t("Sales"), stages: DEFAULT_STAGES.map((s) => ({ ...s, name: t(s.name) })) });
    pipes = await db.select().from(crmPipelines).where(eq(crmPipelines.orgId, orgId)).orderBy(asc(crmPipelines.position));
  }
  const stages = await db.select().from(crmStages).where(eq(crmStages.orgId, orgId)).orderBy(asc(crmStages.position));
  return pipes.map((p) => ({ ...p, stages: stages.filter((s) => s.pipelineId === p.id) }));
}

export async function requirePipeline(orgId: string, id?: string) {
  const pipes = await listPipelines(orgId);
  const p = id ? pipes.find((x) => x.id === id) : pipes[0];
  if (!p) throw new HttpError(404, "Pipeline not found");
  return p;
}

/** The stage a deal lands in: the one asked for (must be in the pipeline) or the pipeline's first. */
export function pickStage(p: Pipeline, stageId?: string) {
  const stage = stageId ? p.stages.find((s) => s.id === stageId) : p.stages.find((s) => s.kind === "open") ?? p.stages[0];
  if (!stage) throw new HttpError(422, "Stage not found");
  return stage;
}

export async function createPipeline(orgId: string, input: PipelineInput) {
  const id = crypto.randomUUID();
  await db.batch([
    db.insert(crmPipelines).values({ id, orgId, name: input.name, position: Date.now() }),
    db.insert(crmStages).values(input.stages.map((s, i) => ({ orgId, pipelineId: id, name: s.name, probability: s.probability, kind: s.kind, rotDays: s.rotDays, position: i }))),
  ]);
  return id;
}

/** Renames the pipeline and replaces its stages in the given order; a removed stage must hold no deals. */
export async function updatePipeline(orgId: string, id: string, input: PipelineInput) {
  const p = await requirePipeline(orgId, id);
  const keep = new Set(input.stages.map((s) => s.id).filter(Boolean));
  const removed = p.stages.filter((s) => !keep.has(s.id)).map((s) => s.id);
  if (removed.length) {
    const [{ n }] = await db.select({ n: count() }).from(crmDeals).where(and(inArray(crmDeals.stageId, removed), isNull(crmDeals.deletedAt)));
    if (n) throw new HttpError(409, "Move the deals out of a stage before removing it");
  }
  const known = new Set(p.stages.map((s) => s.id));
  const stmts = [
    db.update(crmPipelines).set({ name: input.name }).where(eq(crmPipelines.id, id)),
    ...input.stages.map((s, i) => {
      const fields = { name: s.name, probability: s.probability, kind: s.kind, rotDays: s.rotDays, position: i };
      return s.id && known.has(s.id)
        ? db.update(crmStages).set(fields).where(and(eq(crmStages.id, s.id), eq(crmStages.pipelineId, id)))
        : db.insert(crmStages).values({ orgId, pipelineId: id, ...fields });
    }),
    // Trashed deals in a removed stage go with it (stage_id has no cascade).
    ...(removed.length ? [db.delete(crmDeals).where(inArray(crmDeals.stageId, removed)), db.delete(crmStages).where(inArray(crmStages.id, removed))] : []),
  ];
  await db.batch(stmts as [(typeof stmts)[number], ...(typeof stmts)[number][]]);
}

export async function deletePipeline(orgId: string, id: string) {
  const pipes = await listPipelines(orgId);
  if (!pipes.some((p) => p.id === id)) throw new HttpError(404, "Pipeline not found");
  if (pipes.length === 1) throw new HttpError(409, "Keep at least one pipeline");
  const [{ n }] = await db.select({ n: count() }).from(crmDeals).where(and(eq(crmDeals.pipelineId, id), isNull(crmDeals.deletedAt)));
  if (n) throw new HttpError(409, "Move or delete the pipeline's deals first");
  await db.delete(crmDeals).where(eq(crmDeals.pipelineId, id));
  await db.delete(crmPipelines).where(eq(crmPipelines.id, id));
}
