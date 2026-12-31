import { AGENT_KIND } from "@repo/features/agent-wire";
import { managerFaceSchema } from "@repo/features/manager-face";
import { managerOfAgent } from "@repo/features/manager-of-agent";
import { pushEnvironmentSchema, pushNotifySchema } from "@repo/features/push-device-wire";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, min, or, sql } from "drizzle-orm";
import { Array as Arr, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { laterItem } from "../schemas/later-item.js";
import { pushDevice } from "../schemas/push-device.js";
import { turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { InstantColumnSchema } from "./columns.js";
import {
  bookRefresh,
  claimStart,
  clearStart,
  clearStartAsRead,
  forgetPhones,
  forgetWidgetPushed,
  joinStart,
  keepPushed,
  keepWidgetPushed,
  type LiveActivityState,
  listDuePhones,
  type OwnedPhone,
  pullRefresh,
  readLiveActivityState,
} from "./live-activity-state.js";
import { agentRowWorksFor } from "./origins.js";
import type { PushDeviceToken } from "./push-device-store.js";
import { hasStartedTurn, startedTurn } from "./turn-standing.js";
import { agentReachableBy, agentVisibleTo, taskReachableBy } from "./workspace-store.js";

type LiveActivityEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const LIVE_ACTIVITY_TOKEN = {
  START: "start",
  ACTIVITY: "activity",
} as const;

export type LiveActivityTokenKind = (typeof LIVE_ACTIVITY_TOKEN)[keyof typeof LIVE_ACTIVITY_TOKEN];

const PhoneTokensSchema = Schema.Struct({
  pushDeviceId: Schema.String,
  token: Schema.String,
  environment: pushEnvironmentSchema,
  bundleId: Schema.String,
  notify: pushNotifySchema,
  startToken: Schema.NullOr(Schema.String),
  activityToken: Schema.NullOr(Schema.String),
});

export type LiveActivityPhone = typeof PhoneTokensSchema.Type & LiveActivityState;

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

const TokenHeldSchema = Schema.Struct({
  ...OwnRowSchema.fields,
  startToken: Schema.optionalKey(Schema.String),
  activityToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const ownRow = ({ userId, pushDeviceId }: OwnedPhone) =>
  and(eq(pushDevice.id, pushDeviceId), eq(pushDevice.userId, userId));

const activityTokenIs = (token: string | null) =>
  token === null ? isNull(pushDevice.liveActivityToken) : eq(pushDevice.liveActivityToken, token);

const findOwnPhone = SqlSchema.findOneOption({
  Request: OwnPhoneSchema,
  Result: Schema.Struct({
    pushDeviceId: Schema.String,
    activityToken: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, token, environment }) =>
    Database.use((db) =>
      db
        .select({ pushDeviceId: pushDevice.id, activityToken: pushDevice.liveActivityToken })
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

const findOwnHolding = findRows({
  Request: TokenHeldSchema,
  execute: ({ startToken, activityToken, ...phone }) =>
    Database.use((db) =>
      db
        .select({ pushDeviceId: pushDevice.id })
        .from(pushDevice)
        .where(
          and(
            ownRow(phone),
            startToken === undefined
              ? undefined
              : eq(pushDevice.liveActivityStartToken, startToken),
            activityToken === undefined ? undefined : activityTokenIs(activityToken),
          ),
        ),
    ),
});

const updateStartToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ token, ...phone }) =>
    Database.use((db) =>
      db.update(pushDevice).set({ liveActivityStartToken: token }).where(ownRow(phone)),
    ),
});

const updateActivityToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ token, ...phone }) =>
    Database.use((db) =>
      db.update(pushDevice).set({ liveActivityToken: token }).where(ownRow(phone)),
    ),
});

const clearOwnStartToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ token, ...phone }) =>
    Database.use((db) =>
      db
        .update(pushDevice)
        .set({ liveActivityStartToken: null })
        .where(and(ownRow(phone), eq(pushDevice.liveActivityStartToken, token))),
    ),
});

