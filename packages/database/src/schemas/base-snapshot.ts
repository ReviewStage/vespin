import { index, integer, primaryKey, text } from "drizzle-orm/pg-core";
import type { BaseSnapshotState } from "../base-snapshot-vocabulary.js";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { runtime } from "./domains.js";

export const baseSnapshotTable = runtime.table(
  "base_snapshot",
  {
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull().default(""),
    provisionHash: text("provision_hash").notNull(),
    vcpus: integer("vcpus").notNull(),
    state: text("state").$type<BaseSnapshotState>().notNull(),
    snapshotId: text("snapshot_id"),
    failure: text("failure"),
    buildStartedAt: timestamptz("build_started_at").notNull(),
    readyAt: timestamptz("ready_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.namespace, table.provisionHash, table.vcpus] }),
    index("base_snapshot_provider_ready").on(
      table.provider,
      table.namespace,
      table.state,
      table.readyAt,
    ),
  ],
);
