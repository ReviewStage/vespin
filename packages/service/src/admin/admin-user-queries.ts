import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { utcDayKey } from "@repo/database/models/quota";
import { account, user } from "@repo/database/schemas/auth";
import { hostedUsage } from "@repo/database/schemas/usage";
import { MEANINGFUL_ACTION, type MeaningfulAction } from "@repo/features/admin-overview-vocabulary";
import type { AdminMetricsWindow } from "@repo/features/admin-wire";
import { and, count, eq, gte, max, min, sum } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { standingSupportAccess } from "../auth/auth-policy.js";
import { isAdminRole } from "./admin-access.js";
import { meaningfulActions, utcDay } from "./admin-activity-queries.js";
import { dayStart, lastNDayKeys, windowFetchDays } from "./admin-metrics.js";
import {
  ACCOUNT_FACE_COLUMNS,
  ACCOUNT_FACE_FIELDS,
  AggregateColumnSchema,
  NullableAggregateColumnSchema,
} from "./admin-queries.js";
import { type AdminUserSource, calendarDayKeys } from "./admin-user.js";

const AccountRowSchema = Schema.Struct({
  ...ACCOUNT_FACE_FIELDS,
  createdAt: InstantColumnSchema,
  supportAccessUntil: Schema.NullOr(InstantColumnSchema),
});

const findAccount = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: AccountRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          ...ACCOUNT_FACE_COLUMNS,
          createdAt: user.createdAt,
          supportAccessUntil: user.supportAccessUntil,
        })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1),
    ),
});

const findSignInMethods = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ providerId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId)),
    ),
});

const findUsageSince = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, sinceDay: Schema.String }),
  Result: Schema.Struct({ day: Schema.String, calls: AggregateColumnSchema }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ day: hostedUsage.day, calls: hostedUsage.calls })
        .from(hostedUsage)
        .where(and(eq(hostedUsage.userId, request.userId), gte(hostedUsage.day, request.sinceDay))),
    ),
});

const findAllTimeUsage = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    activeDays: AggregateColumnSchema,
    firstActiveDay: Schema.NullOr(Schema.String),
    lastActiveDay: Schema.NullOr(Schema.String),
    calls: NullableAggregateColumnSchema,
  }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          activeDays: count(),
          firstActiveDay: min(hostedUsage.day),
          lastActiveDay: max(hostedUsage.day),
          calls: sum(hostedUsage.calls),
        })
        .from(hostedUsage)
        .where(eq(hostedUsage.userId, userId)),
    ),
});

const findActionsByDay = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({
    day: Schema.String,
    kind: Schema.Literals(Object.values(MEANINGFUL_ACTION)),
    value: AggregateColumnSchema,
  }),
  execute: (request) => {
    const actions = meaningfulActions(request.since);
    const day = utcDay(actions.at);

    return Database.use((db) =>
      db
        .select({ day, kind: actions.kind, value: count() })
        .from(actions)
        .where(eq(actions.userId, request.userId))
        .groupBy(day, actions.kind),
    );
  },
});

export function readAdminUserSource(input: {
  userId: string;
  now: number;
  windowDays: AdminMetricsWindow;
}): Effect.Effect<AdminUserSource | undefined, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const fetchStartDay =
      lastNDayKeys(input.now, windowFetchDays(input.windowDays))[0] ?? utcDayKey(input.now);

    const calendarStartDay = calendarDayKeys(input.now)[0] ?? utcDayKey(input.now);

    const [account, signInMethods, actionRows, windowRows, calendarRows, allTime] =
      yield* Effect.all(
        [
          findAccount(input.userId),
          findSignInMethods(input.userId),
          findActionsByDay({ userId: input.userId, since: dayStart(calendarStartDay) }),
          findUsageSince({ userId: input.userId, sinceDay: fetchStartDay }),
          findUsageSince({ userId: input.userId, sinceDay: calendarStartDay }),
          findAllTimeUsage(input.userId),
        ],
        { concurrency: "unbounded" },
      );

    if (Option.isNone(account)) return undefined;
    const row = account.value;

    const actionsByDay = new Map<string, Map<MeaningfulAction, number>>();

    for (const action of actionRows) {
      const kinds = actionsByDay.get(action.day) ?? new Map<MeaningfulAction, number>();
      kinds.set(action.kind, action.value);
      actionsByDay.set(action.day, kinds);
    }

    const byDay = new Map<string, number>();

    for (const usageRow of windowRows) byDay.set(usageRow.day, usageRow.calls);

    const calendarByDay = new Map<string, number>();

    for (const usageRow of calendarRows) calendarByDay.set(usageRow.day, usageRow.calls);

    return {
      account: {
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image,
        admin: isAdminRole(row.role),
        createdAt: row.createdAt.getTime(),
        signInMethods: signInMethods.map((linked) => linked.providerId),
        supportAccessUntil: standingSupportAccess(row.supportAccessUntil, input.now),
      },
      actionsByDay,
      usage: {
        byDay,
        calendarByDay,
        allTime: {
          activeDays: Option.match(allTime, {
            onNone: () => 0,
            onSome: (totals) => totals.activeDays,
          }),
          firstActiveDay: Option.match(allTime, {
            onNone: () => null,
            onSome: (totals) => totals.firstActiveDay,
          }),
          lastActiveDay: Option.match(allTime, {
            onNone: () => null,
            onSome: (totals) => totals.lastActiveDay,
          }),
          calls: Option.match(allTime, {
            onNone: () => 0,
            onSome: (totals) => totals.calls ?? 0,
          }),
        },
      },
    };
  });
}
