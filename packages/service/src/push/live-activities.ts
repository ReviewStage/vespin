import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import {
  claimLiveActivityStart,
  forgetLiveActivityToken,
  LIVE_ACTIVITY_TOKEN,
  type LiveActivityPhone,
  type LiveActivityRead,
  listLiveActivityMembers,
  listLiveActivityPhones,
  listOverdueLiveActivityMembers,
  listRunningAgentsOfTask,
  listRunningAgentsUnderManager,
  listRunningAgentTurns,
  pullLiveActivityRefreshDue,
  type RunningAgent,
  type RunningAgentTurn,
  readAgentManagers,
  readNextSnoozeEnd,
  recordAgentsWidgetPushed,
  recordLiveActivityEnded,
  recordLiveActivityPushed,
  recordLiveActivityRefreshDue,
  releaseLiveActivityStart,
} from "@repo/database/models/live-activity-store";
import { listAgentRequesters } from "@repo/database/models/origins";
import { PUSH_KIND } from "@repo/features/inbox-push-wire";
import {
  LIVE_ACTIVITY_ATTRIBUTES_TYPE,
  LIVE_ACTIVITY_BOUNDS,
  type LiveActivityAgent,
  type LiveActivityContentState,
  type LiveActivityManager,
  liveActivityContentStateSchema,
} from "@repo/features/live-activity-wire";
import { agentName, providerOf } from "@repo/features/model-label";
import { PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { causeKind } from "@repo/runtime/effect";
import { cutText } from "@repo/wire";
import { Cause, Clock, Context, Duration, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { afterResponse } from "../http/after-response.js";
import {
  agentThreadMembers,
  inboxItemWaitsOn,
  inboxWaitingCount,
  taskThreadMembers,
} from "../inbox/inbox-store.js";
import { type LateCatches, lateAmong } from "../maintenance/late-catch.js";
import {
  APNS_DELIVERY,
  APNS_LIVE_ACTIVITY_EVENT,
  APNS_PRIORITY,
  APNS_PUSH_TYPE,
  type ApnsDelivery,
  type ApnsPayload,
  type ApnsPriority,
  ApnsSender,
} from "./apns.js";

export const LIVE_ACTIVITY_CAUSE = {
  ROUTINE: "routine",
  ASKED: "asked",
} as const;

export type LiveActivityCause = (typeof LIVE_ACTIVITY_CAUSE)[keyof typeof LIVE_ACTIVITY_CAUSE];

const LIVE_ACTIVITY_PUSH = {
  THROTTLE: Duration.seconds(30),
  STALE_AFTER: Duration.minutes(15),
  DISMISS_AFTER: Duration.minutes(10),
  LIFETIME: Duration.hours(8),
  ROTATE_AFTER: Duration.minutes(7 * 60 + 45),
  LONGEST_TURN: Duration.hours(8),
  START_HOLD: Duration.minutes(1),
  SWEEP_BATCH: 200,
  SWEEP_CONCURRENCY: 8,
  SWEEP_BUDGET: Duration.seconds(60),
  RETRY_AFTER: Duration.minutes(1),
  FOLLOW_UP: Duration.seconds(1),
} as const;

const AGENTS_WIDGET_PUSH = {
  QUIET: Duration.minutes(20),
  BURST: Duration.minutes(1),
} as const;

const decodeSentWidgetState = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      running: liveActivityContentStateSchema.fields.running,
      waiting: liveActivityContentStateSchema.fields.waiting,
    }),
  ),
);

const NOTHING_SHOWN: LiveActivityContentState = { running: 0, waiting: 0, agents: [] };

interface ShownState {
  readonly state: LiveActivityContentState;
  readonly changesAt: number | null;
}

interface LiveActivityNext {
  readonly dueAt: number | null;
  readonly failed: boolean;
  readonly sent: boolean;
}

const NOTHING_DUE: LiveActivityNext = { dueAt: null, failed: false, sent: false };

const START_ALERT_BODY = "Started working.";

const ESCAPED_IN_JSON = /[\p{Cc}\p{Cs}]/gu;

