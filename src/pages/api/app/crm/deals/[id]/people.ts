import { z } from "zod";
import { handler, json, parseBody } from "@/lib/server/api";
import { addDealPerson } from "@/lib/server/crm/deals";

const schema = z.object({ email: z.string().trim().email().max(320), name: z.string().trim().max(200).optional() });

/** Adds someone to the deal by e-mail address; they become a contact if they aren't one. */
export const POST = handler(async (ctx) => {
  const input = await parseBody(ctx.request, schema);
  return json(await addDealPerson(ctx.orgId, ctx.params.id!, input.email, input.name, ctx.locals.user?.id ?? null));
});
