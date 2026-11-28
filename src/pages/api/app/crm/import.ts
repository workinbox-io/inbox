import { z } from "zod";
import { handler, json, parseBody } from "@/lib/server/api";
import { importRows, rowsFromCollection } from "@/lib/server/crm/import";
import { importSchema } from "@/lib/validation-crm";

const fromCollection = z.object({ collectionId: z.string().min(1).max(64), pipelineId: z.string().max(64).optional() });

/** CSV rows mapped in the browser (200 a call), or `{ collectionId }` to bring over an old "Deals" collection. */
export const POST = handler(async (ctx) => {
  const body = await ctx.request.json().catch(() => null);
  const userId = ctx.locals.user?.id ?? null;
  const col = fromCollection.safeParse(body);
  let res: Awaited<ReturnType<typeof importRows>>;
  if (col.success) {
    const rows = await rowsFromCollection({ orgId: ctx.orgId, userId, role: ctx.role }, col.data.collectionId);
    res = { added: 0, failed: [] };
    for (let i = 0; i < rows.length; i += 200) {
      const part = await importRows(ctx.orgId, { pipelineId: col.data.pipelineId, rows: rows.slice(i, i + 200) }, userId);
      res.added += part.added;
      res.failed.push(...part.failed.map((f) => ({ ...f, row: f.row + i })));
    }
  } else res = await importRows(ctx.orgId, importSchema.parse(body), userId);
  ctx.audit("crm.import", { target: `${res.added} deals` });
  return json(res);
});