function clipped(words: string, bound: number): string {
  return cutText(words.replace(ESCAPED_IN_JSON, " "), bound, { trimEnd: true });
}

function epochSeconds(ms: number): number {
  return Math.floor(ms / 1000);
}

function listedAgents(userId: string, running: readonly RunningAgentTurn[]) {
  return Effect.gen(function* () {
    const shown = running.slice(0, LIVE_ACTIVITY_BOUNDS.MAX_AGENTS);

    const listed = yield* Effect.forEach(shown, (turn) =>
      Effect.map(
        readAgent(userId, turn.agentId),
        Option.map((agent): LiveActivityAgent => {
          const listed = {
            id: agent.id,
            title: clipped(agentName(agent), LIVE_ACTIVITY_BOUNDS.MAX_TITLE_CHARS),
            startedAt: turn.startedAt.getTime(),
          };

          const harness = providerOf(agent.model);

          return harness === undefined ? listed : { ...listed, harness };
        }),
      ),
    );

    return listed.flatMap((each) => (Option.isSome(each) ? [each.value] : []));
  });
}

function managerRowsOf(
  userId: string,
  running: readonly RunningAgentTurn[],
): Effect.Effect<
  Pick<LiveActivityContentState, "managers" | "unmanaged">,
  StoreFailure,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const managerOf = yield* readAgentManagers(
      userId,
      running.map((turn) => turn.agentId),
    );

    const rows = new Map<string, LiveActivityManager>();
    const turnsUnder = new Map<string, RunningAgentTurn[]>();
    const managersWorking = new Set<string>();
    const loose: RunningAgentTurn[] = [];

    for (const turn of running) {
      const manager = managerOf.get(turn.agentId);

      if (manager === undefined) {
        loose.push(turn);
        continue;
      }

      const under = turnsUnder.get(manager.id) ?? [];
      turnsUnder.set(manager.id, under);

      if (turn.agentId === manager.id) managersWorking.add(manager.id);
      else if (under.length < LIVE_ACTIVITY_BOUNDS.MAX_MANAGER_AGENTS) under.push(turn);

      const row = rows.get(manager.id);
      rows.set(
        manager.id,
        row === undefined
          ? {
              id: manager.id,
              name: clipped(agentName(manager), LIVE_ACTIVITY_BOUNDS.MAX_TITLE_CHARS),
              face: manager.face,
              working: 1,
            }
          : { ...row, working: row.working + 1 },
      );
    }

    const [top, ...rest] = [...rows.values()]
      .sort((a, b) => b.working - a.working)
      .slice(0, LIVE_ACTIVITY_BOUNDS.MAX_ROWS);

    if (top === undefined) return {};

    const topAgents = yield* listedAgents(userId, turnsUnder.get(top.id) ?? []);
    const agentsWorking = top.working - (managersWorking.has(top.id) ? 1 : 0);
    const unlisted = Math.max(0, agentsWorking - topAgents.length);
    const managers = [{ ...top, agents: topAgents, unlisted }, ...rest];
    const room = LIVE_ACTIVITY_BOUNDS.MAX_ROWS - managers.length;

    return { managers, unmanaged: yield* listedAgents(userId, loose.slice(0, room)) };
  });
}

function shownOf(running: readonly RunningAgentTurn[], now: number): readonly RunningAgentTurn[] {
  const longest = Duration.toMillis(LIVE_ACTIVITY_PUSH.LONGEST_TURN);

  return running.filter((turn) => now - turn.startedAt.getTime() < longest);
}

function cutOf(running: readonly RunningAgentTurn[]): number | null {
  if (running.length === 0) return null;
  const longest = Duration.toMillis(LIVE_ACTIVITY_PUSH.LONGEST_TURN);

  return Math.min(...running.map((turn) => turn.startedAt.getTime() + longest));
}

function shownStateOf(
  userId: string,
  now: number,
): Effect.Effect<ShownState, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const running = shownOf(yield* listRunningAgentTurns(userId), now);

    const state = {
      running: running.length,
      waiting: yield* inboxWaitingCount(userId, now),
      agents: running.length === 0 ? [] : yield* listedAgents(userId, running),
      ...(yield* managerRowsOf(userId, running)),
    };

    const snoozeEnds = yield* readNextSnoozeEnd(userId, new Date(now));

    return { state, changesAt: earliestOf([cutOf(running), snoozeEnds?.getTime() ?? null]) };
  });
}