const clearOwnActivityToken = SqlSchema.void({
  Request: Schema.Struct({ ...OwnRowSchema.fields, token: Schema.String }),
  execute: ({ token, ...phone }) =>
    Database.use((db) =>
      db
        .update(pushDevice)
        .set({ liveActivityToken: null })
        .where(and(ownRow(phone), eq(pushDevice.liveActivityToken, token))),
    ),
});

const findOwnPhones = SqlSchema.findAll({
  Request: Schema.String,
  Result: PhoneTokensSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          pushDeviceId: pushDevice.id,
          token: pushDevice.token,
          environment: pushDevice.environment,
          bundleId: pushDevice.bundleId,
          notify: pushDevice.notify,
          startToken: pushDevice.liveActivityStartToken,
          activityToken: pushDevice.liveActivityToken,
        })
        .from(pushDevice)
        .where(eq(pushDevice.userId, userId))
        .orderBy(asc(pushDevice.id)),
    ),
});

const findOwners = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: OwnRowSchema,
  execute: (pushDeviceIds) =>
    Database.use((db) =>
      db
        .select({ pushDeviceId: pushDevice.id, userId: pushDevice.userId })
        .from(pushDevice)
        .where(inArray(pushDevice.id, [...pushDeviceIds])),
    ),
});

const NO_STATE: LiveActivityState = {
  startedAt: null,
  sentAt: null,
  sentState: null,
  refreshDueAt: null,
  widgetSentAt: null,
  widgetSentState: null,
};

const holds = (
  phone: OwnedPhone,
  held: { readonly startToken?: string; readonly activityToken?: string | null } = {},
): LiveActivityEffect<boolean> =>
  Effect.map(findOwnHolding({ ...phone, ...held }), (rows) => rows.length > 0);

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
            agentRowWorksFor(userId, userId),
            agentVisibleTo(userId),
            startedTurn(),
            hasStartedTurn(agentTable.conversationId),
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
            startedTurn(),
            isNotNull(agentTable.userId),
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
  db: MemberDatabase,
  phone: PushDeviceToken,
  kind: LiveActivityTokenKind,
  token: string,
): LiveActivityEffect<boolean> {
  return Effect.gen(function* () {
    const { userId } = db;
    const found = yield* findOwnPhone({ userId, ...phone });

    if (Option.isNone(found)) return false;
    const { pushDeviceId, activityToken } = found.value;
    const own = { userId, pushDeviceId };

    if (kind === LIVE_ACTIVITY_TOKEN.START) {
      yield* updateStartToken({ ...own, token });
      yield* forgetWidgetPushed(own);
    } else {
      yield* updateActivityToken({ ...own, token });
      yield* joinStart(own, {
        now: yield* DateTime.nowAsDate,
        replaced: activityToken !== null && activityToken !== token,
      });
    }

    return true;
  });
}

export function endLiveActivityOnPhone(
  db: MemberDatabase,
  phone: PushDeviceToken,
  activityToken?: string,
): LiveActivityEffect<void> {
  const { userId } = db;

  return Effect.gen(function* () {
    const found = yield* findOwnPhone({ userId, ...phone });

    if (Option.isNone(found)) return;
    const { pushDeviceId, activityToken: held } = found.value;

    if (activityToken !== undefined && activityToken !== held) return;
    yield* clearStart({ userId, pushDeviceId });

    if (held !== null) yield* clearOwnActivityToken({ userId, pushDeviceId, token: held });
  });
}

export function listLiveActivityPhones(
  userId: string,
): LiveActivityEffect<readonly LiveActivityPhone[]> {
  return Effect.gen(function* () {
    const phones = yield* findOwnPhones(userId);

    const listed = yield* Effect.forEach(
      phones,
      (phone) =>
        Effect.map(readLiveActivityState({ userId, pushDeviceId: phone.pushDeviceId }), (state) =>
          state === null && phone.startToken === null && phone.activityToken === null
            ? []
            : [{ ...phone, ...(state ?? NO_STATE) }],
        ),
      { concurrency: "unbounded" },
    );

    return listed.flat();
  });
}

