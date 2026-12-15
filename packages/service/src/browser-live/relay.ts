import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { browserTabDriver } from "@repo/database/models/agent-browser-tabs";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import type { BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import { BROWSER_SHOWN_MAX_CHARS, isBrowserAddress } from "@repo/features/browser-acts";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_CLOSE_CODE,
  BROWSER_LIVE_CLOSE_REASON,
  BROWSER_LIVE_HISTORY,
  BROWSER_LIVE_KEY_ACTION,
  BROWSER_LIVE_MODIFIER,
  BROWSER_LIVE_MOUSE_ACTION,
  BROWSER_LIVE_REFUSAL,
  BROWSER_LIVE_SERVER,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
  type BrowserLiveBox,
  type BrowserLiveClientMessage,
  type BrowserLiveCloseReason,
  type BrowserLiveServerMessage,
  browserLiveClientMessageSchema,
} from "@repo/features/browser-live-wire";
import { readEither } from "@repo/wire/effect";
import {
  type Cause,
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
  Schema,
  type Scope,
  Stream,
} from "effect";
import { BROWSER_TAKEOVER_HOLD_MS } from "../agents/agent-browser-tabs.js";
import { BROWSER_UNREACHABLE, type BrowserUnreachable } from "../agents/browser/agent-browser.js";
import type {
  CdpCommand,
  CdpEvent,
  CdpFailure,
  CdpSession,
} from "../agents/browser/browser-cdp.js";
import { DESKTOP_LIVE } from "../agents/desktop/desktop-live-bridge.js";
import { EXCESS_KEYS, type UnparsedWireValue } from "../core.js";
import type { ServerAgentTool } from "../events/server-events.js";
import { SERVER_AGENT_TOOL } from "../events/server-events.js";
import { jsonOf } from "../http/http-effect.js";
import { Sync } from "../sync/watch.js";
import type { RelaySocket } from "../terminal/relay.js";
import { BROWSER_LIVE_BOUNDS } from "./bounds.js";
import { inspectAt, type PickTarget, pickAt } from "./pick.js";

export interface BrowserLiveViewer extends RelaySocket {
  readonly buffered: Effect.Effect<number>;
}

export interface BrowserLiveAsk {
  readonly userId: string;
  readonly place: BrowserTabsPlace;
  readonly tabId: string;
}

