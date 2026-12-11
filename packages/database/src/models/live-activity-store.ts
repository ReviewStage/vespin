import { AGENT_KIND } from "@repo/features/agent-wire";
import { managerFaceSchema } from "@repo/features/manager-face";
import { managerOfAgent } from "@repo/features/manager-of-agent";
import { pushEnvironmentSchema, pushNotifySchema } from "@repo/features/push-device-wire";
import { TURN_STATUS } from "@repo/wire";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, min, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { laterItem } from "../schemas/later-item.js";
import { liveActivity } from "../schemas/live-activity.js";
import { pushDevice } from "../schemas/push-device.js";
import { turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { InstantColumnSchema } from "./columns.js";
import { agentWorksFor } from "./origins.js";
import type { PushDeviceToken } from "./push-device-store.js";
import { agentReachableBy, agentVisibleTo, taskReachableBy } from "./workspace-store.js";

type LiveActivityEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const LIVE_ACTIVITY_TOKEN = {
  START: "start",
  ACTIVITY: "activity",
} as const;

export type LiveActivityTokenKind = (typeof LIVE_ACTIVITY_TOKEN)[keyof typeof LIVE_ACTIVITY_TOKEN];

const LiveActivityPhoneSchema = Schema.Struct({
  pushDeviceId: Schema.String,
  token: Schema.String,
  environment: pushEnvironmentSchema,
  bundleId: Schema.String,
  notify: pushNotifySchema,
  startToken: Schema.NullOr(Schema.String),
  activityToken: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(InstantColumnSchema),
  sentAt: Schema.NullOr(InstantColumnSchema),
  sentState: Schema.NullOr(Schema.String),
  refreshDueAt: Schema.NullOr(InstantColumnSchema),
  widgetSentAt: Schema.NullOr(InstantColumnSchema),
  widgetSentState: Schema.NullOr(Schema.String),
});

export type LiveActivityPhone = typeof LiveActivityPhoneSchema.Type;

const RunningAgentTurnSchema = Schema.Struct({
  agentId: Schema.String,
  conversationId: Schema.String,
  turnId: Schema.String,
  startedAt: InstantColumnSchema,
});

export type RunningAgentTurn = typeof RunningAgentTurnSchema.Type;

const RUNNING_UNDER = { TASK: "task", MANAGER: "manager" } as const;

const RunningAgentSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
});

export type RunningAgent = typeof RunningAgentSchema.Type;

const SeenManagerSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.NullOr(Schema.String),
  model: Schema.String,
  face: managerFaceSchema,
});

export type SeenManager = typeof SeenManagerSchema.Type;

export interface OverdueMember {
  readonly userId: string;
  readonly dueAt: Date;
}

export interface LiveActivityPush {
  readonly sentAt: Date;
  readonly sentState: string;
  readonly startedAt: Date;
  readonly activityToken?: string;
}

export interface LiveActivityRead {
  readonly startedAt: Date | null;
  readonly activityToken: string | null;
}

const OwnPhoneSchema = Schema.Struct({
  userId: Schema.String,
  token: Schema.String,
  environment: pushEnvironmentSchema,
});

const OwnRowSchema = Schema.Struct({ userId: Schema.String, pushDeviceId: Schema.String });

function ownPhones(userId: string) {
  return queryBuilder
    .select({ id: pushDevice.id })
    .from(pushDevice)
    .where(eq(pushDevice.userId, userId));
}

function ownRow(userId: string, pushDeviceId: string) {
  return and(
    eq(liveActivity.pushDeviceId, pushDeviceId),
    inArray(liveActivity.pushDeviceId, ownPhones(userId)),
  );
}

function standsAsRead(read: LiveActivityRead) {
  return and(
    read.startedAt === null
      ? isNull(liveActivity.startedAt)
      : eq(liveActivity.startedAt, read.startedAt),
    read.activityToken === null
      ? isNull(liveActivity.activityToken)
      : eq(liveActivity.activityToken, read.activityToken),
  );
}

const LiveActivityReadSchema = Schema.Struct({
  startedAt: Schema.NullOr(Schema.Date),
  activityToken: Schema.NullOr(Schema.String),
});

const ClaimedRowSchema = Schema.Struct({ pushDeviceId: Schema.String });

const findOwnPhone = SqlSchema.findOneOption({
  Request: OwnPhoneSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, token, environment }) =>
    Database.use((db) =>
      db
        .select({ id: pushDevice.id })
        .from(pushDevice)
        .where(
          and(
            eq(pushDevice.userId, userId),
            eq(pushDevice.environment, environment),
            eq(pushDevice.token, token),
          ),
        ),
    ),
});