export function claimLiveActivityStart(
  userId: string,
  pushDeviceId: string,
  claim: { readonly startToken: string; readonly read: LiveActivityRead; readonly now: Date },
): LiveActivityEffect<boolean> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };
    const { startToken, now } = claim;
    const { startedAt, activityToken } = claim.read;

    if (!(yield* holds(own, { startToken, activityToken }))) return false;

    if (!(yield* claimStart(own, { read: startedAt, now }))) return false;

    if (activityToken !== null) yield* clearOwnActivityToken({ ...own, token: activityToken });

    return true;
  });
}

export function releaseLiveActivityStart(
  userId: string,
  pushDeviceId: string,
  claimedAt: Date,
): LiveActivityEffect<void> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };

    if (yield* holds(own, { activityToken: null })) yield* clearStartAsRead(own, claimedAt);
  });
}

export function recordLiveActivityPushed(
  userId: string,
  pushDeviceId: string,
  { activityToken, ...push }: LiveActivityPush,
): LiveActivityEffect<void> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };
    const held = activityToken === undefined ? {} : { activityToken };

    if (yield* holds(own, held)) yield* keepPushed(own, push);
  });
}

export function recordAgentsWidgetPushed(
  userId: string,
  pushDeviceId: string,
  push: { readonly sentAt: Date; readonly sentState: string },
): LiveActivityEffect<void> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };

    if (yield* holds(own)) yield* keepWidgetPushed(own, push);
  });
}

export function recordLiveActivityEnded(
  userId: string,
  pushDeviceId: string,
  read: LiveActivityRead,
): LiveActivityEffect<boolean> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };
    const { startedAt, activityToken } = read;

    if (!(yield* holds(own, { activityToken }))) return false;

    if (!(yield* clearStartAsRead(own, startedAt))) return false;

    if (activityToken !== null) yield* clearOwnActivityToken({ ...own, token: activityToken });

    return true;
  });
}

export function forgetLiveActivityToken(
  userId: string,
  pushDeviceId: string,
  kind: LiveActivityTokenKind,
  token: string,
): LiveActivityEffect<void> {
  const own = { userId, pushDeviceId };

  if (kind === LIVE_ACTIVITY_TOKEN.START) return clearOwnStartToken({ ...own, token });

  return Effect.gen(function* () {
    if (!(yield* holds(own, { activityToken: token }))) return;
    yield* clearStart(own);
    yield* clearOwnActivityToken({ ...own, token });
  });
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

export function recordLiveActivityRefreshDue(
  userId: string,
  pushDeviceId: string,
  due: { readonly read: Date | null; readonly dueAt: Date | null },
): LiveActivityEffect<boolean> {
  return Effect.gen(function* () {
    const own = { userId, pushDeviceId };

    return (yield* holds(own)) && (yield* bookRefresh(own, due));
  });
}

export function pullLiveActivityRefreshDue(
  userId: string,
  dueAt: Date,
): LiveActivityEffect<boolean> {
  return Effect.flatMap(listLiveActivityPhones(userId), (phones) =>
    pullRefresh(
      phones.map(({ pushDeviceId }) => ({ userId, pushDeviceId })),
      dueAt,
    ),
  );
}

export function listOverdueLiveActivityMembers(
  before: Date,
  limit: number,
): LiveActivityEffect<readonly OverdueMember[]> {
  return Effect.gen(function* () {
    const due = yield* listDuePhones(before, limit);

    if (due.length === 0) return [];

    const owners = new Map(
      (yield* findOwners(due.map(({ pushDeviceId }) => pushDeviceId))).map((row) => [
        row.pushDeviceId,
        row.userId,
      ]),
    );

    const stands = ({ pushDeviceId, userId }: OwnedPhone) => owners.get(pushDeviceId) === userId;
    yield* forgetPhones(due.filter((phone) => !stands(phone)));

    return Arr.dedupeWith(due.filter(stands), (one, other) => one.userId === other.userId).map(
      ({ userId, dueAt }) => ({ userId, dueAt }),
    );
  });
}