function startPayload(state: LiveActivityContentState, now: number): ApnsPayload {
  return {
    aps: {
      timestamp: epochSeconds(now),
      event: APNS_LIVE_ACTIVITY_EVENT.START,
      "input-push-token": 1,
      "attributes-type": LIVE_ACTIVITY_ATTRIBUTES_TYPE,
      attributes: {},
      "content-state": state,
      "stale-date": epochSeconds(now + Duration.toMillis(LIVE_ACTIVITY_PUSH.STALE_AFTER)),
      alert: { title: state.agents[0]?.title ?? "Your agents", body: START_ALERT_BODY },
    },
  };
}

function updatePayload(state: LiveActivityContentState, now: number): ApnsPayload {
  return {
    aps: {
      timestamp: epochSeconds(now),
      event: APNS_LIVE_ACTIVITY_EVENT.UPDATE,
      "content-state": state,
      "stale-date": epochSeconds(now + Duration.toMillis(LIVE_ACTIVITY_PUSH.STALE_AFTER)),
    },
  };
}

function endPayload(state: LiveActivityContentState, now: number, dismissAt: number): ApnsPayload {
  return {
    aps: {
      timestamp: epochSeconds(now),
      event: APNS_LIVE_ACTIVITY_EVENT.END,
      "content-state": state,
      "dismissal-date": epochSeconds(dismissAt),
    },
  };
}

type ActivityRead = Pick<LiveActivityPhone, "startedAt" | "activityToken" | "sentAt">;

function confirmed(phone: ActivityRead & { readonly startedAt: Date }): boolean {
  return (
    phone.activityToken !== null ||
    (phone.sentAt !== null && phone.sentAt.getTime() >= phone.startedAt.getTime())
  );
}

function standsOn(phone: LiveActivityPhone, now: number): boolean {
  if (phone.startedAt === null) return false;
  const age = now - phone.startedAt.getTime();

  const limit =
    phone.activityToken === null ? LIVE_ACTIVITY_PUSH.LIFETIME : LIVE_ACTIVITY_PUSH.ROTATE_AFTER;

  if (age >= Duration.toMillis(limit)) return false;

  return (
    confirmed({ ...phone, startedAt: phone.startedAt }) ||
    age < Duration.toMillis(LIVE_ACTIVITY_PUSH.START_HOLD)
  );
}

function activityEnds(activity: ActivityRead & { readonly startedAt: Date }, now: number): number {
  const started = activity.startedAt.getTime();

  if (!confirmed(activity)) return started + Duration.toMillis(LIVE_ACTIVITY_PUSH.START_HOLD);
  const rotation = started + Duration.toMillis(LIVE_ACTIVITY_PUSH.ROTATE_AFTER);

  if (activity.activityToken !== null) return rotation;

  if (rotation > now) return rotation;

  return started + Duration.toMillis(LIVE_ACTIVITY_PUSH.LIFETIME);
}

function standingDue(
  activity: ActivityRead,
  changesAt: number | null,
  now: number,
): LiveActivityNext {
  if (activity.startedAt === null) return NOTHING_DUE;
  const ends = activityEnds({ ...activity, startedAt: activity.startedAt }, now);

  return {
    dueAt: changesAt === null ? ends : Math.min(ends, changesAt),
    failed: false,
    sent: false,
  };
}

function failedAt(now: number): LiveActivityNext {
  return {
    dueAt: now + Duration.toMillis(LIVE_ACTIVITY_PUSH.RETRY_AFTER),
    failed: true,
    sent: false,
  };
}

function dueBy(dueAt: number | null): LiveActivityNext {
  return { dueAt, failed: false, sent: false };
}

function earliestOf(dueTimes: readonly (number | null)[]): number | null {
  const due = dueTimes.filter((dueAt) => dueAt !== null);

  return due.length === 0 ? null : Math.min(...due);
}

