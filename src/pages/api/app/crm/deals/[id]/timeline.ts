import { handler, json } from "@/lib/server/api";
import { dealTimeline } from "@/lib/server/crm/timeline";
import { resolveMailboxes } from "@/lib/server/mail/access";
import { mailViewer } from "@/lib/server/mail/viewer";

/** The deal's activity, mail with its people (only mailboxes the viewer may open) and meetings, newest first. */
export const GET = handler(async (ctx) => {
  const boxes = await resolveMailboxes(mailViewer(ctx));
  return json(await dealTimeline(ctx.orgId, ctx.params.id!, boxes.map((b) => b.id)));
});