const upsertStartToken = SqlSchema.void({
  Request: Schema.Struct({ pushDeviceId: Schema.String, token: Schema.String }),
  execute: ({ pushDeviceId, token }) =>
    Database.use((db) =>
      db
        .insert(liveActivity)
        .values({ pushDeviceId, startToken: token })
        .onConflictDoUpdate({
          target: liveActivity.pushDeviceId,
          set: { startToken: token, widgetSentAt: null, widgetSentState: null },
        }),
    ),
});

const upsertActivityToken = SqlSchema.void({
  Request: Schema.Struct({ pushDeviceId: Schema.String, token: Schema.String, now: Schema.Date }),
  execute: ({ pushDeviceId, token, now }) =>
    Database.use((db) =>
      db
        .insert(liveActivity)
        .values({ pushDeviceId, activityToken: token, startedAt: now })
        .onConflictDoUpdate({
          target: liveActivity.pushDeviceId,
          set: {
            activityToken: token,
            startedAt: sql`coalesce(${liveActivity.startedAt}, ${now})`,
            sentState: sql`case when ${liveActivity.activityToken} is distinct from ${token} and ${liveActivity.activityToken} is not null then null else ${liveActivity.sentState} end`,
          },
        }),
    ),
});

const clearOwnActivity = SqlSchema.void({
  Request: OwnRowSchema,
  execute: ({ userId, pushDeviceId }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ activityToken: null, startedAt: null, sentState: null })
        .where(ownRow(userId, pushDeviceId)),
    ),
});

const clearOwnActivityAsRead = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnRowSchema.fields, read: LiveActivityReadSchema }),
  Result: ClaimedRowSchema,
  execute: ({ userId, pushDeviceId, read }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ activityToken: null, startedAt: null, sentState: null })
        .where(and(ownRow(userId, pushDeviceId), standsAsRead(read)))
        .returning({ pushDeviceId: liveActivity.pushDeviceId }),
    ),
});

const clearOwnActivityToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ userId, pushDeviceId, token }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ activityToken: null, startedAt: null, sentState: null })
        .where(and(ownRow(userId, pushDeviceId), eq(liveActivity.activityToken, token))),
    ),
});

const clearOwnStartToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ userId, pushDeviceId, token }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ startToken: null })
        .where(and(ownRow(userId, pushDeviceId), eq(liveActivity.startToken, token))),
    ),
});

const claimOwnStart = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnRowSchema.fields,
    startToken: Schema.String,
    read: LiveActivityReadSchema,
    now: Schema.Date,
  }),
  Result: ClaimedRowSchema,
  execute: ({ userId, pushDeviceId, startToken, read, now }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ startedAt: now, activityToken: null, sentState: null })
        .where(
          and(
            ownRow(userId, pushDeviceId),
            eq(liveActivity.startToken, startToken),
            standsAsRead(read),
          ),
        )
        .returning({ pushDeviceId: liveActivity.pushDeviceId }),
    ),
});

const releaseOwnStart = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, claimedAt: Schema.Date }),
  execute: ({ userId, pushDeviceId, claimedAt }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ startedAt: null })
        .where(
          and(
            ownRow(userId, pushDeviceId),
            eq(liveActivity.startedAt, claimedAt),
            isNull(liveActivity.activityToken),
          ),
        ),
    ),
});

const updateOwnPushed = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnRowSchema.fields,
    sentAt: Schema.Date,
    sentState: Schema.String,
    startedAt: Schema.Date,
    activityToken: Schema.optionalKey(Schema.String),
  }),
  execute: ({ userId, pushDeviceId, sentAt, sentState, startedAt, activityToken }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ sentAt, sentState })
        .where(
          and(
            ownRow(userId, pushDeviceId),
            eq(liveActivity.startedAt, startedAt),
            activityToken === undefined ? undefined : eq(liveActivity.activityToken, activityToken),
          ),
        ),
    ),
});

const updateOwnWidgetPushed = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnRowSchema.fields,
    sentAt: Schema.Date,
    sentState: Schema.String,
  }),
  execute: ({ userId, pushDeviceId, sentAt, sentState }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ widgetSentAt: sentAt, widgetSentState: sentState })
        .where(ownRow(userId, pushDeviceId)),
    ),
});

