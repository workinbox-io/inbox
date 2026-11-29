import { handler } from "@/lib/server/api";
import { disposition } from "@/lib/server/drive/serve";
import { previewKind, safeServeType } from "@/lib/drive/access";
import { documentFile } from "@/lib/server/knowledge";

/** The original file: PDFs, images and text open in the browser, the rest downloads (never rendered as HTML/SVG). */
export const GET = handler(async (ctx) => {
  const { doc, object } = await documentFile(ctx.orgId, ctx.params.id!);
  const kind = previewKind(doc.mediaType);
  return new Response(object.body, {
    headers: {
      "Content-Type": safeServeType(doc.mediaType),
      "Content-Disposition": disposition(kind ? "inline" : "attachment", doc.fileName),
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": kind === "pdf" ? "default-src 'none'; object-src 'self'; plugin-types application/pdf" : "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; sandbox",
    },
  });
});
