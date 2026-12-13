import type { DatabaseServices } from "@repo/database/core/query";
import type { RecordingMarkInput } from "@repo/features/recording-wire";
import {
  SANDBOX_CAPABILITY,
  type SandboxRegistry,
  type SandboxRunning,
  type SandboxService,
} from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import {
  Context,
  Data,
  Deferred,
  Duration,
  Effect,
  Exit,
  Layer,
  Predicate,
  PubSub,
  Ref,
  Result,
  Schedule,
  Schema,
  Scope,
  Stream,
} from "effect";
import type { WebSocket } from "ws";
import { EXCESS_KEYS, type UnparsedWireValue, WireValueSchema } from "../../core.js";
import { jsonOf } from "../../http/http-effect.js";
import { voiceSocket } from "../../http/socket.js";
import type { ReservedUpload } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import {
  runningAgentSandbox,
  SANDBOX_UNREACHABLE,
  SANDBOX_UNREACHABLE_MESSAGE,
} from "../agent-sandbox-running.js";
import { AgentImage, type AgentImageService } from "../coder-host/agent-image.js";
import { droppedPortProxy, heldPortProxy, sessionRouteLock } from "../held-port-proxy.js";
import { type SandboxedAgent, sandboxLacks } from "../machine/in-sandbox.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import {
  type PortProxy,
  type PortRouteLock,
  proxyFetch,
  proxySocket,
} from "../sandbox-port-proxy.js";
import { readSandboxRecording, type SandboxRecordingRead } from "../sandbox-recording-read.js";
import {
  CDP_FAILURE,
  type CdpCommand,
  type CdpEvent,
  CdpFailure,
  type CdpFailureKind,
  type CdpSession,
  type PageTarget,
} from "./browser-cdp.js";
import {
  BROWSER_START_EXIT,
  browserStartOf,
  SANDBOX_BROWSER,
  startBrowser,
} from "./sandbox-browser.js";
import {
  locateRecording,
  markRecording,
  type RecordingMarkResult,
  type RecordingStart,
  recordingMarkOf,
  recordingStartOf,
  SANDBOX_RECORDING,
  startRecording,
  stopRecording,
} from "./sandbox-recorder.js";

const AGENT_BROWSER = {
  BRIDGE_RETRIES: 2,
  BRIDGE_RETRY_SPACING: Duration.seconds(1),
  BRIDGE_BOUND: Duration.seconds(20),
  COMMAND_TIMEOUT: Duration.seconds(30),
  EVENT_BACKLOG: 4096,
  VERSION_PATH: "/json/version",
  VERSION_TRIES: 5,
  VERSION_SPACING: Duration.millis(500),
} as const;

export const BROWSER_UNREACHABLE = {
  ...SANDBOX_UNREACHABLE,
  NO_CHROMIUM: "no-chromium",
  NOT_STARTED: "not-started",
  BRIDGE_FAILED: "bridge-failed",
  UNSUPPORTED: "unsupported",
} as const;

export type BrowserUnreachableReason =
  (typeof BROWSER_UNREACHABLE)[keyof typeof BROWSER_UNREACHABLE];

const UNREACHABLE_MESSAGE = {
  ...SANDBOX_UNREACHABLE_MESSAGE,
  [BROWSER_UNREACHABLE.NO_CHROMIUM]: "the agent's sandbox carries no browser",
  [BROWSER_UNREACHABLE.NOT_STARTED]: "the browser did not start in the agent's sandbox",
  [BROWSER_UNREACHABLE.BRIDGE_FAILED]: "the browser in the agent's sandbox could not be reached",
  [BROWSER_UNREACHABLE.UNSUPPORTED]: "the browser isn't available yet on the agent's machine",
} as const satisfies Record<BrowserUnreachableReason, string>;

export class BrowserUnreachable extends Data.TaggedError("BrowserUnreachable")<{
  readonly reason: BrowserUnreachableReason;
}> {
  override get message(): string {
    return UNREACHABLE_MESSAGE[this.reason];
  }
}

/** @public */
export interface BrowserStanding {
  readonly sandboxSessionId: string;
  readonly started: boolean;
}

