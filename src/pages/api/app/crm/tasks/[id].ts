import { handler, json, parseBody } from "@/lib/server/api";
import { deleteTask, updateTask } from "@/lib/server/crm/tasks";
import { taskPatchSchema } from "@/lib/validation-crm";

export const PATCH = handler(async (ctx) => json(await updateTask(ctx.orgId, ctx.params.id!, await parseBody(ctx.request, taskPatchSchema))));

export const DELETE = handler(async (ctx) => {
  await deleteTask(ctx.orgId, ctx.params.id!);
  return json({ ok: true });
});
