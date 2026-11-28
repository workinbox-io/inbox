/**
 * The knowledge base: one per organization. Owners and admins upload files, a job extracts their text, classifies
 * them and indexes chunks in Vectorize (namespace = org id); everyone asks questions answered only from them
 * (lib/server/knowledge.ts).
 */
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, id, organization } from "./core";

const orgRef = () =>
  text("org_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

export const kbDocuments = sqliteTable(
  "kb_documents",
  {
    id: id(),
    orgId: orgRef(),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    mediaType: text("media_type").notNull(),
    size: integer("size").notNull(),
    /** knowledge/<org>/<id> in R2. */
    r2Key: text("r2_key").notNull(),
    status: text("status", { enum: ["processing", "ready", "failed"] }).notNull().default("processing"),
    error: text("error"),
    /** An id from KB_CATEGORIES (lib/knowledge/rules.ts), set by the model, changeable by hand. */
    category: text("category").notNull().default("other"),
    summary: text("summary").notNull().default(""),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
    chunkCount: integer("chunk_count").notNull().default(0),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("kb_documents_org_idx").on(t.orgId, t.createdAt)],
);

/** A document's text in search-sized pieces; `id` (`<document id>:<position>`) is also its vector's id. */
export const kbChunks = sqliteTable(
  "kb_chunks",
  {
    id: text("id").primaryKey(),
    orgId: orgRef(),
    documentId: text("document_id")
      .notNull()
      .references(() => kbDocuments.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    text: text("text").notNull(),
  },
  (t) => [index("kb_chunks_document_idx").on(t.documentId)],
);
