import type { ReplyButtonAction } from "@repo/features/reply-button-wire";
import { index, jsonb, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";

export const replyButtonTable = comms.table(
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
  (table) => [index("reply_button_agent").on(table.agentId)],
);
