import type { ReplyButtonAction } from "@repo/features/reply-button-wire";
import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const replyButtonTable = pgTable(
  "reply_button",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    action: jsonb("action").$type<ReplyButtonAction>().notNull(),
    createdAt: createdAt(),
    pressedBy: text("pressed_by").references(() => user.id, { onDelete: "set null" }),
    pressedAt: timestamptz("pressed_at"),
    pressAttempt: uuid("press_attempt"),
    landedAt: timestamptz("landed_at"),
    reachedAgentId: uuid("reached_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("reply_button_agent").on(table.agentId),
    index("reply_button_pressed_by").on(table.pressedBy).where(sql`${table.pressedBy} is not null`),
    index("reply_button_reached_agent_id")
      .on(table.reachedAgentId)
      .where(sql`${table.reachedAgentId} is not null`),
  ],
);