export interface BrowserLiveDependencies {
  readonly readTab: (
    userId: string,
    place: BrowserTabsPlace,
    tabId: string,
  ) => Effect.Effect<Option.Option<ReachedBrowserTab>, unknown>;
  readonly sessionOf: (conversationId: string) => Effect.Effect<Option.Option<string>, unknown>;
  readonly browser: {
    readonly connect: (
      sessionId: string,
      conversationId: string,
    ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
  };
  readonly takeOver: (
    tabId: string,
    userId: string,
    heldUntil: Date,
    now: Date,
  ) => Effect.Effect<boolean, unknown>;
  readonly renew: (
    tabId: string,
    userId: string,
    heldUntil: Date,
    now: Date,
  ) => Effect.Effect<boolean, unknown>;
  readonly handBack: (tabId: string, userId: string) => Effect.Effect<boolean, unknown>;
  readonly letGo: (cdp: CdpSession, sessionId: string) => Effect.Effect<void>;
  readonly counted: (userId: string, agentId: string, tool: ServerAgentTool) => Effect.Effect<void>;
  readonly holdSandbox: (sessionId: string, holder: string) => Effect.Effect<void>;
  readonly releaseSandbox: (sessionId: string, holder: string) => Effect.Effect<void>;
  readonly notePage: (
    tabId: string,
    targetId: string,
    page: { readonly address: string; readonly title: string },
  ) => Effect.Effect<void>;
}

const VIEWER_LEFT = "viewer-left";

type LiveEnd = BrowserLiveCloseReason | typeof VIEWER_LEFT;

interface LiveTarget {
  readonly cdp: CdpSession;
  readonly sessionId: string;
}

type QueuedInput =
  | { readonly command: CdpCommand; readonly move: boolean }
  | { readonly step: -1 | 1; readonly move: false }
  | { readonly activate: true; readonly move: false }
  | { readonly letGo: true; readonly move: false };

const MOUSE_EVENT = {
  [BROWSER_LIVE_MOUSE_ACTION.MOVE]: "mouseMoved",
  [BROWSER_LIVE_MOUSE_ACTION.DOWN]: "mousePressed",
  [BROWSER_LIVE_MOUSE_ACTION.UP]: "mouseReleased",
} as const;

const CDP_METHOD = {
  SCREENCAST_FRAME: "Page.screencastFrame",
  TARGET_INFO_CHANGED: "Target.targetInfoChanged",
  TARGET_DESTROYED: "Target.targetDestroyed",
  DETACHED: "Target.detachedFromTarget",
  STARTED_LOADING: "Page.frameStartedLoading",
  STOPPED_LOADING: "Page.frameStoppedLoading",
  MOUSE: "Input.dispatchMouseEvent",
  KEY: "Input.dispatchKeyEvent",
  INSERT_TEXT: "Input.insertText",
  NAVIGATE: "Page.navigate",
  RELOAD: "Page.reload",
  HISTORY: "Page.getNavigationHistory",
  HISTORY_ENTRY: "Page.navigateToHistoryEntry",
  SET_DEVICE_METRICS: "Emulation.setDeviceMetricsOverride",
  CLEAR_DEVICE_METRICS: "Emulation.clearDeviceMetricsOverride",
} as const;

const read = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  readEither(schema, { excess: EXCESS_KEYS.DROP });

const readFrame = read(
  Schema.Struct({
    data: Schema.String,
    sessionId: Schema.Number,
    metadata: Schema.Struct({ deviceWidth: Schema.Number, deviceHeight: Schema.Number }),
  }),
);

const readTargetInfo = read(
  Schema.Struct({
    targetInfo: Schema.Struct({
      targetId: Schema.String,
      url: Schema.String,
      title: Schema.String,
    }),
  }),
);

const readTargetId = read(Schema.Struct({ targetId: Schema.String }));
const readFrameId = read(Schema.Struct({ frameId: Schema.String }));
const readSessionId = read(Schema.Struct({ sessionId: Schema.String }));
const readDesktopWindows = read(Schema.Struct({ empty: Schema.Boolean }));

const readHistory = read(
  Schema.Struct({
    currentIndex: Schema.Number,
    entries: Schema.Array(Schema.Struct({ id: Schema.Number })),
  }),
);

const readClientMessage = readEither(browserLiveClientMessageSchema);

const shown = (text: string) => text.slice(0, BROWSER_SHOWN_MAX_CHARS);

function sendMessage(viewer: RelaySocket, message: BrowserLiveServerMessage): Effect.Effect<void> {
  return viewer.send({ text: JSON.stringify(message) });
}

function foldMoves(batch: readonly QueuedInput[]): readonly QueuedInput[] {
  return batch.filter((input, at) => !(input.move && batch[at + 1]?.move === true));
}

function typedText(key: string, modifiers: number): string | undefined {
  if (key === "Enter") return "\r";

  if ((modifiers & (BROWSER_LIVE_MODIFIER.CONTROL | BROWSER_LIVE_MODIFIER.META)) !== 0)
    return undefined;

  return [...key].length === 1 ? key : undefined;
}

type InputMessage = Exclude<
  BrowserLiveClientMessage,
  {
    readonly type:
      | typeof BROWSER_LIVE_CLIENT.TAKE_OVER
      | typeof BROWSER_LIVE_CLIENT.HAND_BACK
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT_PRESET
      | typeof BROWSER_LIVE_CLIENT.NAVIGATE
      | typeof BROWSER_LIVE_CLIENT.HISTORY
      | typeof BROWSER_LIVE_CLIENT.WATCHING
      | typeof BROWSER_LIVE_CLIENT.INSPECT
      | typeof BROWSER_LIVE_CLIENT.PICK;
  }
>;

type SteerMessage = Extract<
  BrowserLiveClientMessage,
  {
    readonly type:
      | typeof BROWSER_LIVE_CLIENT.NAVIGATE
      | typeof BROWSER_LIVE_CLIENT.HISTORY
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT_PRESET;
  }
>;

function steeringOf(message: SteerMessage): QueuedInput {
  if (message.type === BROWSER_LIVE_CLIENT.NAVIGATE) {
    return {
      command: { method: CDP_METHOD.NAVIGATE, params: { url: message.address } },
      move: false,
    };
  }

  if (message.type === BROWSER_LIVE_CLIENT.VIEWPORT_PRESET) {
    if (message.preset === BROWSER_VIEWPORT_PRESET.DESKTOP) {
      return { command: { method: CDP_METHOD.CLEAR_DEVICE_METRICS }, move: false };
    }

    const { width, height, mobile } = BROWSER_VIEWPORT_PRESET_SIZE[message.preset];

    return {
      command: {
        method: CDP_METHOD.SET_DEVICE_METRICS,
        params: { width, height, deviceScaleFactor: 1, mobile },
      },
      move: false,
    };
  }

  if (message.step === BROWSER_LIVE_HISTORY.RELOAD) {
    return { command: { method: CDP_METHOD.RELOAD }, move: false };
  }

  return { step: message.step === BROWSER_LIVE_HISTORY.BACK ? -1 : 1, move: false };
}

function onPage(point: PixelPoint, viewport: PixelSize, page: PixelSize): PixelPoint {
  return {
    x: (Math.min(point.x, viewport.width) * page.width) / viewport.width,
    y: (Math.min(point.y, viewport.height) * page.height) / viewport.height,
  };
}

function onPanel(box: BrowserLiveBox, viewport: PixelSize, page: PixelSize): BrowserLiveBox {
  const across = viewport.width / page.width;
  const down = viewport.height / page.height;

  return {
    x: box.x * across,
    y: box.y * down,
    width: box.width * across,
    height: box.height * down,
  };
}

function commandOf(
  message: InputMessage,
  viewport: { readonly width: number; readonly height: number } | undefined,
  page: { readonly width: number; readonly height: number } | undefined,
): QueuedInput | undefined {
  if (message.type === BROWSER_LIVE_CLIENT.TEXT) {
    return {
      command: { method: CDP_METHOD.INSERT_TEXT, params: { text: message.text } },
      move: false,
    };
  }

  if (message.type === BROWSER_LIVE_CLIENT.KEY) {
    const down = message.action === BROWSER_LIVE_KEY_ACTION.DOWN;
    const text = down ? typedText(message.key, message.modifiers) : undefined;
    const type = down ? (text === undefined ? "rawKeyDown" : "keyDown") : "keyUp";

    const params = {
      type,
      key: message.key,
      code: message.code,
      modifiers: message.modifiers,
      windowsVirtualKeyCode: message.keyCode,
      nativeVirtualKeyCode: message.keyCode,
      ...(text !== undefined && { text, unmodifiedText: text }),
    };

    return { command: { method: CDP_METHOD.KEY, params }, move: false };
  }

  if (viewport === undefined || page === undefined) return undefined;
  const { x, y } = onPage(message, viewport, page);

  if (message.type === BROWSER_LIVE_CLIENT.WHEEL) {
    const params = {
      type: "mouseWheel",
      x,
      y,
      deltaX: message.deltaX,
      deltaY: message.deltaY,
      modifiers: message.modifiers,
    };

    return { command: { method: CDP_METHOD.MOUSE, params }, move: false };
  }

  const params = {
    type: MOUSE_EVENT[message.action],
    x,
    y,
    button: message.button,
    buttons: message.buttons,
    clickCount: message.clickCount,
    modifiers: message.modifiers,
  };

  const move = message.action === BROWSER_LIVE_MOUSE_ACTION.MOVE && message.buttons === 0;

  return { command: { method: CDP_METHOD.MOUSE, params }, move };
}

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

interface LiveView {
  readonly viewer: BrowserLiveViewer;
  readonly ask: BrowserLiveAsk;
  readonly reached: ReachedBrowserTab;
  readonly deps: BrowserLiveDependencies;
  readonly driving: Ref.Ref<number | undefined>;
  readonly emulated: Ref.Ref<boolean>;
  readonly releasePending: Ref.Ref<boolean>;
  readonly lastDriver: Ref.Ref<
    { readonly userId: string; readonly heldUntil: number } | null | undefined
  >;
  readonly viewport: Ref.Ref<PixelSize | undefined>;
  readonly page: Ref.Ref<PixelSize | undefined>;
  readonly pageState: Ref.Ref<PageState>;
  readonly live: Ref.Ref<LiveTarget | undefined>;
  readonly targetId: Ref.Ref<string>;
  readonly lastActive: Ref.Ref<number>;
  readonly lastFrame: Ref.Ref<number | undefined>;
  readonly inputs: Queue.Queue<QueuedInput, Cause.Done>;
  readonly inspects: Queue.Queue<PixelPoint>;
  readonly picks: Queue.Queue<PixelPoint>;
  readonly browserEnded: Deferred.Deferred<LiveEnd>;
}

interface PixelSize {
  readonly width: number;
  readonly height: number;
}

interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

interface PageState {
  readonly address: string;
  readonly title: string;
  readonly loading: boolean;
}

function openView(
  viewer: BrowserLiveViewer,
  ask: BrowserLiveAsk,
  reached: ReachedBrowserTab,
  deps: BrowserLiveDependencies,
  startedAt: Date,
): Effect.Effect<LiveView> {
  return Effect.gen(function* () {
    const { tab } = reached;

    return {
      viewer,
      ask,
      reached,
      deps,
      driving: yield* Ref.make<number | undefined>(undefined),
      emulated: yield* Ref.make(false),
      releasePending: yield* Ref.make(false),
      lastDriver: yield* Ref.make<
        { readonly userId: string; readonly heldUntil: number } | null | undefined
      >(undefined),
      viewport: yield* Ref.make<PixelSize | undefined>(undefined),
      page: yield* Ref.make<PixelSize | undefined>(undefined),
      pageState: yield* Ref.make<PageState>({
        address: shown(tab.address),
        title: shown(tab.title),
        loading: false,
      }),
      live: yield* Ref.make<LiveTarget | undefined>(undefined),
      targetId: yield* Ref.make(tab.targetId),
      lastActive: yield* Ref.make(startedAt.getTime()),
      lastFrame: yield* Ref.make<number | undefined>(undefined),
      inputs: yield* Queue.make<QueuedInput, Cause.Done>(),
      inspects: yield* Queue.sliding<PixelPoint>(1),
      picks: yield* Queue.unbounded<PixelPoint>(),
      browserEnded: yield* Deferred.make<LiveEnd>(),
    };
  });
}

const send = (view: LiveView, message: BrowserLiveServerMessage) =>
  sendMessage(view.viewer, message);

function isYours(view: LiveView, driver: { readonly userId: string } | null | undefined): boolean {
  return driver?.userId === view.ask.userId;
}

function stopDriving(view: LiveView): Effect.Effect<void> {
  return Effect.gen(function* () {
    const wrote = yield* Ref.getAndSet(view.driving, undefined);

    if (wrote !== undefined) yield* Queue.offer(view.inputs, { letGo: true, move: false });
  });
}

function publishDriver(view: LiveView, row: ReachedBrowserTab): Effect.Effect<void> {
  return Effect.gen(function* () {
    const found = browserTabDriver(row.tab, yield* DateTime.nowAsDate);

    const driver =
      found === null ? null : { userId: found.userId, heldUntil: found.heldUntil.getTime() };

    if (driver?.userId !== view.ask.userId) yield* stopDriving(view);
    const last = yield* Ref.get(view.lastDriver);

    const same =
      last !== undefined &&
      last?.userId === driver?.userId &&
      last?.heldUntil === driver?.heldUntil;

    if (same) return;
    yield* Ref.set(view.lastDriver, driver);
    yield* send(view, {
      type: BROWSER_LIVE_SERVER.DRIVER,
      driver,
      yours: isYours(view, driver),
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

function watchTab(view: LiveView): Effect.Effect<LiveEnd> {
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

function takeOver(view: LiveView, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    const heldUntil = new Date(at.getTime() + BROWSER_TAKEOVER_HOLD_MS);

    const taken = yield* Effect.result(
      view.deps.takeOver(view.reached.tab.id, view.ask.userId, heldUntil, at),
    );

    const standing = (yield* Ref.get(view.driving)) !== undefined || (yield* adoptable(view, at));
    const took = Result.isSuccess(taken) && taken.success;
    yield* took ? Ref.set(view.driving, at.getTime()) : stopDriving(view);

    if (took && !standing) {
      yield* view.deps.counted(
        view.ask.userId,
        view.reached.agent.id,
        SERVER_AGENT_TOOL.BROWSER_TAKEOVER,
      );
    }

    if (took) yield* Queue.offer(view.inputs, { activate: true, move: false });

    yield* checkTab(view);
  });
}

const lapsesAt = (writtenAt: number) => writtenAt + BROWSER_TAKEOVER_HOLD_MS;

function standsAt(view: LiveView, at: number): Effect.Effect<boolean> {
  return Effect.map(
    Ref.get(view.driving),
    (writtenAt) => writtenAt !== undefined && at < lapsesAt(writtenAt),
  );
}

function handBack(view: LiveView, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    const wrote = (yield* Ref.get(view.driving)) !== undefined;
    const pending = yield* Ref.get(view.releasePending);

    if (!wrote && !pending && !(yield* adoptable(view, at))) return;
    yield* stopDriving(view);
    const released = yield* Effect.result(view.deps.handBack(view.reached.tab.id, view.ask.userId));
    yield* Ref.set(view.releasePending, Result.isFailure(released));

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

function releaseOnClose(view: LiveView): Effect.Effect<void> {
  return Effect.gen(function* () {
    const { ask, deps, reached } = view;
    const writtenAt = yield* Ref.get(view.driving);

    if (writtenAt === undefined && !(yield* Ref.get(view.releasePending))) return;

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
    if (yield* Ref.get(view.releasePending)) return false;
    const driver = yield* Ref.get(view.lastDriver);

    return driver != null && isYours(view, driver) && at.getTime() < driver.heldUntil;
  });
}

function holding(view: LiveView, at: Date): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const renewedAt = yield* Ref.get(view.driving);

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
      yield* Ref.set(view.driving, at.getTime());

      return true;
    }

    yield* stopDriving(view);
    yield* checkTab(view);

    return false;
  });
}

function drive(view: LiveView, message: InputMessage, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    if (!(yield* holding(view, at))) {
      return yield* send(view, {
        type: BROWSER_LIVE_SERVER.REFUSED,
        reason: BROWSER_LIVE_REFUSAL.NOT_DRIVING,
      });
    }

    const input = commandOf(message, yield* Ref.get(view.viewport), yield* Ref.get(view.page));

    if (input !== undefined) yield* Queue.offer(view.inputs, input);
  });
}

