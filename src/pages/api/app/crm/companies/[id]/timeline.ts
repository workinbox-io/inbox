import { handler, json } from "@/lib/server/api";
import { companyTimeline } from "@/lib/server/crm/timeline";
import { resolveMailboxes } from "@/lib/server/mail/access";
import { mailViewer } from "@/lib/server/mail/viewer";

/** Mail with anyone at the company's domain or its people, and meetings with them. */
export const GET = handler(async (ctx) => {
  const boxes = await resolveMailboxes(mailViewer(ctx));
  return json(await companyTimeline(ctx.orgId, ctx.params.id!, boxes.map((b) => b.id)));
});
