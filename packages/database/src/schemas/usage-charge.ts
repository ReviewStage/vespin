import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { USAGE_KIND, type UsageFigures, type UsageKind } from "../usage-vocabulary.js";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";

export const usageChargeTable = pgTable(
  "usage_charge",
  {
    id: uuid("id").notNull().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    kind: text("kind").$type<UsageKind>().notNull(),
    sourceId: text("source_id").notNull(),
    figures: jsonb("figures").$type<UsageFigures>().notNull(),
    amountMicroUsd: bigint("amount_micro_usd", { mode: "number" }).notNull(),
    occurredAt: timestamptz("occurred_at").notNull(),
    sentAt: timestamptz("sent_at"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.occurredAt] }),
    uniqueIndex("usage_charge_source").on(table.kind, table.sourceId, table.occurredAt),
    index("usage_charge_organization_month").on(
      table.organizationId,
      table.occurredAt,
      table.userId,
    ),
    index("usage_charge_unsent_sandbox")
      .on(sql`(${table.figures} ->> 'sandboxName')`)
      .where(sql`${table.sentAt} is null`),
    check(
      "usage_charge_kind",
      sql`${table.kind} in (${sql.join(Object.values(USAGE_KIND).map(literal), sql`, `)})`,
    ),
    check("usage_charge_amount", sql`${table.amountMicroUsd} >= 0`),
  ],
);
