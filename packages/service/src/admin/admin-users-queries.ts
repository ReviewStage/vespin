import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { utcDayKey } from "@repo/database/models/quota";
import { session, user } from "@repo/database/schemas/auth";
import { adminFavorite } from "@repo/database/schemas/favorite";
import type { AdminMetricsScope, AdminMetricsWindow } from "@repo/features/admin-wire";
import { and, count, desc, eq, ilike, isNotNull, max, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { isAdminRole } from "./admin-access.js";
import { meaningfulActions, utcDay } from "./admin-activity-queries.js";
import { countSignInMethods, dayStart, lastNDayKeys } from "./admin-metrics.js";
import {
  ACCOUNT_FACE_COLUMNS,
  ACCOUNT_FACE_FIELDS,
  AdminMetricsScopeSchema,
  CountRowSchema,
  countOf,
  findSignInLinks,
  findUserTotal,
  keptByScope,
  NullableAggregateColumnSchema,
} from "./admin-queries.js";
import {
  ADMIN_USERS_LAST_ACTIVE_DAYS,
  ADMIN_USERS_LIMIT,
  type AdminUserListSource,
  searchLikePatterns,
} from "./admin-users.js";

function keptBySearch(search: string | null) {
  if (search === null) return undefined;

  return and(
    ...searchLikePatterns(search).map((pattern) =>
      or(ilike(user.name, pattern), ilike(user.email, pattern)),
    ),
  );
}

function keptByRoster(request: RosterFilter) {
  return and(keptByScope(request.scope), keptBySearch(request.search));
}

const RosterFilterSchema = Schema.Struct({
  scope: AdminMetricsScopeSchema,
  search: Schema.NullOr(Schema.String),
});

type RosterFilter = typeof RosterFilterSchema.Type;

function nullableSearch(search: string | undefined): string | null {
  return search === undefined ? null : search;
}

const findRosterTotal = SqlSchema.findOneOption({
  Request: RosterFilterSchema,
  Result: CountRowSchema,
  execute: (request) =>
    Database.use((db) => db.select({ value: count() }).from(user).where(keptByRoster(request))),
});

const findSessionsSeen = SqlSchema.findAll({
  Request: RosterFilterSchema,
  Result: Schema.Struct({
    userId: Schema.String,
    seenAt: Schema.NullOr(InstantColumnSchema),
  }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ userId: session.userId, seenAt: max(session.updatedAt) })
        .from(session)
        .innerJoin(user, eq(user.id, session.userId))
        .where(keptByRoster(request))
        .groupBy(session.userId),
    ),
});

const RosterRowSchema = Schema.Struct({
  ...ACCOUNT_FACE_FIELDS,
  createdAt: InstantColumnSchema,
  activeDays: NullableAggregateColumnSchema,
  lastActiveDay: Schema.NullOr(Schema.String),
  favorite: Schema.Boolean,
});

function rosterActivity(lookbackStart: Date, windowStart: Date) {
  const actions = meaningfulActions(lookbackStart);
  const inWindow = sql`${actions.at} >= ${windowStart.toISOString()}::timestamptz`;

  return queryBuilder
    .select({
      userId: actions.userId,
      activeDays: sql<number>`count(distinct ${utcDay(actions.at)}) filter (where ${inWindow})`.as(
        "active_days",
      ),
      lastActionAt: sql<Date>`max(${actions.at})`.as("last_action_at"),
    })
    .from(actions)
    .groupBy(actions.userId)
    .as("roster_activity");
}

const findRosterRows = SqlSchema.findAll({
  Request: Schema.Struct({
    scope: AdminMetricsScopeSchema,
    search: Schema.NullOr(Schema.String),
    lookbackStart: Schema.Date,
    windowStart: Schema.Date,
    viewerId: Schema.String,
  }),
  Result: RosterRowSchema,
  execute: (request) => {
    const activity = rosterActivity(request.lookbackStart, request.windowStart);
    const mostRecentlyActiveFirst = sql`${activity.lastActionAt} desc nulls last`;

    return Database.use((db) =>
      db
        .select({
          ...ACCOUNT_FACE_COLUMNS,
          createdAt: user.createdAt,
          activeDays: activity.activeDays,
          lastActiveDay: utcDay(activity.lastActionAt),
          favorite: isNotNull(adminFavorite.adminId),
        })
        .from(user)
        .leftJoin(activity, eq(activity.userId, user.id))
        .leftJoin(
          adminFavorite,
          and(eq(adminFavorite.userId, user.id), eq(adminFavorite.adminId, request.viewerId)),
        )
        .where(keptByRoster(request))
        .orderBy(mostRecentlyActiveFirst, desc(user.createdAt))
        .limit(ADMIN_USERS_LIMIT),
    );
  },
});

export function readAdminUsersSource(input: {
  now: number;
  scope: AdminMetricsScope;
  search: string | undefined;
  viewerId: string;
  windowDays: AdminMetricsWindow;
}): Effect.Effect<AdminUserListSource, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const windowStart = dayStart(
      lastNDayKeys(input.now, input.windowDays)[0] ?? utcDayKey(input.now),
    );

    const lookbackStart = dayStart(
      lastNDayKeys(input.now, ADMIN_USERS_LAST_ACTIVE_DAYS)[0] ?? utcDayKey(input.now),
    );

    const kept = { scope: input.scope, search: nullableSearch(input.search) };

    const [total, sessionSeenRows, rows, accounts, links] = yield* Effect.all(
      [
        findRosterTotal(kept),
        findSessionsSeen(kept),
        findRosterRows({ ...kept, lookbackStart, windowStart, viewerId: input.viewerId }),
        findUserTotal(input.scope),
        findSignInLinks(input.scope),
      ],
      { concurrency: "unbounded" },
    );

    const sessionSeenByUser = new Map<string, number>();

    for (const seen of sessionSeenRows) {
      if (seen.seenAt) sessionSeenByUser.set(seen.userId, seen.seenAt.getTime());
    }

    return {
      total: countOf(total),
      signIn: { accounts: countOf(accounts), methods: countSignInMethods(links) },
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image,
        admin: isAdminRole(row.role),
        createdAt: row.createdAt.getTime(),
        activeDays: row.activeDays ?? 0,
        lastActiveDay: row.lastActiveDay,
        lastSeenAt: sessionSeenByUser.get(row.id) ?? null,
        favorite: row.favorite,
      })),
    };
  });
}
