import { handler, json } from "@/lib/server/api";
import { summarizeDeal } from "@/lib/server/crm/summary";
import { resolveMailboxes } from "@/lib/server/mail/access";
import { mailViewer } from "@/lib/server/mail/viewer";

/** An AI summary of the deal from its facts, notes and the mail the viewer may read. Not stored. */
export const POST = handler(async (ctx) => {
  const boxes = await resolveMailboxes(mailViewer(ctx));
  return json(await summarizeDeal(ctx.orgId, ctx.params.id!, boxes.map((b) => b.id)));
});
