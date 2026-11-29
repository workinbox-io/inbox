import { handler, json } from "@/lib/server/api";
import { clientTimeline } from "@/lib/server/crm/timeline";
import { resolveMailboxes } from "@/lib/server/mail/access";
import { mailViewer } from "@/lib/server/mail/viewer";

/** Notes and calls, the client's deals' activity, mail (only mailboxes the viewer may open) and meetings. */
export const GET = handler(async (ctx) => {
  const boxes = await resolveMailboxes(mailViewer(ctx));
  return json(await clientTimeline(ctx.orgId, ctx.params.id!, boxes.map((b) => b.id)));
});