function earliest(nexts: readonly LiveActivityNext[]): LiveActivityNext {
  return {
    dueAt: earliestOf(nexts.map((next) => next.dueAt)),
    failed: nexts.some((next) => next.failed),
    sent: nexts.some((next) => next.sent),
  };
}

function retryKept(next: LiveActivityNext, stored: number | null, now: number): number | null {
  if (!next.failed || stored === null || next.dueAt === null) return next.dueAt;

  return stored > now && stored <= next.dueAt ? stored : next.dueAt;
}

function sendTo(
  phone: LiveActivityPhone,
  token: string,
  payload: ApnsPayload,
  priority: ApnsPriority,
  expiresAfter: Duration.Duration,
  now: number,
): Effect.Effect<ApnsDelivery, never, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const sender = yield* ApnsSender;

    return yield* sender.send({
      device: { token, environment: phone.environment, bundleId: phone.bundleId },
      pushType: APNS_PUSH_TYPE.LIVE_ACTIVITY,
      payload,
      priority,
      expiration: epochSeconds(now + Duration.toMillis(expiresAfter)),
    });
  });
}

function startOn(
  userId: string,
  phone: LiveActivityPhone,
  read: LiveActivityRead,
  shown: ShownState,
  now: number,
): Effect.Effect<LiveActivityNext, StoreFailure, DatabaseServices | ApnsSender> {
  const { pushDeviceId, startToken } = phone;
  const { state } = shown;

  if (startToken === null) return Effect.succeed(NOTHING_DUE);
  const claimedAt = new Date(now);

  return Effect.uninterruptible(
    Effect.gen(function* () {
      if (
        !(yield* claimLiveActivityStart(userId, pushDeviceId, { startToken, read, now: claimedAt }))
      ) {
        return NOTHING_DUE;
      }

      const delivery = yield* sendTo(
        phone,
        startToken,
        startPayload(state, now),
        APNS_PRIORITY.IMMEDIATE,
        LIVE_ACTIVITY_PUSH.STALE_AFTER,
        now,
      );

      if (delivery === APNS_DELIVERY.DELIVERED) {
        const sentState = JSON.stringify(state);

        yield* recordLiveActivityPushed(userId, pushDeviceId, {
          sentAt: claimedAt,
          sentState,
          startedAt: claimedAt,
        });

        const started = { startedAt: claimedAt, activityToken: null, sentAt: claimedAt };

        return { ...standingDue(started, shown.changesAt, now), sent: true };
      }

      if (delivery === APNS_DELIVERY.FAILED) return failedAt(now);

      if (delivery === APNS_DELIVERY.TOKEN_GONE) {
        yield* forgetLiveActivityToken(userId, pushDeviceId, LIVE_ACTIVITY_TOKEN.START, startToken);
      }

      yield* releaseLiveActivityStart(userId, pushDeviceId, claimedAt);

      return NOTHING_DUE;
    }),
  );
}

function endOn(
  userId: string,
  phone: LiveActivityPhone,
  read: LiveActivityRead,
  state: LiveActivityContentState,
  now: number,
): Effect.Effect<LiveActivityNext, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const never = phone.notify === PUSH_NOTIFY.NEVER;

    const running = yield* listRunningAgentTurns(userId);
    const readAt = yield* Clock.currentTimeMillis;
    const stillShown = shownOf(running, readAt);

    if (!never && stillShown.length > 0) return standingDue(phone, cutOf(stillShown), readAt);

    const dismissAt =
      running.length > 0 ? now : now + Duration.toMillis(LIVE_ACTIVITY_PUSH.DISMISS_AFTER);

    if (phone.activityToken !== null) {
      const delivery = yield* sendTo(
        phone,
        phone.activityToken,
        endPayload(never ? NOTHING_SHOWN : state, now, dismissAt),
        APNS_PRIORITY.IMMEDIATE,
        LIVE_ACTIVITY_PUSH.LIFETIME,
        now,
      );

      if (delivery === APNS_DELIVERY.FAILED) return failedAt(now);
    }

    const ended = yield* recordLiveActivityEnded(userId, phone.pushDeviceId, read);

    if (!ended || never) return NOTHING_DUE;
    const restartAt = yield* Clock.currentTimeMillis;
    const restart = yield* shownStateOf(userId, restartAt);

    if (restart.state.running === 0) return NOTHING_DUE;
    const cleared = { startedAt: null, activityToken: null };

    return yield* startOn(
      userId,
      { ...phone, ...cleared, sentState: null },
      cleared,
      restart,
      restartAt,
    );
  });
}

