import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { utcDayKey } from "@repo/database/models/quota";
import { user } from "@repo/database/schemas/auth";
import { hostedUsage } from "@repo/database/schemas/usage";
import type { AdminMetricsScope, AdminMetricsWindow } from "@repo/features/admin-wire";
import { and, count, countDistinct, eq, gte, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  ADMIN_RETENTION_WEEKS,
  type AdminMetricsSource,
  cohortRetention,
  dayStart,
  lastNDayKeys,
  lastNWeekStartKeys,
  utcWeekStartKey,
  windowFetchDays,
} from "./admin-metrics.js";
import {
  AdminMetricsScopeSchema,
  AggregateColumnSchema,
  countOf,
  findUserTotal,
  keptByScope,
} from "./admin-queries.js";

const DayCountRowSchema = Schema.Struct({ day: Schema.String, value: AggregateColumnSchema });

const SIGNUP_DAY = sql<string>`to_char(${user.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;

const findSignupsByDay = SqlSchema.findAll({
  Request: Schema.Struct({ fetchStart: Schema.Date, scope: AdminMetricsScopeSchema }),
  Result: DayCountRowSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ day: SIGNUP_DAY, value: count() })
        .from(user)
        .where(and(gte(user.createdAt, request.fetchStart), keptByScope(request.scope)))
        .groupBy(SIGNUP_DAY),
    ),
});

const readUserMetrics = /* @__PURE__ */ Effect.fn("web/readUserMetrics")(function* (
  fetchStart: Date,
  scope: AdminMetricsScope,
): Effect.fn.Return<AdminMetricsSource["users"], StoreFailure, DatabaseServices> {
  const [total, signups] = yield* Effect.all(
    [findUserTotal(scope), findSignupsByDay({ fetchStart, scope })],
    { concurrency: "unbounded" },
  );

  const signupsByDay = new Map<string, number>();

  for (const row of signups) signupsByDay.set(row.day, row.value);

  return { total: countOf(total), signupsByDay };
});

export const SIGNUP_WEEK = sql<string>`to_char(date_trunc('week', ${user.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`;

const ACTIVITY_WEEK = sql<string>`to_char(date_trunc('week', ${hostedUsage.day}::date), 'YYYY-MM-DD')`;

const CohortSizeRowSchema = Schema.Struct({
  week: Schema.String,
  value: AggregateColumnSchema,
});

export const findCohortSizes = SqlSchema.findAll({
  Request: Schema.Struct({ oldestWeekStart: Schema.Date, scope: AdminMetricsScopeSchema }),
  Result: CohortSizeRowSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ week: SIGNUP_WEEK, value: count() })
        .from(user)
        .where(and(gte(user.createdAt, request.oldestWeekStart), keptByScope(request.scope)))
        .groupBy(SIGNUP_WEEK),
    ),
});

const CohortActivityRowSchema = Schema.Struct({
  signupWeek: Schema.String,
  activityWeek: Schema.String,
  value: AggregateColumnSchema,
});

const findCohortActivity = SqlSchema.findAll({
  Request: Schema.Struct({
    oldestWeekStart: Schema.Date,
    oldestWeekStartDay: Schema.String,
    scope: AdminMetricsScopeSchema,
  }),
  Result: CohortActivityRowSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          signupWeek: SIGNUP_WEEK,
          activityWeek: ACTIVITY_WEEK,
          value: countDistinct(hostedUsage.userId),
        })
        .from(hostedUsage)
        .innerJoin(user, eq(user.id, hostedUsage.userId))
        .where(
          and(
            gte(user.createdAt, request.oldestWeekStart),
            gte(hostedUsage.day, request.oldestWeekStartDay),
            keptByScope(request.scope),
          ),
        )
        .groupBy(SIGNUP_WEEK, ACTIVITY_WEEK),
    ),
});

const readRetentionMetrics = /* @__PURE__ */ Effect.fn("web/readRetentionMetrics")(function* (
  now: number,
  scope: AdminMetricsScope,
): Effect.fn.Return<AdminMetricsSource["retention"], StoreFailure, DatabaseServices> {
  const weekKeys = lastNWeekStartKeys(now, ADMIN_RETENTION_WEEKS);
  const oldestWeekStartDay = weekKeys[0] ?? utcWeekStartKey(now);
  const oldestWeekStart = dayStart(oldestWeekStartDay);

  const [sizeRows, activeRows] = yield* Effect.all(
    [
      findCohortSizes({ oldestWeekStart, scope }),
      findCohortActivity({ oldestWeekStart, oldestWeekStartDay, scope }),
    ],
    { concurrency: "unbounded" },
  );

  return cohortRetention(sizeRows, activeRows);
});

export function readAdminMetricsSource(input: {
  now: number;
  scope: AdminMetricsScope;
  windowDays: AdminMetricsWindow;
}): Effect.Effect<AdminMetricsSource, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const fetchStartDay =
      lastNDayKeys(input.now, windowFetchDays(input.windowDays))[0] ?? utcDayKey(input.now);

    const fetchStart = dayStart(fetchStartDay);

    const [users, retention] = yield* Effect.all(
      [readUserMetrics(fetchStart, input.scope), readRetentionMetrics(input.now, input.scope)],
      { concurrency: "unbounded" },
    );

    return { users, retention };
  });
}
