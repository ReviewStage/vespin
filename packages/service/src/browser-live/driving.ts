import { browserTabDriver, type ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { BROWSER_LIVE_CLOSE_REASON, BROWSER_LIVE_SERVER } from "@repo/features/browser-live-wire";
import { DateTime, Duration, Effect, Option, Queue, Ref, Result } from "effect";
import { BROWSER_TAKEOVER_HOLD_MS } from "../agents/agent-browser-tabs.js";
import { SERVER_AGENT_TOOL } from "../events/server-events.js";
import { Sync } from "../sync/watch.js";
import { BROWSER_LIVE_BOUNDS } from "./bounds.js";
import {
  type LiveEnd,
  type LiveView,
  PUBLISHED_DRIVER,
  type PublishedDriver,
  type StandingDriver,
  send,
} from "./view.js";

function isYours(view: LiveView, driver: PublishedDriver): boolean {
  return driver.kind === PUBLISHED_DRIVER.MEMBER && driver.userId === view.ask.userId;
}

function standingDriver(row: ReachedBrowserTab, now: Date): StandingDriver {
  const found = browserTabDriver(row.tab, now);

  return found === null
    ? { kind: PUBLISHED_DRIVER.NOBODY }
    : {
        kind: PUBLISHED_DRIVER.MEMBER,
        userId: found.userId,
        heldUntil: found.heldUntil.getTime(),
      };
}

function sameDriver(last: PublishedDriver, next: StandingDriver): boolean {
  if (last.kind !== PUBLISHED_DRIVER.MEMBER || next.kind !== PUBLISHED_DRIVER.MEMBER) {
    return last.kind === next.kind;
  }

  return last.userId === next.userId && last.heldUntil === next.heldUntil;
}

function stopDriving(view: LiveView): Effect.Effect<void> {
  return Effect.gen(function* () {
    const wrote = yield* Ref.getAndSet(view.hold.writtenAt, undefined);

    if (wrote !== undefined) yield* Queue.offer(view.queues.inputs, { letGo: true, move: false });
  });
}

function publishDriver(view: LiveView, row: ReachedBrowserTab): Effect.Effect<void> {
  return Effect.gen(function* () {
    const driver = standingDriver(row, yield* DateTime.nowAsDate);
    const yours = isYours(view, driver);

    if (!yours) yield* stopDriving(view);

    if (sameDriver(yield* Ref.get(view.hold.published), driver)) return;
    yield* Ref.set(view.hold.published, driver);
    yield* send(view, {
      type: BROWSER_LIVE_SERVER.DRIVER,
      driver:
        driver.kind === PUBLISHED_DRIVER.MEMBER
          ? { userId: driver.userId, heldUntil: driver.heldUntil }
          : null,
      yours,
    });
  });
}

function readStanding(view: LiveView): Effect.Effect<Option.Option<boolean>> {
  return Effect.gen(function* () {
    const { ask, deps } = view;
    const found = yield* Effect.result(deps.readTab(ask.userId, ask.place, ask.tabId));

    if (Result.isFailure(found)) return Option.none();

    if (Option.isNone(found.success)) return Option.some(false);
    yield* publishDriver(view, found.success.value);

    return Option.some(true);
  });
}

function checkTab(view: LiveView): Effect.Effect<boolean> {
  return Effect.map(
    readStanding(view),
    Option.getOrElse(() => true),
  );
}

function tabTopics(view: LiveView): readonly SyncTopic[] {
  const { taskId } = view.reached.tab;

  return [
    [TOPIC.TASK, taskId],
    [TOPIC.ACCOUNT, view.ask.userId],
  ];
}

export function watchTab(view: LiveView): Effect.Effect<LiveEnd> {
  return Effect.scoped(
    Effect.gen(function* () {
      const sync = yield* Sync;
      const watch = yield* sync.watch(tabTopics(view), BROWSER_LIVE_BOUNDS.TAB_CHECK_EVERY);

      while (true) {
        const standing = yield* readStanding(view);

        if (Option.isSome(standing) && !standing.value) return BROWSER_LIVE_CLOSE_REASON.GONE;
        yield* Option.isSome(standing)
          ? watch.next
          : Effect.sleep(BROWSER_LIVE_BOUNDS.TAB_CHECK_EVERY);
      }
    }),
  );
}

export function takeOver(view: LiveView, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    const heldUntil = new Date(at.getTime() + BROWSER_TAKEOVER_HOLD_MS);

    const taken = yield* Effect.result(
      view.deps.takeOver(view.reached.tab.id, view.ask.userId, heldUntil, at),
    );

    const standing =
      (yield* Ref.get(view.hold.writtenAt)) !== undefined || (yield* adoptable(view, at));

    const took = Result.isSuccess(taken) && taken.success;
    yield* took ? Ref.set(view.hold.writtenAt, at.getTime()) : stopDriving(view);

    if (took && !standing) {
      yield* view.deps.counted(
        view.ask.userId,
        view.reached.agent.id,
        SERVER_AGENT_TOOL.BROWSER_TAKEOVER,
      );
    }

    if (took) yield* Queue.offer(view.queues.inputs, { activate: true, move: false });

    yield* checkTab(view);
  });
}