function dismissAgedOn(
  userId: string,
  phone: LiveActivityPhone,
  read: LiveActivityRead,
  state: LiveActivityContentState,
  now: number,
): Effect.Effect<LiveActivityRead | null, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    if (phone.activityToken === null) return read;
    const shown = phone.notify === PUSH_NOTIFY.NEVER ? NOTHING_SHOWN : state;

    const delivery = yield* sendTo(
      phone,
      phone.activityToken,
      endPayload(shown, now, now),
      APNS_PRIORITY.IMMEDIATE,
      LIVE_ACTIVITY_PUSH.LIFETIME,
      now,
    );

    if (delivery === APNS_DELIVERY.FAILED) return null;

    if (delivery !== APNS_DELIVERY.TOKEN_GONE) return read;

    yield* forgetLiveActivityToken(
      userId,
      phone.pushDeviceId,
      LIVE_ACTIVITY_TOKEN.ACTIVITY,
      phone.activityToken,
    );

    return { startedAt: null, activityToken: null };
  });
}

function refreshPhone(
  userId: string,
  phone: LiveActivityPhone,
  shown: ShownState,
  cause: LiveActivityCause,
  now: number,
): Effect.Effect<LiveActivityNext, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const { pushDeviceId } = phone;
    const { state } = shown;
    const read = { startedAt: phone.startedAt, activityToken: phone.activityToken };
    const wanted = state.running > 0 && phone.notify !== PUSH_NOTIFY.NEVER;

    if (!standsOn(phone, now)) {
      const left = yield* dismissAgedOn(userId, phone, read, state, now);

      if (left === null) return failedAt(now);

      if (wanted) return yield* startOn(userId, phone, left, shown, now);

      if (left.startedAt !== null) yield* recordLiveActivityEnded(userId, pushDeviceId, left);

      return NOTHING_DUE;
    }

    if (!wanted) return yield* endOn(userId, phone, read, state, now);
    const sentState = JSON.stringify(state);
    const standing = standingDue(phone, shown.changesAt, now);

    if (phone.startedAt === null || phone.activityToken === null || sentState === phone.sentState) {
      return standing;
    }

    const asked = cause === LIVE_ACTIVITY_CAUSE.ASKED;

    if (!asked && phone.sentAt !== null) {
      const throttleEnds = phone.sentAt.getTime() + Duration.toMillis(LIVE_ACTIVITY_PUSH.THROTTLE);

      if (now < throttleEnds) return earliest([standing, dueBy(throttleEnds)]);
    }

    const delivery = yield* sendTo(
      phone,
      phone.activityToken,
      updatePayload(state, now),
      asked ? APNS_PRIORITY.IMMEDIATE : APNS_PRIORITY.CONSERVE_POWER,
      LIVE_ACTIVITY_PUSH.STALE_AFTER,
      now,
    );

    if (delivery === APNS_DELIVERY.TOKEN_GONE) {
      yield* forgetLiveActivityToken(
        userId,
        pushDeviceId,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        phone.activityToken,
      );

      return NOTHING_DUE;
    }

    if (delivery === APNS_DELIVERY.FAILED) return failedAt(now);

    if (delivery !== APNS_DELIVERY.DELIVERED) return standing;
    yield* recordLiveActivityPushed(userId, pushDeviceId, {
      sentAt: new Date(now),
      sentState,
      startedAt: phone.startedAt,
      activityToken: phone.activityToken,
    });

    return { ...standing, sent: true };
  });
}

function widgetPayload(state: LiveActivityContentState): ApnsPayload {
  return {
    aps: { "content-available": 1, badge: state.waiting },
    kind: PUSH_KIND.AGENTS,
    state,
  };
}