function steer(view: LiveView, message: SteerMessage, at: Date): Effect.Effect<void> {
  return Effect.gen(function* () {
    if (!(yield* holding(view, at))) {
      yield* takeOver(view, at);

      if (!(yield* standsAt(view, at.getTime()))) {
        return yield* send(view, {
          type: BROWSER_LIVE_SERVER.REFUSED,
          reason: BROWSER_LIVE_REFUSAL.HELD,
        });
      }
    }

    yield* Queue.offer(view.inputs, steeringOf(message));
  });
}

function resizes(view: LiveView, size: PixelSize): Effect.Effect<boolean> {
  return Effect.map(
    Ref.get(view.viewport),
    (last) => last?.width !== size.width || last.height !== size.height,
  );
}

function askPick(
  view: LiveView,
  message: Extract<
    BrowserLiveClientMessage,
    { readonly type: typeof BROWSER_LIVE_CLIENT.INSPECT | typeof BROWSER_LIVE_CLIENT.PICK }
  >,
): Effect.Effect<void> {
  const point = { x: message.x, y: message.y };

  if (message.type === BROWSER_LIVE_CLIENT.INSPECT) {
    return Effect.asVoid(Queue.offer(view.inspects, point));
  }

  return Effect.asVoid(Queue.offer(view.picks, point));
}

