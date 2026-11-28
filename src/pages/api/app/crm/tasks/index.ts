import { handler, json, parseBody } from "@/lib/server/api";
import { createTask, listTasks } from "@/lib/server/crm/tasks";
import { taskSchema } from "@/lib/validation-crm";

/** Tasks: ?mine=1 (the viewer's), ?dealId=, ?companyId=, ?done=0|1 */
export const GET = handler(async (ctx) => {
  const p = ctx.url.searchParams;
  const done = p.get("done");
  return json(
    await listTasks(ctx.orgId, {
      assigneeId: p.has("mine") ? ctx.locals.user?.id : p.get("assigneeId") ?? undefined,
      dealId: p.get("dealId") ?? undefined,
      companyId: p.get("companyId") ?? undefined,
      done: done === null ? undefined : done === "1",
    }),
  );
});

export const POST = handler(async (ctx) => json(await createTask(ctx.orgId, await parseBody(ctx.request, taskSchema), ctx.locals.user?.id ?? null), 201));
