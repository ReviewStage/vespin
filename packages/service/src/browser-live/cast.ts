import { isBrowserAddress } from "@repo/features/browser-acts";
import { BROWSER_LIVE_CLOSE_REASON, BROWSER_LIVE_SERVER } from "@repo/features/browser-live-wire";
import { Clock, Deferred, Duration, Effect, Ref, Result, type Scope } from "effect";
import type {
  CdpCommand,
  CdpEvent,
  CdpFailure,
  CdpSession,
} from "../agents/browser/browser-cdp.js";
import { DESKTOP_LIVE } from "../agents/desktop/desktop-live-bridge.js";
import type { UnparsedWireValue } from "../core.js";
import { BROWSER_LIVE_BOUNDS } from "./bounds.js";
import {
  CDP_METHOD,
  readDesktopWindows,
  readFrame,
  readFrameId,
  readSessionId,
  readTargetId,
  readTargetInfo,
} from "./cdp-messages.js";
import { type LiveTarget, type LiveView, type PageState, send, shown } from "./view.js";

function publishPage(view: LiveView, next: PageState): Effect.Effect<void> {
  return Effect.gen(function* () {
    const last = yield* Ref.get(view.cast.pageState);

    if (last.address === next.address && last.title === next.title && last.loading === next.loading)
      return;
    yield* Ref.set(view.cast.pageState, next);
    yield* send(view, { type: BROWSER_LIVE_SERVER.PAGE, ...next });
  });
}

function relayFrame(
  view: LiveView,
  target: LiveTarget,
  params: UnparsedWireValue,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const frame = readFrame(params);

    if (Result.isFailure(frame)) return;
    const { data, sessionId: ackId, metadata } = frame.success;

    const size = {
      width: Math.max(0, metadata.deviceWidth),
      height: Math.max(0, metadata.deviceHeight),
    };

    yield* Ref.set(view.screen.page, size);

    if ((yield* view.viewer.buffered) <= BROWSER_LIVE_BOUNDS.MAX_BUFFERED_BYTES) {
      yield* send(view, {
        type: BROWSER_LIVE_SERVER.FRAME,
        data,
        pageWidth: size.width,
        pageHeight: size.height,
      });
    }

    const last = yield* Ref.get(view.cast.lastFrame);

    if (last !== undefined) {
      const wait =
        last +
        Duration.toMillis(BROWSER_LIVE_BOUNDS.FRAME_EVERY) -
        (yield* Clock.currentTimeMillis);

      if (wait > 0) yield* Effect.sleep(Duration.millis(wait));
    }

    yield* Ref.set(view.cast.lastFrame, yield* Clock.currentTimeMillis);

    const ack = {
      method: "Page.screencastFrameAck",
      params: { sessionId: ackId },
      sessionId: target.sessionId,
    };

    yield* Effect.ignore(target.cdp.send(ack));
  });
}

export function onEvent(view: LiveView, event: CdpEvent): Effect.Effect<void> {
  return Effect.gen(function* () {
    const targetId = yield* Ref.get(view.cast.targetId);
    const target = yield* Ref.get(view.cast.target);
    const gone = Deferred.succeed(view.cast.ended, BROWSER_LIVE_CLOSE_REASON.GONE);

    switch (event.method) {
      case CDP_METHOD.SCREENCAST_FRAME:
        if (target !== undefined && event.sessionId === target.sessionId) {
          yield* relayFrame(view, target, event.params);
        }

        return;
      case CDP_METHOD.TARGET_INFO_CHANGED: {
        const info = readTargetInfo(event.params);

        if (Result.isFailure(info) || info.success.targetInfo.targetId !== targetId) return;
        const { url, title } = info.success.targetInfo;
        const last = yield* Ref.get(view.cast.pageState);

        if ((url !== last.address || title !== last.title) && isBrowserAddress(url)) {
          yield* view.deps.notePage(view.reached.tab.id, targetId, { address: url, title });
        }

        return yield* publishPage(view, { ...last, address: shown(url), title: shown(title) });
      }

      case CDP_METHOD.STARTED_LOADING:
      case CDP_METHOD.STOPPED_LOADING: {
        const frame = readFrameId(event.params);

        if (Result.isFailure(frame) || frame.success.frameId !== targetId) return;
        const last = yield* Ref.get(view.cast.pageState);

        return yield* publishPage(view, {
          ...last,
          loading: event.method === CDP_METHOD.STARTED_LOADING,
        });
      }

      case DESKTOP_LIVE.WINDOWS_CHANGED: {
        const windows = readDesktopWindows(event.params);

        if (Result.isFailure(windows) || event.sessionId !== target?.sessionId) return;

        return yield* send(view, {
          type: BROWSER_LIVE_SERVER.DESKTOP,
          empty: windows.success.empty,
        });
      }

      case CDP_METHOD.TARGET_DESTROYED: {
        const destroyed = readTargetId(event.params);

        if (Result.isSuccess(destroyed) && destroyed.success.targetId === targetId) yield* gone;

        return;
      }

      case CDP_METHOD.DETACHED: {
        const detached = readSessionId(event.params);

        if (Result.isSuccess(detached) && detached.success.sessionId === target?.sessionId)
          yield* gone;

        return;
      }

      default:
        return;
    }
  });
}

function endCast(target: LiveTarget): Effect.Effect<void> {
  const settle = (command: CdpCommand) =>
    Effect.ignore(Effect.timeout(target.cdp.send(command), BROWSER_LIVE_BOUNDS.CAST_END_TIMEOUT));

  return Effect.andThen(
    settle({ method: "Page.stopScreencast", sessionId: target.sessionId }),
    settle({ method: "Target.detachFromTarget", params: { sessionId: target.sessionId } }),
  );
}

export function castTab(
  view: LiveView,
  cdp: CdpSession,
): Effect.Effect<LiveTarget | undefined, CdpFailure, Scope.Scope> {
  return Effect.gen(function* () {
    const targetId = yield* Ref.get(view.cast.targetId);
    const pages = yield* cdp.pages;
    const page = pages.find((candidate) => candidate.targetId === targetId);

    if (page === undefined) return undefined;
    yield* publishPage(view, {
      address: shown(page.url),
      title: shown(page.title),
      loading: false,
    });
    yield* cdp.send({ method: "Target.setDiscoverTargets", params: { discover: true } });
    const attach = { method: "Target.attachToTarget", params: { targetId, flatten: true } };
    const answer = readSessionId(yield* cdp.send(attach));

    if (Result.isFailure(answer)) return undefined;
    const target = { cdp, sessionId: answer.success.sessionId };
    yield* Effect.addFinalizer(() => endCast(target));
    yield* Ref.set(view.cast.target, target);
    yield* cdp.send({ method: "Page.enable", sessionId: target.sessionId });
    yield* cdp.send({ method: "Target.activateTarget", params: { targetId } });
    const screencast = { ...BROWSER_LIVE_BOUNDS.SCREENCAST, everyNthFrame: 1 };
    yield* cdp.send({
      method: "Page.startScreencast",
      params: screencast,
      sessionId: target.sessionId,
    });

    return target;
  });
}
