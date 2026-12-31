import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { bound, literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { inboxItem } from "./inbox.js";

const TIER = { NOW: "now", NEXT: "next", LATER: "later" } as const;

const BOUNDS = {
  MAX_REASON_CHARS: 48,
  MAX_WHY_CHARS: 200,
  MAX_BUNDLE_CHARS: 40,
} as const;

export const inboxRanking = pgTable(
  "inbox_ranking",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    rankedAt: timestamptz("ranked_at").notNull(),
  },
  (table) => [
    index("inbox_ranking_current").on(table.userId, table.agentId, table.rankedAt),
    index("inbox_ranking_agent_id").on(table.agentId),
  ],
);

const TIERS = sql.join(
  Object.values(TIER).map((tier) => literal(tier)),
  sql`, `,
);

export const inboxRank = pgTable(
  "inbox_rank",
  {
    rankingId: uuid("ranking_id")
      .notNull()
      .references(() => inboxRanking.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => inboxItem.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    tier: text("tier").$type<(typeof TIER)[keyof typeof TIER]>().notNull(),
    reason: text("reason").notNull(),
    why: text("why"),
    bundle: text("bundle"),
  },
  (table) => [
    primaryKey({ columns: [table.rankingId, table.itemId] }),
    index("inbox_rank_item").on(table.itemId),
    index("inbox_rank_user").on(table.userId),
    check("inbox_rank_position", sql`${table.position} >= 0`),
    check("inbox_rank_tier", sql`${table.tier} in (${TIERS})`),
    check(
      "inbox_rank_reason",
      sql`char_length(${table.reason}) between 1 and ${bound(BOUNDS.MAX_REASON_CHARS)}`,
    ),
    check(
      "inbox_rank_why",
      sql`${table.why} is null or char_length(${table.why}) between 1 and ${bound(BOUNDS.MAX_WHY_CHARS)}`,
    ),
    check(
      "inbox_rank_bundle",
      sql`${table.bundle} is null or char_length(${table.bundle}) between 1 and ${bound(BOUNDS.MAX_BUNDLE_CHARS)}`,
    ),
  ],
);