function needsYouMoved(sentState: string, state: LiveActivityContentState): boolean {
  return Option.match(decodeSentWidgetState(sentState), {
    onNone: () => true,
    onSome: (sent) =>
      sent.waiting !== state.waiting || (sent.running === 0) !== (state.running === 0),
  });
}

function widgetPushAt(
  phone: LiveActivityPhone,
  state: LiveActivityContentState,
  sentState: string,
  now: number,
): number | null {
  const { widgetSentAt, widgetSentState } = phone;

  if (widgetSentState === sentState) return null;

  if (widgetSentAt === null || widgetSentState === null) return now;

  const gap = needsYouMoved(widgetSentState, state)
    ? AGENTS_WIDGET_PUSH.BURST
    : AGENTS_WIDGET_PUSH.QUIET;

  return Math.max(now, widgetSentAt.getTime() + Duration.toMillis(gap));
}

function refreshWidgetOn(
  userId: string,
  phone: LiveActivityPhone,
  shown: ShownState,
  now: number,
): Effect.Effect<LiveActivityNext, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    if (phone.notify === PUSH_NOTIFY.NEVER) return NOTHING_DUE;
    const { state, changesAt } = shown;
    const sentState = JSON.stringify(state);
    const pushAt = widgetPushAt(phone, state, sentState, now);
    const settled = dueBy(changesAt);

    if (pushAt === null) return settled;

    if (pushAt > now) return earliest([settled, dueBy(pushAt)]);
    const sender = yield* ApnsSender;

    const delivery = yield* sender.send({
      device: { token: phone.token, environment: phone.environment, bundleId: phone.bundleId },
      pushType: APNS_PUSH_TYPE.BACKGROUND,
      payload: widgetPayload(state),
      expiration: epochSeconds(now + Duration.toMillis(AGENTS_WIDGET_PUSH.QUIET)),
    });

    if (delivery === APNS_DELIVERY.FAILED) return failedAt(now);

    if (delivery !== APNS_DELIVERY.DELIVERED) return settled;
    yield* recordAgentsWidgetPushed(userId, phone.pushDeviceId, {
      sentAt: new Date(now),
      sentState,
    });

    return { ...settled, sent: true };
  });
}

interface RefreshedActivity {
  readonly dueAt: number | null;
  readonly moved: boolean;
  readonly wasDue: number | null;
}

const NOTHING_REFRESHED: RefreshedActivity = { dueAt: null, moved: false, wasDue: null };

function pushedOn(
  userId: string,
  phone: LiveActivityPhone,
  shown: ShownState,
  cause: LiveActivityCause,
  now: number,
): Effect.Effect<LiveActivityNext, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const refreshed = phone.notify !== PUSH_NOTIFY.NEVER || phone.startedAt !== null;

    const activity = refreshed
      ? yield* refreshPhone(userId, phone, shown, cause, now)
      : NOTHING_DUE;

    return earliest([activity, yield* refreshWidgetOn(userId, phone, shown, now)]);
  });
}

function followUpOf(
  userId: string,
  shown: ShownState,
  nexts: readonly LiveActivityNext[],
): Effect.Effect<number | null, never, DatabaseServices> {
  return Effect.gen(function* () {
    if (!nexts.some((next) => next.sent)) return null;
    const now = yield* Clock.currentTimeMillis;

    const moved = yield* Effect.map(
      shownStateOf(userId, now),
      (again) => JSON.stringify(again.state) !== JSON.stringify(shown.state),
    ).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a pushed live activity's state was not read again: ${failure._tag}`),
          true,
        ),
      ),
    );

    return moved ? now + Duration.toMillis(LIVE_ACTIVITY_PUSH.FOLLOW_UP) : null;
  });
}

function dueRecordedOn(
  userId: string,
  phone: LiveActivityPhone,
  next: LiveActivityNext,
  now: number,
): Effect.Effect<Omit<RefreshedActivity, "wasDue">, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const stored = phone.refreshDueAt?.getTime() ?? null;
    const dueAt = retryKept(next, stored, now);

    if (stored === dueAt) return { dueAt, moved: false };

    const moved = yield* recordLiveActivityRefreshDue(userId, phone.pushDeviceId, {
      read: phone.refreshDueAt,
      dueAt: dueAt === null ? null : new Date(dueAt),
    });

    return { dueAt, moved };
  });
}

