import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Sites uses D1 for the hosted demo's metadata projection. The production API
// keeps PostgreSQL canonical; private narrative/export bytes live in R2.
export const atlasDrafts = sqliteTable(
  "atlas_drafts",
  {
    id: text("id").primaryKey(),
    ownerKey: text("owner_key").notNull(),
    title: text("title").notNull(),
    objectKey: text("object_key").notNull(),
    wordCount: integer("word_count").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("atlas_drafts_owner_updated_idx").on(table.ownerKey, table.updatedAt)],
);

export const atlasExports = sqliteTable(
  "atlas_exports",
  {
    id: text("id").primaryKey(),
    ownerKey: text("owner_key").notNull(),
    objectKey: text("object_key").notNull(),
    format: text("format").notNull(),
    scope: text("scope").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("atlas_exports_owner_created_idx").on(table.ownerKey, table.createdAt)],
);