const findOwnActivities = SqlSchema.findAll({
  Request: Schema.String,
  Result: LiveActivityPhoneSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          pushDeviceId: liveActivity.pushDeviceId,
          token: pushDevice.token,
          environment: pushDevice.environment,
          bundleId: pushDevice.bundleId,
          notify: pushDevice.notify,
          startToken: liveActivity.startToken,
          activityToken: liveActivity.activityToken,
          startedAt: liveActivity.startedAt,
          sentAt: liveActivity.sentAt,
          sentState: liveActivity.sentState,
          refreshDueAt: liveActivity.refreshDueAt,
          widgetSentAt: liveActivity.widgetSentAt,
          widgetSentState: liveActivity.widgetSentState,
        })
        .from(liveActivity)
        .innerJoin(pushDevice, eq(pushDevice.id, liveActivity.pushDeviceId))
        .where(eq(pushDevice.userId, userId))
        .orderBy(asc(liveActivity.pushDeviceId)),
    ),
});

const takeStandingMembers = SqlSchema.findAll({
  Request: Schema.Struct({ limit: Schema.Int, now: Schema.Date }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ limit, now }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ sweptAt: now })
        .from(pushDevice)
        .where(
          and(
            eq(pushDevice.id, liveActivity.pushDeviceId),
            inArray(
              liveActivity.pushDeviceId,
              queryBuilder
                .select({ id: liveActivity.pushDeviceId })
                .from(liveActivity)
                .where(isNotNull(liveActivity.startedAt))
                .orderBy(
                  sql`${liveActivity.sweptAt} asc nulls first`,
                  asc(liveActivity.pushDeviceId),
                )
                .limit(limit)
                .for("update", { skipLocked: true }),
            ),
          ),
        )
        .returning({ userId: pushDevice.userId }),
    ),
});

const pullOwnRefreshDue = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, dueAt: Schema.Date }),
  Result: ClaimedRowSchema,
  execute: ({ userId, dueAt }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ refreshDueAt: dueAt })
        .where(
          and(
            inArray(liveActivity.pushDeviceId, ownPhones(userId)),
            or(isNull(liveActivity.refreshDueAt), gt(liveActivity.refreshDueAt, dueAt)),
          ),
        )
        .returning({ pushDeviceId: liveActivity.pushDeviceId }),
    ),
});

const updateOwnRefreshDue = SqlSchema.findAll({
  Request: Schema.Struct({
    ...OwnRowSchema.fields,
    read: Schema.NullOr(Schema.Date),
    dueAt: Schema.NullOr(Schema.Date),
  }),
  Result: ClaimedRowSchema,
  execute: ({ userId, pushDeviceId, read, dueAt }) =>
    Database.use((db) =>
      db
        .update(liveActivity)
        .set({ refreshDueAt: dueAt })
        .where(
          and(
            ownRow(userId, pushDeviceId),
            read === null ? isNull(liveActivity.refreshDueAt) : eq(liveActivity.refreshDueAt, read),
          ),
        )
        .returning({ pushDeviceId: liveActivity.pushDeviceId }),
    ),
});

const findOverdueMembers = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ userId: Schema.String, dueAt: InstantColumnSchema }),
  execute: ({ before, limit }) =>
    Database.use((db) => {
      const dueAt =
        sql<Date>`min(coalesce(${liveActivity.refreshDueAt}, ${liveActivity.startedAt}))`.mapWith(
          liveActivity.refreshDueAt,
        );

      return db
        .select({ userId: pushDevice.userId, dueAt })
        .from(liveActivity)
        .innerJoin(pushDevice, eq(pushDevice.id, liveActivity.pushDeviceId))
        .where(
          or(
            lte(liveActivity.refreshDueAt, before),
            and(
              isNotNull(liveActivity.startedAt),
              isNull(liveActivity.refreshDueAt),
              lte(liveActivity.startedAt, before),
            ),
          ),
        )
        .groupBy(pushDevice.userId)
        .orderBy(asc(dueAt))
        .limit(limit);
    }),
});

const findNextSnoozeEnd = SqlSchema.findOne({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ endsAt: Schema.NullOr(InstantColumnSchema) }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .select({ endsAt: min(laterItem.remindAt) })
        .from(laterItem)
        .innerJoin(inboxMessage, eq(inboxMessage.id, laterItem.messageId))
        .where(
          and(
            eq(laterItem.userId, userId),
            isNull(laterItem.completedAt),
            gt(laterItem.remindAt, now),
            isNotNull(inboxMessage.itemId),
          ),
        ),
    ),
});

