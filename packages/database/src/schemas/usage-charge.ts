import { sql } from "drizzle-orm";
import { bigint, check, index, jsonb, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { USAGE_KIND, type UsageFigures, type UsageKind } from "../usage-vocabulary.js";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { organization } from "./auth.js";
import { ops } from "./domains.js";

export const usageChargeTable = ops.table(
  "usage_charge",
  {
    id: uuid("id").primaryKey().defaultRandom(),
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
    uniqueIndex("usage_charge_source").on(table.kind, table.sourceId),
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
