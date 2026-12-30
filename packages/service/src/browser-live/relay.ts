import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import {
  BROWSER_LIVE_CLOSE_CODE,
  BROWSER_LIVE_CLOSE_REASON,
  BROWSER_LIVE_SERVER,
} from "@repo/features/browser-live-wire";
import {
  Clock,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Option,
  Queue,
  Ref,
  Result,
  Schedule,
  type Scope,
  Stream,
} from "effect";
import { BROWSER_UNREACHABLE } from "../agents/browser/agent-browser.js";
import { BROWSER_LIVE_BOUNDS } from "./bounds.js";
import { castTab, onEvent } from "./cast.js";
import type { BrowserLiveAsk, BrowserLiveDependencies, BrowserLiveViewer } from "./contract.js";
import { releaseOnClose, watchTab } from "./driving.js";
import { dispatchInput } from "./input-dispatch.js";
import { answerPicks } from "./pick-answers.js";
import { type LiveEnd, type LiveView, openView, send, VIEWER_LEFT } from "./view.js";
import { readViewer } from "./viewer-messages.js";

function idleWatch(view: LiveView): Effect.Effect<LiveEnd> {
  const activeLately = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const watched = now - (yield* Ref.get(view.lastActive));

    return watched < Duration.toMillis(BROWSER_LIVE_BOUNDS.IDLE);
  });

  return Effect.as(
    Effect.repeat(activeLately, {
      schedule: Schedule.spaced(BROWSER_LIVE_BOUNDS.IDLE_CHECK_EVERY),
      while: (active) => active,
    }),
    BROWSER_LIVE_CLOSE_REASON.IDLE,
  );
}

function watchBrowser(view: LiveView): Effect.Effect<LiveEnd, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { deps } = view;
    const session = yield* Effect.result(deps.sessionOf(view.reached.tab.conversationId));

    if (Result.isFailure(session)) return BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE;

    if (Option.isNone(session.success)) return BROWSER_LIVE_CLOSE_REASON.NOT_OPENED;
    const sessionId = session.success.value;
    const holder = crypto.randomUUID();
    yield* Effect.addFinalizer(() => deps.releaseSandbox(sessionId, holder));
    yield* Effect.forkScoped(
      Effect.repeat(deps.holdSandbox(sessionId, holder), {
        schedule: Schedule.spaced(BROWSER_LIVE_BOUNDS.HOLD_EVERY),
      }),
    );

    const connected = yield* Effect.result(
      deps.browser.connect(session.success.value, view.reached.tab.conversationId),
    );

    if (Result.isFailure(connected)) {
      return connected.failure.reason === BROWSER_UNREACHABLE.NOT_OPENED ||
        connected.failure.reason === BROWSER_UNREACHABLE.STARTING
        ? BROWSER_LIVE_CLOSE_REASON.NOT_OPENED
        : BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE;
    }

    const cdp = connected.success;

    const current = yield* Effect.result(
      deps.readTab(view.ask.userId, view.ask.place, view.ask.tabId),
    );

    if (Result.isFailure(current)) return BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE;

    if (Option.isNone(current.success)) return BROWSER_LIVE_CLOSE_REASON.GONE;
    yield* Ref.set(view.cast.targetId, current.success.value.tab.targetId);
    yield* Effect.forkScoped(
      Effect.andThen(
        Stream.runForEach(cdp.events, (event) => onEvent(view, event)),
        Deferred.succeed(view.cast.ended, BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE),
      ),
    );
    yield* Effect.yieldNow;
    const cast = yield* Effect.result(castTab(view, cdp));

    if (Result.isFailure(cast)) return BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE;

    if (cast.success === undefined) return BROWSER_LIVE_CLOSE_REASON.GONE;
    yield* Effect.forkScoped(Effect.ignore(dispatchInput(view, cast.success)));
    yield* Effect.forkScoped(
      answerPicks(view, { ...cast.success, frameId: yield* Ref.get(view.cast.targetId) }),
    );

    return yield* Deferred.await(view.cast.ended);
  });
}

export function relayBrowserTab(
  viewer: BrowserLiveViewer,
  ask: BrowserLiveAsk,
  reached: ReachedBrowserTab,
  deps: BrowserLiveDependencies,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const startedAt = yield* DateTime.nowAsDate;
    const view = yield* openView(viewer, ask, reached, deps, startedAt);
    yield* Effect.addFinalizer(() => releaseOnClose(view));

    const end = yield* Effect.raceAll([
      readViewer(view),
      watchBrowser(view),
      watchTab(view),
      idleWatch(view),
    ]);

    yield* Queue.end(view.queues.inputs);

    if (end === VIEWER_LEFT) return;
    yield* Effect.forkScoped(send(view, { type: BROWSER_LIVE_SERVER.CLOSED, reason: end }), {
      startImmediately: true,
    });
    yield* viewer.close(BROWSER_LIVE_CLOSE_CODE[end]);
  });
}
