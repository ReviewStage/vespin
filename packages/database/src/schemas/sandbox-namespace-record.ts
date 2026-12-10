import type { SandboxRecordKind } from "@repo/wire";
import { pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const sandboxNamespaceRecordTable = pgTable(
  "sandbox_namespace_record",
  {
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull(),
    kind: text("kind").$type<SandboxRecordKind>().notNull(),
    id: text("id").notNull(),
    recordedAt: timestamptz("recorded_at").notNull(),
    checkedAt: timestamptz("checked_at"),
  },
  (table) => [primaryKey({ columns: [table.provider, table.namespace, table.kind, table.id] })],
);
