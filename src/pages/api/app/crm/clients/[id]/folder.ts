import { handler, json } from "@/lib/server/api";
import { clientFolder } from "@/lib/server/crm/clients";

/** The client's Drive folder (made on first use), for uploads and "Open on Drive". */
export const POST = handler(async (ctx) => json({ id: await clientFolder({ orgId: ctx.orgId, userId: ctx.locals.user?.id ?? null, role: ctx.role }, ctx.params.id!) }));
