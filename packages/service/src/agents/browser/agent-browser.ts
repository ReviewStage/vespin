import type { DatabaseServices } from "@repo/database/core/query";
import type { StoredAttachment } from "@repo/database/models/attachment-body";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { RECORDING_FAILURE, type RecordingFailure } from "@repo/features/recording-wire";
import { MP4_TYPE } from "@repo/features/video-signature";
import {
  isFinalRefusal,
  isRefusedForGood,
  SANDBOX_CAPABILITY,
  SANDBOX_STATUS,
  Sandbox,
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
  Match,
  Option,
  Predicate,
  PubSub,
  Ref,
  Result,
  Schedule,
  Schema,
  Scope,
  Stream,
} from "effect";
import { EXCESS_KEYS, type UnparsedWireValue, WireValueSchema } from "../../core.js";
import { jsonOf } from "../../http/http-effect.js";
import { voiceSocket } from "../../http/socket.js";
import {
  type ReservedUpload,
  readBackUpload,
  SANDBOX_UPLOAD_SECONDS,
  storeSandboxPhoneCopy,
} from "../../storage/attachment-uploads.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import {
  agentSandboxOf,
  openAgentSandboxPromptly,
  reopenedOf,
  snapshotTakingStands,
} from "../agent-sandbox-open.js";
import { AgentImage, type AgentImageService } from "../coder-host/agent-image.js";
import { droppedPortProxy, heldPortProxy, sessionRouteLock } from "../held-port-proxy.js";
import { type SandboxedAgent, sandboxLacks } from "../machine/in-sandbox.js";
import { copyUploaded, phoneVideoUploadAsk } from "../machine/phone-video.js";
import { uploadFileAsk } from "../machine/sandbox-upload.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import { type PortProxy, proxyFetch, proxySocket } from "../sandbox-port-proxy.js";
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
  type RecordingStart,
  recordingFileOf,
  recordingStartOf,
  recordingStopOf,
  startRecording,
  stopRecording,
} from "./sandbox-recorder.js";

const AGENT_BROWSER = {
  RESUME_SPACING: Duration.seconds(2),
  RESUME_TRIES: 30,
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
  NOT_OPENED: "not-opened",
  SANDBOX_UNAVAILABLE: "sandbox-unavailable",
  NOT_RESUMED: "not-resumed",
  STARTING: "starting",
  SNAPSHOT_GONE: "snapshot-gone",
  SANDBOX_REFUSED: "sandbox-refused",
  NO_CHROMIUM: "no-chromium",
  NOT_STARTED: "not-started",
  BRIDGE_FAILED: "bridge-failed",
  UNSUPPORTED: "unsupported",
} as const;

export type BrowserUnreachableReason =
  (typeof BROWSER_UNREACHABLE)[keyof typeof BROWSER_UNREACHABLE];