function onMessage(view: LiveView, message: BrowserLiveClientMessage): Effect.Effect<void> {
  return Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;

    const watching =
      message.type !== BROWSER_LIVE_CLIENT.VIEWPORT || (yield* resizes(view, message));

    if (watching) yield* Ref.set(view.lastActive, at.getTime());

    switch (message.type) {
      case BROWSER_LIVE_CLIENT.TAKE_OVER:
        return yield* takeOver(view, at);
      case BROWSER_LIVE_CLIENT.HAND_BACK:
        return yield* handBack(view, at);
      case BROWSER_LIVE_CLIENT.VIEWPORT:
        return yield* Ref.set(view.viewport, { width: message.width, height: message.height });
      case BROWSER_LIVE_CLIENT.NAVIGATE:
      case BROWSER_LIVE_CLIENT.HISTORY:
      case BROWSER_LIVE_CLIENT.VIEWPORT_PRESET:
        return yield* steer(view, message, at);
      case BROWSER_LIVE_CLIENT.WATCHING:
        return;
      case BROWSER_LIVE_CLIENT.INSPECT:
      case BROWSER_LIVE_CLIENT.PICK:
        return yield* askPick(view, message);
      default:
        return yield* drive(view, message, at);
    }
  });
}

function readViewer(view: LiveView): Effect.Effect<LiveEnd> {
  return Effect.as(
    Stream.runForEach(view.viewer.frames, (frame) => {
      if (!("text" in frame)) return Effect.void;
      const message = readClientMessage(jsonOf(frame.text));

      return Result.isFailure(message) ? Effect.void : onMessage(view, message.success);
    }),
    VIEWER_LEFT,
  );
}