export interface AgentBrowserService {
  readonly ensure: (sessionId: string) => Effect.Effect<BrowserStanding, BrowserUnreachable>;
  readonly startRecording: (
    sessionId: string,
    maxSeconds: number,
    maxBytes: number,
  ) => Effect.Effect<RecordingStart, BrowserUnreachable>;
  readonly markRecording: (
    sessionId: string,
    mark: RecordingMarkInput,
  ) => Effect.Effect<RecordingMarkResult, BrowserUnreachable>;
  readonly stopRecording: (
    sessionId: string,
    maxBytes: number,
    reserved: ReservedUpload,
  ) => Effect.Effect<SandboxRecordingRead, BrowserUnreachable | BlobStoreFailure>;
  readonly connect: (
    sessionId: string,
  ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
}

export class AgentBrowser extends Context.Service<AgentBrowser, AgentBrowserService>()(
  "AgentBrowser",
) {}

export interface CdpLink {
  readonly messages: Stream.Stream<string>;
  readonly send: (message: string) => Effect.Effect<void>;
}

export class CdpUndialed extends Data.TaggedError("CdpUndialed")<{
  readonly detail: string;
}> {}

export interface CdpDialerService {
  readonly dial: (proxy: PortProxy) => Effect.Effect<CdpLink, CdpUndialed, Scope.Scope>;
}

const CdpMessageSchema = Schema.Union([
  Schema.Struct({
    id: Schema.Number,
    result: Schema.optional(WireValueSchema),
    error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
  }),
  Schema.Struct({
    method: Schema.String,
    params: Schema.optional(WireValueSchema),
    sessionId: Schema.optional(Schema.String),
  }),
]);

const PagesSchema = Schema.Struct({
  targetInfos: Schema.Array(
    Schema.Struct({
      targetId: Schema.String,
      type: Schema.String,
      url: Schema.String,
      title: Schema.String,
    }),
  ),
});

const CreatedSchema = Schema.Struct({ targetId: Schema.String });

const VersionSchema = Schema.Struct({ webSocketDebuggerUrl: Schema.String });

const BRIDGE_FAILURE = {
  NO_PROXY: "the port proxy did not start",
  UNDIALED: "the browser's DevTools could not be reached through the port proxy",
  OUT_OF_TIME: "no attempt came up within the bound",
} as const;

const readMessage = readEither(CdpMessageSchema, { excess: EXCESS_KEYS.DROP });
const readVersion = readEither(VersionSchema, { excess: EXCESS_KEYS.DROP });
const readPages = readEither(PagesSchema, { excess: EXCESS_KEYS.DROP });
const readCreated = readEither(CreatedSchema, { excess: EXCESS_KEYS.DROP });

const unreachable = (reason: BrowserUnreachableReason) => new BrowserUnreachable({ reason });

const sandboxUnavailable = () => unreachable(BROWSER_UNREACHABLE.SANDBOX_UNAVAILABLE);

function bridgeFailed(how: string, word?: string) {
  const said = word === undefined ? "" : ` (${word})`;

  return Effect.andThen(
    Effect.logWarning(`The browser bridge did not come up: ${how}${said}`),
    Effect.fail(unreachable(BROWSER_UNREACHABLE.BRIDGE_FAILED)),
  );
}

function pagesOf(result: UnparsedWireValue): readonly PageTarget[] | undefined {
  const read = readPages(result);

  if (Result.isFailure(read)) return undefined;

  return read.success.targetInfos
    .filter((target) => target.type === "page")
    .map(({ targetId, url, title }) => ({ targetId, url, title }));
}

function cdpSessionOver(link: CdpLink): Effect.Effect<CdpSession, never, Scope.Scope> {
  return Effect.gen(function* () {
    const waiting = new Map<
      number,
      { readonly answer: Deferred.Deferred<UnparsedWireValue, CdpFailure>; readonly method: string }
    >();

    const nextId = yield* Ref.make(0);
    const closed = yield* Ref.make(false);
    const events = yield* PubSub.sliding<CdpEvent | null>(AGENT_BROWSER.EVENT_BACKLOG);

    const settle = (id: number, exit: Exit.Exit<UnparsedWireValue, CdpFailure>) =>
      Effect.suspend(() => {
        const command = waiting.get(id);
        waiting.delete(id);

        return command === undefined ? Effect.void : Deferred.done(command.answer, exit);
      });

    const dispatch = (message: string) =>
      Effect.suspend(() => {
        const read = readMessage(jsonOf(message));

        if (Result.isFailure(read)) return Effect.void;
        const value = read.success;

        if ("id" in value) {
          const method = waiting.get(value.id)?.method ?? "";

          return settle(
            value.id,
            value.error === undefined
              ? Exit.succeed(value.result)
              : Exit.fail(
                  new CdpFailure({
                    kind: CDP_FAILURE.REFUSED,
                    method,
                    code: value.error.code,
                    detail: value.error.message,
                  }),
                ),
          );
        }

        const event: CdpEvent =
          value.sessionId === undefined
            ? { method: value.method, params: value.params }
            : { method: value.method, params: value.params, sessionId: value.sessionId };

        return PubSub.publish(events, event);
      });

    const end = Effect.gen(function* () {
      yield* Ref.set(closed, true);

      for (const [id, { method }] of [...waiting]) {
        yield* settle(id, Exit.fail(new CdpFailure({ kind: CDP_FAILURE.CLOSED, method })));
      }

      yield* PubSub.publish(events, null);
    });

    yield* Effect.forkScoped(Effect.ensuring(Stream.runForEach(link.messages, dispatch), end));

    const send = (command: CdpCommand): Effect.Effect<UnparsedWireValue, CdpFailure> =>
      Effect.gen(function* () {
        const failure = (kind: CdpFailureKind) => new CdpFailure({ kind, method: command.method });
        const id = yield* Ref.updateAndGet(nextId, (last) => last + 1);
        const answer = yield* Deferred.make<UnparsedWireValue, CdpFailure>();
        const forget = Effect.sync(() => waiting.delete(id));
        waiting.set(id, { answer, method: command.method });

        if (yield* Ref.get(closed))
          return yield* Effect.andThen(forget, failure(CDP_FAILURE.CLOSED));
        yield* link.send(JSON.stringify({ id, ...command }));

        return yield* Deferred.await(answer).pipe(
          Effect.timeoutOrElse({
            duration: AGENT_BROWSER.COMMAND_TIMEOUT,
            orElse: () => Effect.fail(failure(CDP_FAILURE.TIMED_OUT)),
          }),
          Effect.ensuring(forget),
        );
      });

    const malformed = (method: string) => new CdpFailure({ kind: CDP_FAILURE.MALFORMED, method });

    return {
      send,
      events: Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(events);

          if (yield* Ref.get(closed)) return Stream.empty;

          return Stream.fromSubscription(subscription).pipe(
            Stream.takeWhile((event): event is CdpEvent => event !== null),
          );
        }),
      ),
      pages: Effect.flatMap(send({ method: "Target.getTargets" }), (result) => {
        const pages = pagesOf(result);

        return pages === undefined
          ? Effect.fail(malformed("Target.getTargets"))
          : Effect.succeed(pages);
      }),
      openPage: (url) =>
        Effect.flatMap(send({ method: "Target.createTarget", params: { url } }), (result) => {
          const created = readCreated(result);

          return Result.isFailure(created)
            ? Effect.fail(malformed("Target.createTarget"))
            : Effect.succeed(created.success.targetId);
        }),
      closePage: (targetId) =>
        Effect.asVoid(send({ method: "Target.closeTarget", params: { targetId } })),
    };
  });
}