const UNREACHABLE_MESSAGE = {
  [BROWSER_UNREACHABLE.NOT_OPENED]: "the agent has not opened its sandbox yet",
  [BROWSER_UNREACHABLE.SANDBOX_UNAVAILABLE]: "the agent's sandbox was unavailable",
  [BROWSER_UNREACHABLE.NOT_RESUMED]: "the agent's sandbox did not resume in time",
  [BROWSER_UNREACHABLE.STARTING]: "the agent's sandbox is starting; try again in a minute",
  [BROWSER_UNREACHABLE.SNAPSHOT_GONE]:
    "the agent's sandbox shut down after being idle, and its next turn starts a fresh one",
  [BROWSER_UNREACHABLE.SANDBOX_REFUSED]:
    "the sandbox provider refused to open the agent's sandbox, and trying again won't help",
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

type BrowserRecordingRead =
  | {
      readonly ok: true;
      readonly seconds: number;
      readonly bytes: Uint8Array;
      readonly path: string;
      readonly stored: StoredAttachment;
    }
  | { readonly ok: false; readonly reason: RecordingFailure; readonly bytes?: number };

export interface AgentBrowserService {
  readonly ensure: (sessionId: string) => Effect.Effect<BrowserStanding, BrowserUnreachable>;
  readonly startRecording: (
    sessionId: string,
    maxSeconds: number,
    maxBytes: number,
  ) => Effect.Effect<RecordingStart, BrowserUnreachable>;
  readonly stopRecording: (
    sessionId: string,
    maxBytes: number,
    reserved: ReservedUpload,
  ) => Effect.Effect<BrowserRecordingRead, BrowserUnreachable | BlobStoreFailure>;
  readonly connect: (
    sessionId: string,
  ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
}

export class AgentBrowser extends Context.Service<AgentBrowser, AgentBrowserService>()(
  "AgentBrowser",
) {}

interface CdpLink {
  readonly messages: Stream.Stream<string>;
  readonly send: (message: string) => Effect.Effect<void>;
}

class CdpUndialed extends Data.TaggedError("CdpUndialed")<{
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

      const frames = yield* voiceSocket(socket);
      socket.resume();
      const decoder = new TextDecoder();

      return {
        messages: Stream.map(frames.frames, (frame) =>
          "text" in frame ? frame.text : decoder.decode(frame.bytes),
        ),
        send: (message) => frames.send({ text: message }),
      };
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

export function hostsNoBrowser(agent: SandboxedAgent): boolean {
  return sandboxLacks(agent, SANDBOX_CAPABILITY.INTERACTIVE);
}

export function agentBrowserOver(
  api: SandboxService,
  dialer: CdpDialerService,
  image: AgentImageService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): AgentBrowserService {
  const sandboxOf = (sessionId: string) =>
    Effect.provideContext(agentSandboxOf(api, sessionId), context);

  const reopened = (sessionId: string) =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxOf(sessionId);

      if (sandbox === undefined) return yield* unreachable(BROWSER_UNREACHABLE.NOT_OPENED);

      const opened = yield* Effect.flatMap(reopenedOf(sessionId, sandbox), (of) =>
        openAgentSandboxPromptly(of),
      ).pipe(
        Effect.provideContext(context),
        Effect.provideService(AgentImage, image),
        Effect.provideService(Sandbox, api),
      );

      return opened.sandbox;
    });

  const runningSession = (sessionId: string): Effect.Effect<SandboxRunning, BrowserUnreachable> =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxOf(sessionId).pipe(Effect.mapError(sandboxUnavailable));

      if (sandbox === undefined) return yield* unreachable(BROWSER_UNREACHABLE.NOT_OPENED);

      const taking = snapshotTakingStands(api, sessionId).pipe(
        Effect.provideContext(context),
        Effect.mapError(sandboxUnavailable),
      );

      if (
        sandbox.status === SANDBOX_STATUS.RUNNING &&
        sandbox.running !== undefined &&
        !(yield* taking)
      ) {
        return { name: sandbox.name, running: sandbox.running };
      }

      const resumed = reopened(sessionId).pipe(
        Effect.flatMap((found) =>
          found.status === SANDBOX_STATUS.RUNNING
            ? Effect.succeed({ name: found.name, running: found.running })
            : Effect.fail(unreachable(BROWSER_UNREACHABLE.NOT_RESUMED)),
        ),
      );

      return yield* resumed.pipe(
        Effect.retry({
          schedule: Schedule.spaced(AGENT_BROWSER.RESUME_SPACING),
          times: AGENT_BROWSER.RESUME_TRIES,
          while: (failure) =>
            Predicate.isTagged(failure, "BrowserUnreachable") ||
            !(
              Predicate.isTagged(failure, "SnapshotGone") ||
              Predicate.isTagged(failure, "ImageNotReady") ||
              isFinalRefusal(failure)
            ),
        }),
        Effect.mapError((failure) =>
          Match.value(failure).pipe(
            Match.tag("BrowserUnreachable", (refused) => refused),
            Match.tag("SnapshotGone", () => unreachable(BROWSER_UNREACHABLE.SNAPSHOT_GONE)),
            Match.tag("ImageNotReady", () => unreachable(BROWSER_UNREACHABLE.STARTING)),
            Match.when(isRefusedForGood, () => unreachable(BROWSER_UNREACHABLE.SANDBOX_REFUSED)),
            Match.orElse(() => sandboxUnavailable()),
          ),
        ),
      );
    });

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

  const stopRecordingIn = (sessionId: string, maxBytes: number, reserved: ReservedUpload) =>
    Effect.gen(function* () {
      const { running } = yield* ensured(sessionId);

      const run = yield* api
        .run(running, stopRecording())
        .pipe(Effect.mapError(sandboxUnavailable));

      const stopped = recordingStopOf(run);

      if (!stopped.ok) return stopped;

      const located = yield* api
        .run(running, locateRecording())
        .pipe(Effect.mapError(sandboxUnavailable));

      const file = recordingFileOf(located, maxBytes);
      const encoder = { ok: false, reason: RECORDING_FAILURE.ENCODER } as const;

      if (file === undefined) return encoder satisfies BrowserRecordingRead;
      const store = yield* BlobStore;
      const video = { contentType: CONVERSATION_MEDIA_TYPE.WEBM, maxBytes };

      const presigned = yield* store.presignPut(reserved.blobKey, {
        ...video,
        validForSeconds: SANDBOX_UPLOAD_SECONDS,
      });

      yield* api.run(running, uploadFileAsk(file.path, presigned)).pipe(Effect.ignore);
      const landed = yield* readBackUpload(reserved.blobKey, video);

      if (Option.isNone(landed)) {
        return yield* new BlobStoreFailure({
          operation: BLOB_STORE_OPERATION.PUT,
          reason: BLOB_STORE_FAILURE.REQUEST,
          pathnames: [reserved.blobKey],
        });
      }

      const phone = yield* storeSandboxPhoneCopy(MP4_TYPE, reserved, (upload) =>
        Effect.map(api.run(running, phoneVideoUploadAsk(file.path, upload)), copyUploaded),
      );

      const stored = {
        id: reserved.id,
        blobKey: reserved.blobKey,
        byteCount: landed.value.byteLength,
        ...(phone === undefined ? undefined : { phone }),
      };

      return {
        ok: true,
        seconds: stopped.seconds,
        path: file.path,
        bytes: landed.value,
        stored,
      } satisfies BrowserRecordingRead;
    });

  return {
    ensure,
    startRecording: startRecordingIn,
    stopRecording: stopRecordingIn,
    connect: (sessionId) =>
      Effect.flatMap(Effect.zip(ensured(sessionId), Ref.make(true)), ([first, firstTry]) =>
        ownScope(
          Effect.gen(function* () {
            const { running } = (yield* Ref.getAndSet(firstTry, false))
              ? first
              : yield* ensured(sessionId);

            const proxy = yield* heldPortProxy(
              api,
              running,
              sessionRouteLock(sessionId, context),
            ).pipe(
              Effect.catchTag("PortProxyRefused", () => bridgeFailed(BRIDGE_FAILURE.NO_PROXY)),
              Effect.mapError((failure) => {
                if (Predicate.isTagged(failure, "BrowserUnreachable")) return failure;

                return Predicate.isTagged(failure, "SandboxUnsupported")
                  ? unreachable(BROWSER_UNREACHABLE.UNSUPPORTED)
                  : sandboxUnavailable();
              }),
            );

            const link = yield* dialer
              .dial(proxy)
              .pipe(
                Effect.catch((failure) =>
                  Effect.andThen(
                    droppedPortProxy(running),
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