function dispatchInput(view: LiveView, target: LiveTarget): Effect.Effect<void, Cause.Done> {
  return Effect.forever(
    Effect.gen(function* () {
      const batch = yield* Queue.takeAll(view.inputs);

      for (const input of foldMoves(batch)) {
        if ("letGo" in input) {
          if (yield* Ref.getAndSet(view.emulated, false)) {
            yield* Effect.ignore(
              target.cdp.send({
                method: CDP_METHOD.CLEAR_DEVICE_METRICS,
                sessionId: target.sessionId,
              }),
            );
          }

          yield* view.deps.letGo(target.cdp, target.sessionId);
          continue;
        }

        if (!(yield* standsAt(view, yield* Clock.currentTimeMillis))) continue;

        if ("activate" in input) {
          const targetId = yield* Ref.get(view.targetId);
          yield* Effect.ignore(
            target.cdp.send({ method: "Target.activateTarget", params: { targetId } }),
          );
          continue;
        }

        if ("step" in input) yield* stepHistory(target, input.step);
        else {
          if (input.command.method === CDP_METHOD.SET_DEVICE_METRICS) {
            yield* Ref.set(view.emulated, true);
          } else if (input.command.method === CDP_METHOD.CLEAR_DEVICE_METRICS) {
            yield* Ref.set(view.emulated, false);
          }

          yield* Effect.ignore(target.cdp.send({ ...input.command, sessionId: target.sessionId }));
        }
      }
    }),
  );
}