const findRunningAgentTurns = SqlSchema.findAll({
  Request: Schema.String,
  Result: RunningAgentTurnSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          conversationId: agentTable.conversationId,
          turnId: turns.id,
          startedAt: sql<Date>`coalesce(${turns.startedAt}, ${turns.queuedAt})`.mapWith(
            turns.queuedAt,
          ),
        })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(
          and(
            agentWorksFor(userId, userId),
            agentVisibleTo(userId),
            eq(turns.status, TURN_STATUS.RUNNING),
            isNull(agentTable.archivedAt),
          ),
        )
        .orderBy(desc(turns.startedAt), desc(turns.id)),
    ),
});

const findRunningAgentsUnder = SqlSchema.findAll({
  Request: Schema.Struct({
    under: Schema.Literals(Object.values(RUNNING_UNDER)),
    id: Schema.String,
  }),
  Result: RunningAgentSchema,
  execute: ({ under, id }) =>
    Database.use((db) =>
      db
        .selectDistinct({ userId: agentTable.userId, conversationId: agentTable.conversationId })
        .from(agentTable)
        .innerJoin(turns, eq(turns.conversationId, agentTable.conversationId))
        .leftJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(turns.status, TURN_STATUS.RUNNING),
            isNull(agentTable.archivedAt),
            under === RUNNING_UNDER.TASK
              ? eq(agentTable.taskId, id)
              : or(eq(task.managerAgentId, id), eq(agentTable.startedByAgentId, id)),
          ),
        ),
    ),
});

const findAgentPlaces = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    kind: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    taskManagerId: Schema.NullOr(Schema.String),
    startedByAgentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, agentIds }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          kind: agentTable.kind,
          taskId: agentTable.taskId,
          taskManagerId: task.managerAgentId,
          startedByAgentId: agentTable.startedByAgentId,
        })
        .from(agentTable)
        .leftJoin(task, and(eq(task.id, agentTable.taskId), taskReachableBy(userId)))
        .where(and(agentVisibleTo(userId), inArray(agentTable.id, [...agentIds]))),
    ),
});

const findSeenManagers = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentIds: Schema.Array(Schema.String) }),
  Result: SeenManagerSchema,
  execute: ({ userId, agentIds }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          title: agentTable.title,
          model: agentTable.model,
          face: agentTable.face,
        })
        .from(agentTable)
        .where(
          and(
            inArray(agentTable.id, [...agentIds]),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            isNotNull(agentTable.face),
            agentReachableBy(userId),
          ),
        ),
    ),
});

export function registerLiveActivityToken(
  userId: string,
  phone: PushDeviceToken,
  kind: LiveActivityTokenKind,
  token: string,
): LiveActivityEffect<boolean> {
  return Effect.gen(function* () {
    const own = yield* findOwnPhone({ userId, ...phone });

    if (Option.isNone(own)) return false;
    const pushDeviceId = own.value.id;

    if (kind === LIVE_ACTIVITY_TOKEN.START) {
      yield* upsertStartToken({ pushDeviceId, token });
    } else {
      yield* upsertActivityToken({ pushDeviceId, token, now: yield* DateTime.nowAsDate });
    }

    return true;
  });
}

export function endLiveActivityOnPhone(
  userId: string,
  phone: PushDeviceToken,
  activityToken?: string,
): LiveActivityEffect<void> {
  return Effect.gen(function* () {
    const own = yield* findOwnPhone({ userId, ...phone });

    if (Option.isNone(own)) return;
    const pushDeviceId = own.value.id;
    yield* activityToken === undefined
      ? clearOwnActivity({ userId, pushDeviceId })
      : clearOwnActivityToken({ userId, pushDeviceId, token: activityToken });
  });
}

export function listLiveActivityPhones(
  userId: string,
): LiveActivityEffect<readonly LiveActivityPhone[]> {
  return findOwnActivities(userId);
}

export function claimLiveActivityStart(
  userId: string,
  pushDeviceId: string,
  claim: { readonly startToken: string; readonly read: LiveActivityRead; readonly now: Date },
): LiveActivityEffect<boolean> {
  return Effect.map(claimOwnStart({ userId, pushDeviceId, ...claim }), (rows) => rows.length > 0);
}

export function releaseLiveActivityStart(
  userId: string,
  pushDeviceId: string,
  claimedAt: Date,
): LiveActivityEffect<void> {
  return releaseOwnStart({ userId, pushDeviceId, claimedAt });
}

export function recordLiveActivityPushed(
  userId: string,
  pushDeviceId: string,
  push: LiveActivityPush,
): LiveActivityEffect<void> {
  return updateOwnPushed({ userId, pushDeviceId, ...push });
}

