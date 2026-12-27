import { eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { workspaceBillingTable } from "../schemas/workspace-billing.js";
import type { AgentStoreEffect } from "./agent-store.js";

const BillingSchema = Schema.Struct({
  organizationId: Schema.String,
  stripeCustomerId: Schema.NullOr(Schema.String),
  blockedAt: Schema.NullOr(Schema.Date),
});

export type WorkspaceBilling = typeof BillingSchema.Type;

const BILLING_COLUMNS = {
  organizationId: workspaceBillingTable.organizationId,
  stripeCustomerId: workspaceBillingTable.stripeCustomerId,
  blockedAt: workspaceBillingTable.blockedAt,
};

const findBillings = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: BillingSchema,
  execute: (organizationIds) =>
    Database.use((db) =>
      db
        .select(BILLING_COLUMNS)
        .from(workspaceBillingTable)
        .where(inArray(workspaceBillingTable.organizationId, [...organizationIds])),
    ),
});

const METRONOME_CUSTOMER_UNTIL_COLUMN_DROPS = "";

const upsertStripeCustomer = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, stripeCustomerId: Schema.String }),
  execute: ({ organizationId, stripeCustomerId }) =>
    Database.use((db) =>
      db
        .insert(workspaceBillingTable)
        .values({
          organizationId,
          stripeCustomerId,
          metronomeCustomerId: METRONOME_CUSTOMER_UNTIL_COLUMN_DROPS,
        })
        .onConflictDoUpdate({
          target: workspaceBillingTable.organizationId,
          set: { stripeCustomerId, updatedAt: sql`now()` },
        }),
    ),
});

const findOfStripeCustomer = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: BillingSchema,
  execute: (stripeCustomerId) =>
    Database.use((db) =>
      db
        .select(BILLING_COLUMNS)
        .from(workspaceBillingTable)
        .where(eq(workspaceBillingTable.stripeCustomerId, stripeCustomerId)),
    ),
});

const updateBlocked = SqlSchema.findAll({
  Request: Schema.Struct({
    stripeCustomerId: Schema.String,
    blockedAt: Schema.NullOr(Schema.Date),
  }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ stripeCustomerId, blockedAt }) =>
    Database.use((db) =>
      db
        .update(workspaceBillingTable)
        .set({ blockedAt, updatedAt: sql`now()` })
        .where(eq(workspaceBillingTable.stripeCustomerId, stripeCustomerId))
        .returning({ organizationId: workspaceBillingTable.organizationId }),
    ),
});

export function workspaceBillings(
  organizationIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, WorkspaceBilling>> {
  if (organizationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findBillings(organizationIds),
    (rows) => new Map(rows.map((row) => [row.organizationId, row])),
  );
}

export function workspaceBilling(
  organizationId: string,
): AgentStoreEffect<Option.Option<WorkspaceBilling>> {
  return Effect.map(workspaceBillings([organizationId]), (rows) =>
    Option.fromNullishOr(rows.get(organizationId)),
  );
}

export function recordStripeCustomer(
  organizationId: string,
  stripeCustomerId: string,
): AgentStoreEffect<void> {
  return upsertStripeCustomer({ organizationId, stripeCustomerId });
}

export function workspaceBillingOfStripeCustomer(
  stripeCustomerId: string,
): AgentStoreEffect<Option.Option<WorkspaceBilling>> {
  return findOfStripeCustomer(stripeCustomerId);
}

export function setStripeCustomerBlocked(
  stripeCustomerId: string,
  blockedAt: Date | null,
): AgentStoreEffect<boolean> {
  return Effect.map(updateBlocked({ stripeCustomerId, blockedAt }), (rows) => rows.length > 0);
}