const lapsesAt = (writtenAt: number) => writtenAt + BROWSER_TAKEOVER_HOLD_MS;

export function standsAt(view: LiveView, at: number): Effect.Effect<boolean> {
  return Effect.map(
    Ref.get(view.hold.writtenAt),
    (writtenAt) => writtenAt !== undefined && at < lapsesAt(writtenAt),
  );
}

export function handBack(view: LiveView, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    const wrote = (yield* Ref.get(view.hold.writtenAt)) !== undefined;
    const pending = yield* Ref.get(view.hold.releasePending);

    if (!wrote && !pending && !(yield* adoptable(view, at))) return;
    yield* stopDriving(view);
    const released = yield* Effect.result(view.deps.handBack(view.reached.tab.id, view.ask.userId));
    yield* Ref.set(view.hold.releasePending, Result.isFailure(released));

    if (Result.isSuccess(released) && released.success) {
      yield* view.deps.counted(
        view.ask.userId,
        view.reached.agent.id,
        SERVER_AGENT_TOOL.BROWSER_HANDBACK,
      );
    }

    yield* checkTab(view);
  });
}

export function releaseOnClose(view: LiveView): Effect.Effect<void> {
  return Effect.gen(function* () {
    const { ask, deps, reached } = view;
    const writtenAt = yield* Ref.get(view.hold.writtenAt);

    if (writtenAt === undefined && !(yield* Ref.get(view.hold.releasePending))) return;

    if (writtenAt !== undefined) {
      const found = yield* Effect.result(deps.readTab(ask.userId, ask.place, ask.tabId));

      const heldUntil = Result.isSuccess(found)
        ? Option.getOrUndefined(found.success)?.tab.heldUntil
        : undefined;

      if (heldUntil != null && heldUntil.getTime() > lapsesAt(writtenAt)) return;
    }

    yield* Effect.ignore(deps.handBack(reached.tab.id, ask.userId));
  });
}

function adoptable(view: LiveView, at: Date): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    if (yield* Ref.get(view.hold.releasePending)) return false;
    const driver = yield* Ref.get(view.hold.published);

    return (
      driver.kind === PUBLISHED_DRIVER.MEMBER &&
      isYours(view, driver) &&
      at.getTime() < driver.heldUntil
    );
  });
}

export function holding(view: LiveView, at: Date): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const renewedAt = yield* Ref.get(view.hold.writtenAt);

    if (renewedAt === undefined && !(yield* adoptable(view, at))) return false;
    const fresh = Duration.toMillis(BROWSER_LIVE_BOUNDS.RENEW_EVERY);

    if (renewedAt !== undefined && at.getTime() - renewedAt < fresh) return true;
    const heldUntil = new Date(at.getTime() + BROWSER_TAKEOVER_HOLD_MS);

    const renewed = yield* Effect.result(
      view.deps.renew(view.reached.tab.id, view.ask.userId, heldUntil, at),
    );

    if (Result.isFailure(renewed))
      return renewedAt !== undefined && at.getTime() < lapsesAt(renewedAt);

    if (renewed.success) {
      yield* Ref.set(view.hold.writtenAt, at.getTime());

      return true;
    }

    yield* stopDriving(view);
    yield* checkTab(view);

    return false;
  });
}