export function cdpLinkOver(socket: WebSocket): Effect.Effect<CdpLink, never, Scope.Scope> {
  return Effect.gen(function* () {
    const frames = yield* voiceSocket(socket);
    socket.resume();
    const decoder = new TextDecoder();

    return {
      messages: Stream.map(frames.frames, (frame) =>
        "text" in frame ? frame.text : decoder.decode(frame.bytes),
      ),
      send: (message) => frames.send({ text: message }),
    };
  });
}

const undialed = (detail: string) => () => new CdpUndialed({ detail });

const browserSocketPath = (proxy: PortProxy) =>
  proxyFetch(proxy, SANDBOX_BROWSER.DEVTOOLS_PORT, AGENT_BROWSER.VERSION_PATH).pipe(
    Effect.mapError((failure) => new CdpUndialed({ detail: failure.message })),
    Effect.flatMap((answer) =>
      answer.ok
        ? Effect.tryPromise({ try: () => answer.text(), catch: undialed("no version") })
        : Effect.fail(new CdpUndialed({ detail: `version answered ${answer.status}` })),
    ),
    Effect.flatMap((text) => {
      const read = readVersion(jsonOf(text));

      return Result.isFailure(read) || !URL.canParse(read.success.webSocketDebuggerUrl)
        ? Effect.fail(new CdpUndialed({ detail: "a malformed version" }))
        : Effect.succeed(new URL(read.success.webSocketDebuggerUrl).pathname);
    }),
    Effect.retry({
      schedule: Schedule.spaced(AGENT_BROWSER.VERSION_SPACING),
      times: AGENT_BROWSER.VERSION_TRIES,
    }),
  );