export function recordAgentsWidgetPushed(
  userId: string,
  pushDeviceId: string,
  push: { readonly sentAt: Date; readonly sentState: string },
): LiveActivityEffect<void> {
  return updateOwnWidgetPushed({ userId, pushDeviceId, ...push });
}

export function recordLiveActivityEnded(
  userId: string,
  pushDeviceId: string,
  read: LiveActivityRead,
): LiveActivityEffect<boolean> {
  return Effect.map(
    clearOwnActivityAsRead({ userId, pushDeviceId, read }),
    (rows) => rows.length > 0,
  );
}

export function forgetLiveActivityToken(
  userId: string,
  pushDeviceId: string,
  kind: LiveActivityTokenKind,
  token: string,
): LiveActivityEffect<void> {
  return kind === LIVE_ACTIVITY_TOKEN.START
    ? clearOwnStartToken({ userId, pushDeviceId, token })
    : clearOwnActivityToken({ userId, pushDeviceId, token });
}

export function listRunningAgentTurns(
  userId: string,
): LiveActivityEffect<readonly RunningAgentTurn[]> {
  return findRunningAgentTurns(userId);
}

export function listRunningAgentsOfTask(
  taskId: string,
): LiveActivityEffect<readonly RunningAgent[]> {
  return findRunningAgentsUnder({ under: RUNNING_UNDER.TASK, id: taskId });
}

export function listRunningAgentsUnderManager(
  managerId: string,
): LiveActivityEffect<readonly RunningAgent[]> {
  return findRunningAgentsUnder({ under: RUNNING_UNDER.MANAGER, id: managerId });
}

export function readNextSnoozeEnd(userId: string, now: Date): LiveActivityEffect<Date | null> {
  return findNextSnoozeEnd({ userId, now }).pipe(
    Effect.catchTag("NoSuchElementError", Effect.die),
    Effect.map((row) => row.endsAt),
  );
}

export function readAgentManagers(
  userId: string,
  agentIds: readonly string[],
): LiveActivityEffect<ReadonlyMap<string, SeenManager>> {
  return Effect.gen(function* () {
    if (agentIds.length === 0) return new Map();
    const places = yield* findAgentPlaces({ userId, agentIds });

    const named = places.flatMap((place) =>
      [
        place.kind === AGENT_KIND.MANAGER ? place.id : null,
        place.taskManagerId,
        place.startedByAgentId,
      ].filter((id): id is string => id !== null),
    );

    if (named.length === 0) return new Map();

    const seen = new Map(
      (yield* findSeenManagers({ userId, agentIds: [...new Set(named)] })).map((manager) => [
        manager.id,
        manager,
      ]),
    );

    const taskById = new Map(
      places.flatMap((place) => {
        const manager = place.taskManagerId === null ? undefined : seen.get(place.taskManagerId);

        if (place.taskId === null || manager === undefined) return [];
        const { id, title, model, face } = manager;

        return [[place.taskId, { manager: { agentId: id, name: title ?? model, face } }] as const];
      }),
    );

    const seenIds = new Set(seen.keys());

    return new Map(
      places.flatMap((place) => {
        const managerId =
          place.kind === AGENT_KIND.MANAGER
            ? place.id
            : managerOfAgent(
                { taskId: place.taskId, startedByAgentId: place.startedByAgentId ?? undefined },
                taskById,
                seenIds,
              );

        const manager = managerId === undefined ? undefined : seen.get(managerId);

        return manager === undefined ? [] : [[place.id, manager] as const];
      }),
    );
  });
}

export function listLiveActivityMembers(limit: number): LiveActivityEffect<readonly string[]> {
  return Effect.gen(function* () {
    const rows = yield* takeStandingMembers({ limit, now: yield* DateTime.nowAsDate });

    return [...new Set(rows.map((row) => row.userId))];
  });
}

export function recordLiveActivityRefreshDue(
  userId: string,
  pushDeviceId: string,
  due: { readonly read: Date | null; readonly dueAt: Date | null },
): LiveActivityEffect<boolean> {
  return Effect.map(
    updateOwnRefreshDue({ userId, pushDeviceId, ...due }),
    (rows) => rows.length > 0,
  );
}

export function pullLiveActivityRefreshDue(
  userId: string,
  dueAt: Date,
): LiveActivityEffect<boolean> {
  return Effect.map(pullOwnRefreshDue({ userId, dueAt }), (rows) => rows.length > 0);
}

export function listOverdueLiveActivityMembers(
  before: Date,
  limit: number,
): LiveActivityEffect<readonly OverdueMember[]> {
  return findOverdueMembers({ before, limit });
}
