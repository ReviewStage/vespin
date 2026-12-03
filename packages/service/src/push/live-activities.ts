import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import {
  claimLiveActivityStart,
  forgetLiveActivityToken,
  LIVE_ACTIVITY_TOKEN,
  type LiveActivityPhone,
  type LiveActivityRead,
  listLiveActivityMembers,
  listLiveActivityPhones,
  listRunningAgentTurns,
  type RunningAgentTurn,
  readAgentManagers,
  recordLiveActivityEnded,
  recordLiveActivityPushed,
  releaseLiveActivityStart,
} from "@repo/database/models/live-activity-store";
import {
  LIVE_ACTIVITY_ATTRIBUTES_TYPE,
  LIVE_ACTIVITY_BOUNDS,
  type LiveActivityAgent,
  type LiveActivityContentState,
  type LiveActivityManager,
} from "@repo/features/live-activity-wire";
import { agentName, providerOf } from "@repo/features/model-label";
import { PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { causeKind } from "@repo/runtime/effect";
import { cutText } from "@repo/wire";
import { Cause, Clock, Duration, Effect, Option } from "effect";
import { inboxWaitingCount } from "../inbox/inbox-store.js";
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
} as const;

const NOTHING_SHOWN: LiveActivityContentState = { running: 0, waiting: 0, agents: [] };

const START_ALERT_BODY = "Started working.";

function clipped(words: string, bound: number): string {
  return cutText(words, bound, { trimEnd: true });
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
    const loose: RunningAgentTurn[] = [];

    for (const turn of running) {
      const manager = managerOf.get(turn.agentId);

      if (manager === undefined) {
        loose.push(turn);
        continue;
      }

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

    if (rows.size === 0) return {};

    const managers = [...rows.values()]
      .sort((a, b) => b.working - a.working)
      .slice(0, LIVE_ACTIVITY_BOUNDS.MAX_ROWS);

    const room = LIVE_ACTIVITY_BOUNDS.MAX_ROWS - managers.length;

    return { managers, unmanaged: yield* listedAgents(userId, loose.slice(0, room)) };
  });
}

function shownOf(running: readonly RunningAgentTurn[], now: number): readonly RunningAgentTurn[] {
  const longest = Duration.toMillis(LIVE_ACTIVITY_PUSH.LONGEST_TURN);

  return running.filter((turn) => now - turn.startedAt.getTime() < longest);
}

function contentStateOf(
  userId: string,
  now: number,
): Effect.Effect<LiveActivityContentState, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const running = shownOf(yield* listRunningAgentTurns(userId), now);

    return {
      running: running.length,
      waiting: yield* inboxWaitingCount(userId, now),
      agents: running.length === 0 ? [] : yield* listedAgents(userId, running),
      ...(yield* managerRowsOf(userId, running)),
    };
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

function standsOn(phone: LiveActivityPhone, now: number): boolean {
  if (phone.startedAt === null) return false;
  const age = now - phone.startedAt.getTime();

  const limit =
    phone.activityToken === null ? LIVE_ACTIVITY_PUSH.LIFETIME : LIVE_ACTIVITY_PUSH.ROTATE_AFTER;

  if (age >= Duration.toMillis(limit)) return false;

  const confirmed =
    phone.activityToken !== null ||
    (phone.sentAt !== null && phone.sentAt.getTime() >= phone.startedAt.getTime());

  return confirmed || age < Duration.toMillis(LIVE_ACTIVITY_PUSH.START_HOLD);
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
  state: LiveActivityContentState,
  now: number,
): Effect.Effect<void, StoreFailure, DatabaseServices | ApnsSender> {
  const { pushDeviceId, startToken } = phone;

  if (startToken === null) return Effect.void;
  const claimedAt = new Date(now);

  return Effect.uninterruptible(
    Effect.gen(function* () {
      if (
        !(yield* claimLiveActivityStart(userId, pushDeviceId, { startToken, read, now: claimedAt }))
      ) {
        return;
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

        return yield* recordLiveActivityPushed(userId, pushDeviceId, {
          sentAt: claimedAt,
          sentState,
          startedAt: claimedAt,
        });
      }

      if (delivery === APNS_DELIVERY.FAILED) return;

      if (delivery === APNS_DELIVERY.TOKEN_GONE) {
        yield* forgetLiveActivityToken(userId, pushDeviceId, LIVE_ACTIVITY_TOKEN.START, startToken);
      }

      yield* releaseLiveActivityStart(userId, pushDeviceId, claimedAt);
    }),
  );
}