const outsideTransaction = <A, E>(work: Effect.Effect<A, E, DatabaseServices>) =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.updateContext(work, (context: Context.Context<DatabaseServices>) =>
      Context.omit(client.transactionService)(context),
    ),
  );

const armedFor = (userId: string, dueAt: number) =>
  outsideTransaction(armDueCheck({ kind: DUE_CHECK_KIND.LIVE_ACTIVITY, id: userId, dueAt }));

function refreshedLiveActivity(
  userId: string,
  cause: LiveActivityCause,
): Effect.Effect<RefreshedActivity, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = yield* Effect.serviceOption(ApnsSender);

    if (Option.isNone(sender)) return NOTHING_REFRESHED;
    const phones = yield* listLiveActivityPhones(userId);

    const waiting = phones.some(
      (phone) =>
        phone.notify !== PUSH_NOTIFY.NEVER ||
        phone.startedAt !== null ||
        phone.refreshDueAt !== null,
    );

    if (!waiting) return NOTHING_REFRESHED;
    const now = yield* Clock.currentTimeMillis;
    const shown = yield* shownStateOf(userId, now);

    const pushed = yield* Effect.forEach(phones, (phone) =>
      Effect.map(pushedOn(userId, phone, shown, cause, now), (next) => ({ phone, next })),
    ).pipe(Effect.provideService(ApnsSender, sender.value));

    const nexts = yield* Effect.forEach(pushed, ({ phone, next }) =>
      dueRecordedOn(userId, phone, next, now),
    );

    const followUp = yield* followUpOf(
      userId,
      shown,
      pushed.map(({ next }) => next),
    );

    if (followUp !== null && (yield* pullLiveActivityRefreshDue(userId, new Date(followUp)))) {
      yield* armedFor(userId, followUp);
    }

    return {
      dueAt: earliestOf(nexts.map((next) => next.dueAt)),
      moved: nexts.some((next) => next.moved),
      wasDue: earliestOf(phones.map((phone) => phone.refreshDueAt?.getTime() ?? null)),
    };
  });
}

function refreshedAndArmed(
  userId: string,
  cause: LiveActivityCause,
): Effect.Effect<RefreshedActivity, StoreFailure, DatabaseServices> {
  return Effect.tap(refreshedLiveActivity(userId, cause), (next) =>
    next.moved && next.dueAt !== null ? armedFor(userId, next.dueAt) : Effect.void,
  );
}

export function refreshLiveActivity(
  userId: string,
  cause: LiveActivityCause,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.asVoid(refreshedAndArmed(userId, cause));
}

function refreshedOrLogged(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a live activity was not refreshed: ${failure._tag}`),
    ),
  );
}

function refreshedMembers(
  members: Effect.Effect<readonly (string | null)[], StoreFailure, DatabaseServices>,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.flatMap(members, (userIds) =>
    Effect.forEach(new Set(userIds.filter((userId) => userId !== null)), refreshedOrLogged, {
      discard: true,
    }),
  );
}

export function refreshLiveActivitiesOfTurn(turn: {
  readonly userId: string;
  readonly conversationId: string;
}): Effect.Effect<void, never, DatabaseServices> {
  return Effect.gen(function* () {
    yield* refreshedOrLogged(turn.userId);

    const requesters = yield* listAgentRequesters(turn.conversationId).pipe(
      Effect.catch((failure) =>
        Effect.as(Effect.logWarning(`a turn's requesters were not read: ${failure._tag}`), []),
      ),
    );

    yield* Effect.forEach(
      requesters.filter((userId) => userId !== turn.userId),
      refreshedOrLogged,
      { discard: true },
    );
  });
}

export function refreshLiveActivitiesAfterResponse(
  userIds: readonly (string | null)[],
): Effect.Effect<void, never, DatabaseServices> {
  return afterResponse(
    "a changed live activity's refresh",
    outsideTransaction(refreshedMembers(Effect.succeed(userIds))),
  );
}

