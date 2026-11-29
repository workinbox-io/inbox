import { handler, json, parseBody } from "@/lib/server/api";
import { logClientActivity } from "@/lib/server/crm/clients";
import { activitySchema } from "@/lib/validation-crm";

/** A note, call or meeting with the client; it counts as being in touch. */
export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, activitySchema);
  await logClientActivity(ctx.orgId, ctx.params.id!, input.kind, input.text, ctx.locals.user?.id ?? null);
  return json({ ok: true }, 201);
});
