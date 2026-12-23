import { pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { organization } from "./auth.js";

export const workspaceBillingTable = pgTable(
  "workspace_billing",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    metronomeCustomerId: text("metronome_customer_id").notNull(),
    metronomeContractId: text("metronome_contract_id"),
    stripeCustomerId: text("stripe_customer_id"),
    blockedAt: timestamptz("blocked_at"),
    blockedCheckedAt: timestamptz("blocked_checked_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("workspace_billing_stripe_customer").on(table.stripeCustomerId)],
);