export function refreshTaskThreadsAfterResponse(
  taskId: string,
  alsoWaitedOn: readonly (string | null)[],
): Effect.Effect<void, never, DatabaseServices> {
  return afterResponse(
    "a changed task's thread members' live activities",
    outsideTransaction(
      refreshedMembers(
        Effect.map(taskThreadMembers(taskId), (members) => [...alsoWaitedOn, ...members]),
      ),
    ),
  );
}

export function refreshItemWaitersAfterResponse(
  itemId: string,
  waitedOn: string | null,
): Effect.Effect<void, never, DatabaseServices> {
  return afterResponse(
    "an inbox item's waiters' live activities",
    outsideTransaction(
      refreshedMembers(
        inboxItemWaitsOn(itemId).pipe(
          Effect.map((waiter) => [waitedOn, Option.getOrNull(waiter)]),
          Effect.orElseSucceed(() => [waitedOn]),
        ),
      ),
    ),
  );
}

export function refreshAgentThreadsAfterResponse(
  agentIds: readonly string[],
): Effect.Effect<void, never, DatabaseServices> {
  return afterResponse(
    "an archived agent's thread members' live activities",
    outsideTransaction(refreshedMembers(agentThreadMembers(agentIds))),
  );
}

export function refreshAgentLiveActivitiesAfterResponse(agent: {
  readonly userId: string;
  readonly conversationId: string;
}): Effect.Effect<void, never, DatabaseServices> {
  return afterResponse(
    "a changed agent's live activities",
    outsideTransaction(refreshLiveActivitiesOfTurn(agent)),
  );
}

function refreshedRunningAgents(
  label: string,
  running: Effect.Effect<readonly RunningAgent[], StoreFailure, DatabaseServices>,
): Effect.Effect<void, never, DatabaseServices> {
  const members = Effect.flatMap(running, (agents) =>
    Effect.map(
      Effect.forEach(agents, (agent) =>
        Effect.map(listAgentRequesters(agent.conversationId), (requesters) => [
          agent.userId,
          ...requesters,
        ]),
      ),
      (each) => each.flat(),
    ),
  );

  return afterResponse(label, outsideTransaction(refreshedMembers(members)));
}

export function refreshTaskAgentsLiveActivitiesAfterResponse(
  taskId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return refreshedRunningAgents(
    "a task's running agents' live activities",
    listRunningAgentsOfTask(taskId),
  );
}

export function refreshManagedLiveActivitiesAfterResponse(
  managerId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return refreshedRunningAgents(
    "a Manager's running agents' live activities",
    listRunningAgentsUnderManager(managerId),
  );
}

export const liveActivityDueCheck: DueCheckHandler = {
  handle: (userId, dueAt) =>
    Effect.gen(function* () {
      const next = yield* refreshedLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE);

      if (next.dueAt === null) return DUE_CHECK_SETTLED;

      return next.dueAt > dueAt ? dueCheckMoved(next.dueAt) : DUE_CHECK_ACTED;
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(listOverdueLiveActivityMembers(new Date(now - graceMs), limit), (members) =>
      members.map((member) => ({ id: member.userId, dueAt: member.dueAt.getTime() })),
    ),
};

export function refreshLiveActivities(
  late?: LateCatches,
): Effect.Effect<number, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const members = yield* listLiveActivityMembers(LIVE_ACTIVITY_PUSH.SWEEP_BATCH);
    const read = yield* Clock.currentTimeMillis;
    const until = read + Duration.toMillis(LIVE_ACTIVITY_PUSH.SWEEP_BUDGET);

    const refreshed = (userId: string) =>
      Effect.gen(function* () {
        if ((yield* Clock.currentTimeMillis) >= until) return;
        const { wasDue } = yield* refreshedAndArmed(userId, LIVE_ACTIVITY_CAUSE.ROUTINE);
        late?.add(lateAmong(wasDue === null ? [] : [wasDue], read));
      }).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.logWarning(`a live activity was not refreshed: ${causeKind(cause)}`),
        ),
      );

    yield* Effect.forEach(members, refreshed, {
      concurrency: LIVE_ACTIVITY_PUSH.SWEEP_CONCURRENCY,
      discard: true,
    });

    return members.length;
  });
}
