import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { hostedUsage } from "@repo/database/schemas/usage";
import type { AdminMetricsScope } from "@repo/features/admin-wire";
import { and, asc, count, desc, eq, sum } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { isAdminRole } from "./admin-access.js";
import { ADMIN_DAY_ACCOUNTS_LIMIT, type AdminDayHostedSource } from "./admin-day.js";
import {
  ACCOUNT_FACE_COLUMNS,
  ACCOUNT_FACE_FIELDS,
  AdminMetricsScopeSchema,
  AggregateColumnSchema,
  keptByScope,
  NullableAggregateColumnSchema,
} from "./admin-queries.js";

const DayAccountRowSchema = Schema.Struct({
  ...ACCOUNT_FACE_FIELDS,
  calls: AggregateColumnSchema,
});

const DayScopeSchema = Schema.Struct({ day: Schema.String, scope: AdminMetricsScopeSchema });

const findDayAccounts = SqlSchema.findAll({
  Request: DayScopeSchema,
  Result: DayAccountRowSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          ...ACCOUNT_FACE_COLUMNS,
          calls: hostedUsage.calls,
        })
        .from(hostedUsage)
        .innerJoin(user, eq(user.id, hostedUsage.userId))
        .where(and(eq(hostedUsage.day, request.day), keptByScope(request.scope)))
        .orderBy(desc(hostedUsage.calls), asc(user.id))
        .limit(ADMIN_DAY_ACCOUNTS_LIMIT),
    ),
});

const findDayTotals = SqlSchema.findOneOption({
  Request: DayScopeSchema,
  Result: Schema.Struct({
    accounts: AggregateColumnSchema,
    calls: NullableAggregateColumnSchema,
  }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ accounts: count(), calls: sum(hostedUsage.calls) })
        .from(hostedUsage)
        .innerJoin(user, eq(user.id, hostedUsage.userId))
        .where(and(eq(hostedUsage.day, request.day), keptByScope(request.scope))),
    ),
});

export function readAdminDayHostedSource(input: {
  day: string;
  scope: AdminMetricsScope;
}): Effect.Effect<AdminDayHostedSource, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const [accountRows, totals] = yield* Effect.all(
      [findDayAccounts(input), findDayTotals(input)],
      { concurrency: "unbounded" },
    );

    return {
      accounts: accountRows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image,
        admin: isAdminRole(row.role),
        calls: row.calls,
      })),
      totals: {
        accounts: Option.match(totals, { onNone: () => 0, onSome: (row) => row.accounts }),
        calls: Option.match(totals, { onNone: () => 0, onSome: (row) => row.calls ?? 0 }),
      },
    };
  });
}