function endOn(
  userId: string,
  phone: LiveActivityPhone,
  read: LiveActivityRead,
  state: LiveActivityContentState,
  now: number,
): Effect.Effect<void, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const never = phone.notify === PUSH_NOTIFY.NEVER;

    const running = yield* listRunningAgentTurns(userId);

    if (!never && shownOf(running, yield* Clock.currentTimeMillis).length > 0) return;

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

      if (delivery === APNS_DELIVERY.FAILED) return;
    }

    const ended = yield* recordLiveActivityEnded(userId, phone.pushDeviceId, read);

    if (!ended || never) return;
    const restartAt = yield* Clock.currentTimeMillis;
    const restart = yield* contentStateOf(userId, restartAt);

    if (restart.running === 0) return;
    const cleared = { startedAt: null, activityToken: null };
    yield* startOn(userId, { ...phone, ...cleared, sentState: null }, cleared, restart, restartAt);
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
  state: LiveActivityContentState,
  cause: LiveActivityCause,
  now: number,
): Effect.Effect<void, StoreFailure, DatabaseServices | ApnsSender> {
  return Effect.gen(function* () {
    const { pushDeviceId } = phone;
    const read = { startedAt: phone.startedAt, activityToken: phone.activityToken };
    const wanted = state.running > 0 && phone.notify !== PUSH_NOTIFY.NEVER;

    if (!standsOn(phone, now)) {
      const left = yield* dismissAgedOn(userId, phone, read, state, now);

      if (left === null) return;

      if (wanted) return yield* startOn(userId, phone, left, state, now);

      if (left.startedAt !== null) yield* recordLiveActivityEnded(userId, pushDeviceId, left);

      return;
    }

    if (!wanted) return yield* endOn(userId, phone, read, state, now);
    const sentState = JSON.stringify(state);

    if (phone.startedAt === null || phone.activityToken === null || sentState === phone.sentState) {
      return;
    }

    const asked = cause === LIVE_ACTIVITY_CAUSE.ASKED;

    const throttled =
      phone.sentAt !== null &&
      now - phone.sentAt.getTime() < Duration.toMillis(LIVE_ACTIVITY_PUSH.THROTTLE);

    if (!asked && throttled) return;

    const delivery = yield* sendTo(
      phone,
      phone.activityToken,
      updatePayload(state, now),
      asked ? APNS_PRIORITY.IMMEDIATE : APNS_PRIORITY.CONSERVE_POWER,
      LIVE_ACTIVITY_PUSH.STALE_AFTER,
      now,
    );

    if (delivery === APNS_DELIVERY.TOKEN_GONE) {
      return yield* forgetLiveActivityToken(
        userId,
        pushDeviceId,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        phone.activityToken,
      );
    }

    if (delivery !== APNS_DELIVERY.DELIVERED) return;
    yield* recordLiveActivityPushed(userId, pushDeviceId, {
      sentAt: new Date(now),
      sentState,
      startedAt: phone.startedAt,
      activityToken: phone.activityToken,
    });
  });
}

export function refreshLiveActivity(
  userId: string,
  cause: LiveActivityCause,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = yield* Effect.serviceOption(ApnsSender);

    if (Option.isNone(sender)) return;

    const phones = (yield* listLiveActivityPhones(userId)).filter(
      (phone) => phone.notify !== PUSH_NOTIFY.NEVER || phone.startedAt !== null,
    );

    if (phones.length === 0) return;
    const now = yield* Clock.currentTimeMillis;
    const state = yield* contentStateOf(userId, now);
    yield* Effect.forEach(phones, (phone) => refreshPhone(userId, phone, state, cause, now), {
      discard: true,
    }).pipe(Effect.provideService(ApnsSender, sender.value));
  });
}

export function refreshLiveActivities(): Effect.Effect<number, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const members = yield* listLiveActivityMembers(LIVE_ACTIVITY_PUSH.SWEEP_BATCH);

    const until =
      (yield* Clock.currentTimeMillis) + Duration.toMillis(LIVE_ACTIVITY_PUSH.SWEEP_BUDGET);

    const refreshed = (userId: string) =>
      Effect.gen(function* () {
        if ((yield* Clock.currentTimeMillis) >= until) return;
        yield* refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE);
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
