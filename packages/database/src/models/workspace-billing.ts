import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { workspaceBillingTable } from "../schemas/workspace-billing.js";
import type { AgentStoreEffect } from "./agent-store.js";

const BillingSchema = Schema.Struct({
  organizationId: Schema.String,
  metronomeCustomerId: Schema.String,
  metronomeContractId: Schema.NullOr(Schema.String),
  stripeCustomerId: Schema.NullOr(Schema.String),
  blockedAt: Schema.NullOr(Schema.Date),
});

export type WorkspaceBilling = typeof BillingSchema.Type;

const BILLING_COLUMNS = {
  organizationId: workspaceBillingTable.organizationId,
  metronomeCustomerId: workspaceBillingTable.metronomeCustomerId,
  metronomeContractId: workspaceBillingTable.metronomeContractId,
  stripeCustomerId: workspaceBillingTable.stripeCustomerId,
  blockedAt: workspaceBillingTable.blockedAt,
};

const CustomerSchema = Schema.Struct({
  organizationId: Schema.String,
  metronomeCustomerId: Schema.String,
});

const ContractSchema = Schema.Struct({
  organizationId: Schema.String,
  metronomeContractId: Schema.String,
});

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

const insertCustomer = SqlSchema.findAll({
  Request: CustomerSchema,
  Result: BillingSchema,
  execute: (customer) =>
    Database.use((db) =>
      db
        .insert(workspaceBillingTable)
        .values(customer)
        .onConflictDoUpdate({
          target: workspaceBillingTable.organizationId,
          set: { metronomeCustomerId: sql`${workspaceBillingTable.metronomeCustomerId}` },
        })
        .returning(BILLING_COLUMNS),
    ),
});

const updateContract = SqlSchema.void({
  Request: ContractSchema,
  execute: ({ organizationId, metronomeContractId }) =>
    Database.use((db) =>
      db
        .update(workspaceBillingTable)
        .set({ metronomeContractId, updatedAt: sql`now()` })
        .where(eq(workspaceBillingTable.organizationId, organizationId)),
    ),
});

const updateStripeCustomer = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, stripeCustomerId: Schema.String }),
  execute: ({ organizationId, stripeCustomerId }) =>
    Database.use((db) =>
      db
        .update(workspaceBillingTable)
        .set({ stripeCustomerId, updatedAt: sql`now()` })
        .where(eq(workspaceBillingTable.organizationId, organizationId)),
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
    blocked: Schema.Boolean,
    checkedAt: Schema.Date,
  }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ stripeCustomerId, blocked, checkedAt }) =>
    Database.use((db) =>
      db
        .update(workspaceBillingTable)
        .set({
          blockedAt: blocked ? sql`coalesce(${workspaceBillingTable.blockedAt}, now())` : null,
          blockedCheckedAt: checkedAt,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(workspaceBillingTable.stripeCustomerId, stripeCustomerId),
            or(
              isNull(workspaceBillingTable.blockedCheckedAt),
              lt(workspaceBillingTable.blockedCheckedAt, checkedAt),
            ),
          ),
        )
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

export function recordMetronomeCustomer(
  organizationId: string,
  metronomeCustomerId: string,
): AgentStoreEffect<WorkspaceBilling> {
  return Effect.flatMap(insertCustomer({ organizationId, metronomeCustomerId }), (rows) => {
    const row = rows[0];

    return row === undefined
      ? Effect.die(new Error("A workspace billing upsert answered no row"))
      : Effect.succeed(row);
  });
}

export function recordMetronomeContract(
  organizationId: string,
  metronomeContractId: string,
): AgentStoreEffect<void> {
  return updateContract({ organizationId, metronomeContractId });
}

export function recordStripeCustomer(
  organizationId: string,
  stripeCustomerId: string,
): AgentStoreEffect<void> {
  return updateStripeCustomer({ organizationId, stripeCustomerId });
}

export function workspaceBillingOfStripeCustomer(
  stripeCustomerId: string,
): AgentStoreEffect<Option.Option<WorkspaceBilling>> {
  return findOfStripeCustomer(stripeCustomerId);
}

export function setStripeCustomerBlocked(
  stripeCustomerId: string,
  blocked: boolean,
  checkedAt: Date,
): AgentStoreEffect<boolean> {
  return Effect.map(
    updateBlocked({ stripeCustomerId, blocked, checkedAt }),
    (rows) => rows.length > 0,
  );
}
