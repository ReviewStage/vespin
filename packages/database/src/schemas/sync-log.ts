import { bigint, bigserial, index, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";

export const syncLog = pgTable(
  "sync_log",
  {
    id: bigserial("id", { mode: "number" }).notNull(),
    txid: bigint("txid", { mode: "number" }).notNull(),
    createdAt: createdAt(),
    tableName: text("table_name").notNull(),
    key: jsonb("key").notNull(),
    topics: jsonb("topics").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index("sync_log_txid").on(table.txid),
  ],
);