export const proxiedCdpDialer: CdpDialerService = {
  dial: (proxy) =>
    Effect.gen(function* () {
      const path = yield* browserSocketPath(proxy);

      const socket = yield* proxySocket(proxy, SANDBOX_BROWSER.DEVTOOLS_PORT, path).pipe(
        Effect.mapError((failure) => new CdpUndialed({ detail: failure.message })),
      );

      return yield* cdpLinkOver(socket);
    }),
};

function ownScope<A, E>(
  effect: Effect.Effect<A, E, Scope.Scope>,
): Effect.Effect<A, E, Scope.Scope> {
  return Effect.gen(function* () {
    const child = yield* Scope.fork(yield* Effect.scope);

    return yield* effect.pipe(
      Scope.provide(child),
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(child, exit) : Effect.void)),
    );
  });
}

export function cdpOverProxy(
  api: SandboxService,
  running: Effect.Effect<SandboxRunning, BrowserUnreachable>,
  routeLocked: PortRouteLock,
  dial: (
    proxy: PortProxy,
    target: SandboxRunning,
  ) => Effect.Effect<CdpLink, CdpUndialed, Scope.Scope>,
): Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope> {
  return Effect.flatMap(Effect.zip(running, Ref.make(true)), ([first, firstTry]) =>
    ownScope(
      Effect.gen(function* () {
        const target = (yield* Ref.getAndSet(firstTry, false)) ? first : yield* running;

        const proxy = yield* heldPortProxy(api, target, routeLocked).pipe(
          Effect.catchTag("PortProxyRefused", () => bridgeFailed(BRIDGE_FAILURE.NO_PROXY)),
          Effect.mapError((failure) => {
            if (Predicate.isTagged(failure, "BrowserUnreachable")) return failure;

            return Predicate.isTagged(failure, "SandboxUnsupported")
              ? unreachable(BROWSER_UNREACHABLE.UNSUPPORTED)
              : sandboxUnavailable();
          }),
        );

        const link = yield* dial(proxy, target).pipe(
          Effect.catch((failure) =>
            Effect.andThen(
              droppedPortProxy(target),
              bridgeFailed(BRIDGE_FAILURE.UNDIALED, failure.detail),
            ),
          ),
        );

        return yield* cdpSessionOver(link);
      }),
    ).pipe(
      Effect.retry({
        schedule: Schedule.max([
          Schedule.spaced(AGENT_BROWSER.BRIDGE_RETRY_SPACING),
          Schedule.recurs(AGENT_BROWSER.BRIDGE_RETRIES),
        ]),
        while: (failure) => failure.reason === BROWSER_UNREACHABLE.BRIDGE_FAILED,
      }),
      Effect.timeoutOrElse({
        duration: AGENT_BROWSER.BRIDGE_BOUND,
        orElse: () => bridgeFailed(BRIDGE_FAILURE.OUT_OF_TIME),
      }),
    ),
  );
}

export function hostsNoBrowser(agent: SandboxedAgent): boolean {
  return sandboxLacks(agent, SANDBOX_CAPABILITY.INTERACTIVE);
}