function answerPicks(view: LiveView, target: PickTarget): Effect.Effect<void> {
  const sizes = Effect.gen(function* () {
    const viewport = yield* Ref.get(view.viewport);
    const page = yield* Ref.get(view.page);

    return viewport === undefined || page === undefined || page.width < 1 || page.height < 1
      ? undefined
      : { viewport, page };
  });

  const inspect = Effect.gen(function* () {
    const point = yield* Queue.take(view.inspects);
    const known = yield* sizes;

    const found =
      known === undefined
        ? undefined
        : yield* inspectAt(target, onPage(point, known.viewport, known.page));

    yield* send(view, {
      type: BROWSER_LIVE_SERVER.INSPECTED,
      box:
        found === undefined || known === undefined
          ? null
          : onPanel(found.box, known.viewport, known.page),
      label: found?.label ?? "",
    });
  });

  const pick = Effect.gen(function* () {
    const point = yield* Queue.take(view.picks);
    const known = yield* sizes;

    const found =
      known === undefined
        ? undefined
        : yield* pickAt(target, onPage(point, known.viewport, known.page));

    yield* send(view, {
      type: BROWSER_LIVE_SERVER.PICKED,
      element:
        found === undefined || known === undefined
          ? null
          : {
              ...found,
              pageBox: found.box,
              box: onPanel(found.box, known.viewport, known.page),
              tab: target.frameId,
            },
    });
  });

  return Effect.asVoid(
    Effect.all([Effect.forever(inspect), Effect.forever(pick)], { concurrency: "unbounded" }),
  );
}

