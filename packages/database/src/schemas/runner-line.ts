import type { WireValue } from "@repo/wire";
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export interface StoredRunnerLineFile {
  readonly path: string;
  readonly mode: number;
  readonly blobKey: string;
  readonly byteCount: number;
}

export interface InlineRunnerLineFile {
  readonly path: string;
  readonly contents: string;
  readonly mode: number;
}

export type RunnerLineFile = StoredRunnerLineFile | InlineRunnerLineFile;

export const runnerLine = pgTable(
  "runner_line",
  {
    id: uuid("id").notNull().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    launch: bigint("launch", { mode: "number" }).notNull(),
    text: text("text").notNull(),
    lineId: uuid("line_id"),
    createdAt: createdAt(),
    acceptedAt: timestamptz("accepted_at"),
    files: jsonb("files").$type<readonly RunnerLineFile[]>(),
    handed: jsonb("handed").$type<WireValue>(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index("runner_line_agent_seq").on(table.agentId, table.seq),
    uniqueIndex("runner_line_agent_line")
      .on(table.agentId, table.lineId, table.createdAt)
      .where(sql`${table.lineId} is not null`),
  ],
);