export function agentBrowserOver(
  api: SandboxService,
  dialer: CdpDialerService,
  image: AgentImageService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): AgentBrowserService {
  const runningSession = (sessionId: string): Effect.Effect<SandboxRunning, BrowserUnreachable> =>
    Effect.mapError(runningAgentSandbox(api, image, sessionId, context), (failure) =>
      unreachable(failure.reason),
    );

  const ensured = (sessionId: string) =>
    Effect.gen(function* () {
      const running = yield* runningSession(sessionId);
      const run = yield* api.run(running, startBrowser()).pipe(Effect.mapError(sandboxUnavailable));
      const start = browserStartOf(run);

      if (start.ok) {
        return {
          standing: { sandboxSessionId: running.running, started: start.started },
          running,
        };
      }

      return yield* unreachable(
        start.exitCode === BROWSER_START_EXIT.NO_CHROMIUM
          ? BROWSER_UNREACHABLE.NO_CHROMIUM
          : BROWSER_UNREACHABLE.NOT_STARTED,
      );
    });

  const ensure = (sessionId: string) =>
    Effect.map(ensured(sessionId), ({ standing }): BrowserStanding => standing);

  const startRecordingIn = (sessionId: string, maxSeconds: number, maxBytes: number) =>
    Effect.gen(function* () {
      const { running } = yield* ensured(sessionId);

      const run = yield* api
        .run(running, startRecording(maxSeconds, maxBytes))
        .pipe(Effect.mapError(sandboxUnavailable));

      return recordingStartOf(run);
    });

  const markRecordingIn = (sessionId: string, mark: RecordingMarkInput) =>
    Effect.gen(function* () {
      const { running } = yield* ensured(sessionId);

      const run = yield* api
        .run(running, markRecording(SANDBOX_BROWSER.STATE_DIRECTORY, mark))
        .pipe(Effect.mapError(sandboxUnavailable));

      return recordingMarkOf(run);
    });

  const stopRecordingIn = (sessionId: string, maxBytes: number, reserved: ReservedUpload) =>
    Effect.gen(function* () {
      const { running } = yield* ensured(sessionId);

      return yield* readSandboxRecording(
        (ask) => Effect.mapError(api.run(running, ask), sandboxUnavailable),
        {
          stop: stopRecording(SANDBOX_BROWSER.STATE_DIRECTORY),
          locate: locateRecording(SANDBOX_RECORDING.VIDEO),
        },
        maxBytes,
        reserved,
      );
    });

  return {
    ensure,
    startRecording: startRecordingIn,
    markRecording: markRecordingIn,
    stopRecording: stopRecordingIn,
    connect: (sessionId) =>
      cdpOverProxy(
        api,
        Effect.map(ensured(sessionId), ({ running }) => running),
        sessionRouteLock(sessionId, context),
        dialer.dial,
      ),
  };
}

export function agentBrowserPlaced(
  dialer: CdpDialerService,
  image: AgentImageService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): AgentBrowserService {
  const on = <A, E, R>(
    sessionId: string,
    call: (placed: AgentBrowserService) => Effect.Effect<A, E | BrowserUnreachable, R>,
  ) =>
    Effect.flatMap(
      Effect.provideContext(sessionPlacedSandbox(sessionId), context).pipe(
        Effect.mapError(sandboxUnavailable),
      ),
      (api) => call(agentBrowserOver(api, dialer, image, context)),
    );

  return {
    ensure: (sessionId) => on(sessionId, (placed) => placed.ensure(sessionId)),
    startRecording: (sessionId, maxSeconds, maxBytes) =>
      on(sessionId, (placed) => placed.startRecording(sessionId, maxSeconds, maxBytes)),
    markRecording: (sessionId, mark) =>
      on(sessionId, (placed) => placed.markRecording(sessionId, mark)),
    stopRecording: (sessionId, maxBytes, reserved) =>
      on(sessionId, (placed) => placed.stopRecording(sessionId, maxBytes, reserved)),
    connect: (sessionId) => on(sessionId, (placed) => placed.connect(sessionId)),
  };
}

export const agentBrowserServices: Layer.Layer<
  AgentBrowser,
  never,
  SandboxRegistry | AgentImage | DatabaseServices
> = Layer.effect(
  AgentBrowser,
  Effect.gen(function* () {
    return agentBrowserPlaced(
      proxiedCdpDialer,
      yield* AgentImage,
      yield* Effect.context<DatabaseServices | SandboxRegistry>(),
    );
  }),
);
