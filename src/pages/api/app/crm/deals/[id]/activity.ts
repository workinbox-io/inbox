import { handler, json, parseBody } from "@/lib/server/api";
import { addActivity } from "@/lib/server/crm/deals";
import { activitySchema } from "@/lib/validation-crm";

/** A note, a logged call or meeting on the deal's timeline. */
export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, activitySchema);
  await addActivity(ctx.orgId, ctx.params.id!, input.kind, input.text, ctx.locals.user?.id ?? null);
  return json({ ok: true }, 201);
});
