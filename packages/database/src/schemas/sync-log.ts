import { bigint, index, jsonb, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { ops } from "./domains.js";

export const syncLog = ops.table(
  "sync_log",
  {
    txid: bigint("txid", { mode: "number" }).notNull(),
    at: timestamptz("at").notNull().defaultNow(),
    tableName: text("table_name").notNull(),
    key: jsonb("key").notNull(),
    topics: jsonb("topics").notNull(),
  },
  (table) => [index("sync_log_txid").on(table.txid)],
);