function stepHistory(target: LiveTarget, by: -1 | 1): Effect.Effect<void> {
  const { cdp, sessionId } = target;

  return Effect.gen(function* () {
    const answer = yield* cdp.send({ method: CDP_METHOD.HISTORY, sessionId });
    const history = readHistory(answer);

    if (Result.isFailure(history)) return;
    const entry = history.success.entries[history.success.currentIndex + by];

    if (entry === undefined) return;
    yield* cdp.send({
      method: CDP_METHOD.HISTORY_ENTRY,
      params: { entryId: entry.id },
      sessionId,
    });
  }).pipe(Effect.ignore);
}

function publishPage(view: LiveView, next: PageState): Effect.Effect<void> {
  return Effect.gen(function* () {
    const last = yield* Ref.get(view.pageState);

    if (last.address === next.address && last.title === next.title && last.loading === next.loading)
      return;
    yield* Ref.set(view.pageState, next);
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

    yield* Ref.set(view.page, size);

    if ((yield* view.viewer.buffered) <= BROWSER_LIVE_BOUNDS.MAX_BUFFERED_BYTES) {
      yield* send(view, {
        type: BROWSER_LIVE_SERVER.FRAME,
        data,
        pageWidth: size.width,
        pageHeight: size.height,
      });
    }

    const last = yield* Ref.get(view.lastFrame);

    if (last !== undefined) {
      const wait =
        last +
        Duration.toMillis(BROWSER_LIVE_BOUNDS.FRAME_EVERY) -
        (yield* Clock.currentTimeMillis);

      if (wait > 0) yield* Effect.sleep(Duration.millis(wait));
    }

    yield* Ref.set(view.lastFrame, yield* Clock.currentTimeMillis);

    const ack = {
      method: "Page.screencastFrameAck",
      params: { sessionId: ackId },
      sessionId: target.sessionId,
    };

    yield* Effect.ignore(target.cdp.send(ack));
  });
}

function onEvent(view: LiveView, event: CdpEvent): Effect.Effect<void> {
  return Effect.gen(function* () {
    const targetId = yield* Ref.get(view.targetId);
    const target = yield* Ref.get(view.live);
    const gone = Deferred.succeed(view.browserEnded, BROWSER_LIVE_CLOSE_REASON.GONE);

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
        const last = yield* Ref.get(view.pageState);

        if ((url !== last.address || title !== last.title) && isBrowserAddress(url)) {
          yield* view.deps.notePage(view.reached.tab.id, targetId, { address: url, title });
        }

        return yield* publishPage(view, { ...last, address: shown(url), title: shown(title) });
      }

      case CDP_METHOD.STARTED_LOADING:
      case CDP_METHOD.STOPPED_LOADING: {
        const frame = readFrameId(event.params);

        if (Result.isFailure(frame) || frame.success.frameId !== targetId) return;
        const last = yield* Ref.get(view.pageState);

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

function castTab(
  view: LiveView,
  cdp: CdpSession,
): Effect.Effect<LiveTarget | undefined, CdpFailure, Scope.Scope> {
  return Effect.gen(function* () {
    const targetId = yield* Ref.get(view.targetId);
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
    yield* Ref.set(view.live, target);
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
    yield* Ref.set(view.targetId, current.success.value.tab.targetId);
    yield* Effect.forkScoped(
      Effect.andThen(
        Stream.runForEach(cdp.events, (event) => onEvent(view, event)),
        Deferred.succeed(view.browserEnded, BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE),
      ),
    );
    yield* Effect.yieldNow;
    const cast = yield* Effect.result(castTab(view, cdp));

    if (Result.isFailure(cast)) return BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE;

    if (cast.success === undefined) return BROWSER_LIVE_CLOSE_REASON.GONE;
    yield* Effect.forkScoped(Effect.ignore(dispatchInput(view, cast.success)));
    yield* Effect.forkScoped(
      answerPicks(view, { ...cast.success, frameId: yield* Ref.get(view.targetId) }),
    );

    return yield* Deferred.await(view.browserEnded);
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

    yield* Queue.end(view.inputs);

    if (end === VIEWER_LEFT) return;
    yield* send(view, { type: BROWSER_LIVE_SERVER.CLOSED, reason: end });
    yield* viewer.close(BROWSER_LIVE_CLOSE_CODE[end]);
  });
}
