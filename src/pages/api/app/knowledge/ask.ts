import { env } from "cloudflare:workers";
import { z } from "zod";
import { HttpError, handler, json, parseBody } from "@/lib/server/api";
import { askKnowledge } from "@/lib/server/knowledge";
import { isDemoOrg } from "@/lib/server/demo/guard";
import { demoAnswer } from "@/lib/server/demo/knowledge";

const askSchema = z.object({ question: z.string().trim().min(2).max(1000) });

/** A question answered only from the knowledge base: `{ answer: null }` when the documents don't say. */
export const POST = handler(async (ctx) => {
  const { question } = await parseBody(ctx.request, askSchema);
  // Every question costs AI calls: a person's limit, shared with nothing else.
  const { success } = await env.API_RATE_LIMIT.limit({ key: `kb:${ctx.locals.user?.id ?? ctx.orgId}` });
  if (!success) throw new HttpError(429, "Too many attempts. Wait a minute and try again.");
  // The demo answers from its story: no AI calls for visitors.
  return json(await isDemoOrg(ctx.orgId) ? await demoAnswer(ctx.orgId, question) : await askKnowledge(ctx.orgId, question));
});
