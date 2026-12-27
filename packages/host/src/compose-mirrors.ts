import { webSocketOrigin, wireUuidSchema } from "@repo/features";
import {
  PRODUCT_EVENT,
  productElapsedSeconds,
  productSessionCountBucket,
  type RecordProductEvent,
} from "@repo/features/analytics";
import {
  MIRROR_FAILURE,
  MIRROR_STANDING,
  MIRROR_STEP,
  type MirrorFailure,
  type MirrorStanding,
  type MirrorStep,
} from "@repo/features/mirror-steps";
import { openedUnderCredential } from "@repo/features/relay-credential";
import type { OpenTerminalSocket, TerminalSocket } from "@repo/features/relay-socket";
import {
  MIRROR_BOUNDS,
  MIRROR_FRAME,
  type MirrorFrame,
  type MirrorRequest,
  mirrorFrameSchema,
} from "@repo/features/sandbox-mirror-wire";
import {
  SANDBOX_TUNNEL,
  TUNNEL_CLOSE,
  TUNNEL_FRAME,
  TUNNEL_KIND,
  tunnelFrameSchema,
} from "@repo/features/sandbox-tunnel-wire";
import { SENTRY_MIRROR_SPAN } from "@repo/features/sentry-tracing";
import { GATEWAY_EVENT, GATEWAY_METHOD, RefusedRefusal, readParams } from "@repo/gateway";
import { EXCESS_KEYS, unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import {
  Clock,
  Data,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FiberMap,
  Option,
  Path,
  Result,
  Schema,
  type Scope,
  Semaphore,
  Stream,
} from "effect";
import { Base64 } from "effect/encoding";
import * as FileSystem from "effect/FileSystem";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import type { MirrorPlatformSeam } from "./effect/seams.js";
import type { HOST_PLATFORM_CONCERN, PlatformConcernMethods } from "./host-concerns.js";
import type { HostKernel } from "./host-kernel.js";
import { type KnownHashes, mirrorDeleted, mirrorMatched, mirrorWritten } from "./mirror-disk.js";
import { type MatchMirror, type MirrorMatcher, MirrorMatchFailed } from "./mirror-match-remote.js";
import type { RunMode } from "./run-mode.js";

const SCRIPT_WITHIN = {
  WORKTREE: Duration.minutes(25),
  LIST: Duration.minutes(2),
} as const;

const SANDBOX_WAIT = Duration.minutes(1);

const LEFTOVERS = {
  AFTER: Duration.minutes(10),
  EVERY: Duration.days(1),
  STEP_WAIT: Duration.seconds(30),
  MARKER: ".leftovers-checked",
} as const;

const TRACED_ATTEMPTS = 20;

const STEP_SPAN = {
  [MIRROR_STEP.TUNNEL]: SENTRY_MIRROR_SPAN.TUNNEL,
  [MIRROR_STEP.HEADER]: SENTRY_MIRROR_SPAN.HEADER,
  [MIRROR_STEP.PREFETCH]: SENTRY_MIRROR_SPAN.PREFETCH,
  [MIRROR_STEP.WORKTREE]: SENTRY_MIRROR_SPAN.WORKTREE,
  [MIRROR_STEP.LIST]: SENTRY_MIRROR_SPAN.LIST,
  [MIRROR_STEP.MATCH]: SENTRY_MIRROR_SPAN.MATCH,
} as const satisfies Record<MirrorStep, string>;

const SPAN_ATTRIBUTE = {
  AGENT: "agent.id",
  ATTEMPT: "mirror.attempt",
  STEP: "mirror.step",
  FAILURE: "mirror.failure",
} as const;

const CODE_ATTRIBUTE = {
  [MIRROR_STEP.TUNNEL]: "mirror.http_status",
  [MIRROR_STEP.HEADER]: "mirror.close_code",
  [MIRROR_STEP.PREFETCH]: "mirror.exit_code",
  [MIRROR_STEP.WORKTREE]: "mirror.exit_code",
  [MIRROR_STEP.LIST]: "mirror.exit_code",
  [MIRROR_STEP.MATCH]: "mirror.exit_code",
} as const satisfies Record<MirrorStep, string>;

const WORKTREE_FOLDER = "repository";

const WORKSPACE_FOLDER = "workspace";

const CHANNEL = 0;

const TUNNEL_ENDING = {
  DROPPED: "dropped",
  GONE: "gone",
} as const;

class MirrorDropped extends Data.TaggedError("MirrorDropped")<{
  readonly step: MirrorStep;
  readonly failure: MirrorFailure;
  readonly code?: number | undefined;
}> {}

class MirrorGone extends Data.TaggedError("MirrorGone") {}

const mirrorEnsureParamsSchema = Schema.Struct({ agentId: wireUuidSchema });

const readId = readEither(wireUuidSchema);

const readTunnelFrame = readEither(Schema.fromJsonString(Schema.toEncoded(tunnelFrameSchema)), {
  excess: EXCESS_KEYS.DROP,
});

const readMirrorFrame = readEither(Schema.fromJsonString(Schema.toEncoded(mirrorFrameSchema)), {
  excess: EXCESS_KEYS.DROP,
});

interface Base64Bytes {
  readonly BYTES_PER_ELEMENT: number;
  readonly fromBase64?: (text: string) => Uint8Array;
}

const base64Bytes: Base64Bytes = Uint8Array;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface MirroredAgent {
  readonly repository: string | null;
  readonly cwd?: string | undefined;
  readonly archivedAt?: number | undefined;
  readonly sandboxOpen?: boolean | undefined;
  readonly machine?: string | undefined;
}

export interface MirrorsDependencies {
  kernel: Pick<HostKernel, "hostedServiceBaseUrl" | "emit"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "credential">;
  openSocket: OpenTerminalSocket;
  platform: MirrorPlatformSeam;
  agentListed: (agentId: string) => MirroredAgent | undefined;
  listDrawn: () => boolean;
  listings: Effect.Effect<Stream.Stream<unknown>, never, Scope.Scope>;
  recordProductEvent: RecordProductEvent;
}

type MirrorMethods = PlatformConcernMethods<typeof HOST_PLATFORM_CONCERN.MIRRORS>;

interface Mirror {
  made: Deferred.Deferred<string, MirrorGone>;
  prefetched: Deferred.Deferred<boolean>;
  trying: boolean;
  readonly startedAt: number;
  attempts: number;
  stands: boolean;
  heard: boolean;
  prefetching: boolean;
  making: boolean;
  failed: MirrorDropped | undefined;
  counted: MirrorDropped | undefined;
}

function standingOf(mirror: Mirror): MirrorStanding {
  if (mirror.making) return { kind: MIRROR_STANDING.PREPARING };

  if (mirror.prefetching) return { kind: MIRROR_STANDING.CLONING };

  if (mirror.failed === undefined) return { kind: MIRROR_STANDING.WAITING };
  const { failure, code } = mirror.failed;

  return { kind: MIRROR_STANDING.FAILED, failure, ...(code !== undefined && { code }) };
}

function droppedAttributes(dropped: MirrorDropped) {
  return {
    [SPAN_ATTRIBUTE.STEP]: dropped.step,
    [SPAN_ATTRIBUTE.FAILURE]: dropped.failure,
    ...(dropped.code !== undefined && { [CODE_ATTRIBUTE[dropped.step]]: dropped.code }),
  } satisfies Record<string, string | number>;
}

function closedFailure(code: number | undefined): MirrorFailure {
  if (code === TUNNEL_CLOSE.NOT_RUNNING) return MIRROR_FAILURE.NOT_RUNNING;

  if (code === TUNNEL_CLOSE.UNAVAILABLE) return MIRROR_FAILURE.UNAVAILABLE;

  return MIRROR_FAILURE.CLOSED;
}

function stepped<A, E, R>(
  agentId: string,
  step: MirrorStep,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return effect.pipe(
    Effect.tapError((error) =>
      error instanceof MirrorDropped
        ? Effect.annotateCurrentSpan(droppedAttributes(error))
        : Effect.void,
    ),
    Effect.withSpan(STEP_SPAN[step], { attributes: { [SPAN_ATTRIBUTE.AGENT]: agentId } }),
  );
}

function tunnelAddress(socketOrigin: string, agentId: string): string {
  const query = new URLSearchParams({
    [SANDBOX_TUNNEL.QUERY.AGENT]: agentId,
    [SANDBOX_TUNNEL.QUERY.KIND]: TUNNEL_KIND.MIRROR,
    [SANDBOX_TUNNEL.QUERY.WORKSPACE]: SANDBOX_TUNNEL.WORKSPACE,
  });

  return `${socketOrigin}${SANDBOX_TUNNEL.PATH}?${query}`;
}

function bytesOf(base64: string): Uint8Array | undefined {
  if (base64Bytes.fromBase64 === undefined) return Result.getOrUndefined(Base64.decode(base64));

  try {
    return base64Bytes.fromBase64(base64);
  } catch {
    return undefined;
  }
}

function mirrorMessage(text: string): MirrorFrame | undefined {
  const frame = Result.getOrUndefined(readTunnelFrame(unparsedWire(text)));

  if (frame?.type !== TUNNEL_FRAME.DATA || frame.channel !== CHANNEL) return undefined;
  const data = bytesOf(frame.data);

  if (data === undefined) return undefined;
  const message = Result.getOrUndefined(readMirrorFrame(unparsedWire(decoder.decode(data))));

  if (message?.type !== MIRROR_FRAME.FILE) return message;
  const bytes = bytesOf(message.bytes);

  return bytes === undefined ? undefined : { ...message, bytes };
}

function requestFrame(request: MirrorRequest): string {
  return JSON.stringify({
    type: TUNNEL_FRAME.DATA,
    channel: CHANNEL,
    data: Base64.encode(encoder.encode(JSON.stringify(request))),
  });
}

type ScriptRun =
  | { readonly printed: string }
  | { readonly failure: MirrorFailure; readonly code?: number | undefined };

const ran = (
  script: string,
  within: Duration.Duration,
): Effect.Effect<ScriptRun, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* ChildProcess.make("/bin/sh", ["-c", script], {
        stdin: "ignore",
        stderr: "ignore",
      });

      const [printed, exited] = yield* Effect.all(
        [Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode],
        { concurrency: "unbounded" },
      );

      const code = Number(exited);

      return code === 0 ? { printed } : { failure: MIRROR_FAILURE.EXITED, code };
    }),
  ).pipe(
    Effect.timeoutOption(within),
    Effect.map(Option.getOrElse((): ScriptRun => ({ failure: MIRROR_FAILURE.TIMED_OUT }))),
    Effect.orElseSucceed((): ScriptRun => ({ failure: MIRROR_FAILURE.EXITED })),
  );

const scripted = (step: MirrorStep, script: string, within: Duration.Duration) =>
  Effect.flatMap(ran(script, within), (run) =>
    "printed" in run
      ? Effect.succeed(run.printed)
      : Effect.fail(new MirrorDropped({ step, failure: run.failure, code: run.code })),
  );

export function composeMirrors(
  dependencies: MirrorsDependencies,
): Effect.Effect<
  Composer & { readonly methods: MirrorMethods; readonly reset: Effect.Effect<void> },
  never,
  Scope.Scope | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> {
  return Effect.gen(function* () {
    const { kernel, account, openSocket, platform, agentListed, listDrawn, recordProductEvent } =
      dependencies;

    const context = yield* Effect.context<
      FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
    >();

    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const fibers = yield* FiberMap.make<string>();
    const mirrors = new Map<string, Mirror>();
    const starting = yield* Semaphore.make(1);
    const matching = yield* Semaphore.make(1);
    const socketOrigin = webSocketOrigin(kernel.hostedServiceBaseUrl);
    const knownByWorktree = new Map<string, KnownHashes>();

    const matchHere: MatchMirror = (root, listed, files) => {
      const known = knownByWorktree.get(root) ?? new Map();
      knownByWorktree.set(root, known);

      return Effect.provideContext(
        Effect.mapError(
          mirrorMatched(root, listed, files, known),
          () => new MirrorMatchFailed({ timedOut: false }),
        ),
        context,
      );
    };

    const matcher: MirrorMatcher = platform.matcher ?? {
      match: matchHere,
      forget: (root) => Effect.sync(() => knownByWorktree.delete(root)),
    };

    const folderOf = (agentId: string) => path.join(platform.folder, agentId);
    const workspaceOf = (agentId: string) => path.join(folderOf(agentId), WORKSPACE_FOLDER);

    const worktreeOf = (agentId: string, repository?: string) =>
      repository === undefined
        ? path.join(folderOf(agentId), WORKTREE_FOLDER)
        : path.join(workspaceOf(agentId), repository.toLowerCase());

    const worktreeStands = (worktree: string) =>
      Effect.orElseSucceed(fileSystem.exists(path.join(worktree, ".git")), () => false);

    const foldersIn = (folder: string) =>
      Effect.map(
        Effect.orElseSucceed(fileSystem.readDirectory(folder), () => []),
        (names) => names.map((name) => path.join(folder, name)),
      );

    const worktreesOf = (agentId: string) =>
      Effect.map(
        Effect.flatMap(foldersIn(workspaceOf(agentId)), (owners) =>
          Effect.forEach(owners, foldersIn),
        ),
        (beside) => [worktreeOf(agentId), ...beside.flat()],
      );

    const folderStanding = (agentId: string) =>
      Effect.gen(function* () {
        if (yield* worktreeStands(worktreeOf(agentId))) return worktreeOf(agentId);
        const stand = yield* Effect.forEach(yield* worktreesOf(agentId), worktreeStands);

        return stand.includes(true) ? workspaceOf(agentId) : undefined;
      });

    const told = Effect.sync(() => {
      const standings: Record<string, MirrorStanding> = {};

      for (const [agentId, mirror] of mirrors) {
        if (!mirror.stands) standings[agentId] = standingOf(mirror);
      }

      kernel.emit(GATEWAY_EVENT.MIRRORS_CHANGED, standings);
    });

    const flagged = <A, E, R>(
      effect: Effect.Effect<A, E, R>,
      flag: (up: boolean) => void,
    ): Effect.Effect<A, E, R> =>
      Effect.andThen(
        Effect.andThen(
          Effect.sync(() => flag(true)),
          told,
        ),
        effect,
      ).pipe(
        Effect.ensuring(
          Effect.andThen(
            Effect.sync(() => flag(false)),
            told,
          ),
        ),
      );

    const counted = (agentId: string, mirror: Mirror, dropped: MirrorDropped) =>
      Effect.gen(function* () {
        if (agentListed(agentId) === undefined) return;

        if (dropped.failure === MIRROR_FAILURE.NOT_RUNNING) return;
        const last = mirror.counted;

        if (last?.step === dropped.step && last.failure === dropped.failure) return;
        mirror.counted = dropped;
        const now = yield* Clock.currentTimeMillis;
        recordProductEvent(PRODUCT_EVENT.MIRROR_FAIL, {
          mirror_step: dropped.step,
          mirror_failure: dropped.failure,
          attempt: productSessionCountBucket(mirror.attempts),
          elapsed_seconds: productElapsedSeconds(now - mirror.startedAt),
        });
      });

    const heard = (mirror: Mirror) =>
      Effect.gen(function* () {
        if (mirror.heard) return;
        mirror.heard = true;
        const now = yield* Clock.currentTimeMillis;
        recordProductEvent(PRODUCT_EVENT.MIRROR_READY, {
          attempt: productSessionCountBucket(mirror.attempts),
          elapsed_seconds: productElapsedSeconds(now - mirror.startedAt),
        });
      });

    const made = (agentId: string, mirror: Mirror, base: string, named?: string) =>
      Effect.gen(function* () {
        const worktree = worktreeOf(agentId, named);

        if (yield* worktreeStands(worktree)) return worktree;
        const prefetched = named === undefined && (yield* Deferred.await(mirror.prefetched));

        const making = Effect.gen(function* () {
          const repository = named ?? agentListed(agentId)?.repository;

          if (repository === undefined || repository === null) {
            return yield* Effect.fail(
              new MirrorDropped({
                step: MIRROR_STEP.WORKTREE,
                failure: MIRROR_FAILURE.NO_REPOSITORY,
              }),
            );
          }

          const script = platform.worktreeScript({ repository, worktree, base, prefetched });
          yield* scripted(MIRROR_STEP.WORKTREE, script, SCRIPT_WITHIN.WORKTREE);
        });

        yield* flagged(stepped(agentId, MIRROR_STEP.WORKTREE, making), (up) => {
          mirror.making = up;
        });

        return worktree;
      });

    const matched = (
      agentId: string,
      socket: TerminalSocket,
      { files, repository }: Extract<MirrorFrame, { readonly type: "manifest" }>,
    ) =>
      matching.withPermit(
        Effect.gen(function* () {
          const worktree = worktreeOf(agentId, repository);

          const listing = yield* stepped(
            agentId,
            MIRROR_STEP.LIST,
            scripted(MIRROR_STEP.LIST, platform.listScript(worktree), SCRIPT_WITHIN.LIST),
          );

          const listed = listing.split("\0").filter((file) => file !== "");
          yield* stepped(
            agentId,
            MIRROR_STEP.MATCH,
            Effect.gen(function* () {
              const asked = yield* Effect.mapError(
                matcher.match(worktree, listed, files),
                (failed) =>
                  new MirrorDropped({
                    step: MIRROR_STEP.MATCH,
                    failure: failed.timedOut ? MIRROR_FAILURE.TIMED_OUT : MIRROR_FAILURE.EXITED,
                  }),
              );

              for (let at = 0; at < asked.length; at += MIRROR_BOUNDS.REQUEST_PATHS) {
                const paths = asked.slice(at, at + MIRROR_BOUNDS.REQUEST_PATHS);
                yield* socket.send({
                  text: requestFrame({
                    type: MIRROR_FRAME.REQUEST,
                    ...(repository !== undefined && { repository }),
                    paths,
                  }),
                });
              }
            }),
          );
        }),
      );

    const ready = (mirror: Mirror, folder: string) =>
      Effect.gen(function* () {
        mirror.stands = true;
        yield* Deferred.succeed(mirror.made, folder);
        yield* told;
        yield* heard(mirror);
      });

    const applied = (
      agentId: string,
      mirror: Mirror,
      socket: TerminalSocket,
      repositories: Map<string, MirrorDropped | undefined>,
      message: MirrorFrame,
    ) =>
      Effect.gen(function* () {
        if (message.type === MIRROR_FRAME.WORKSPACE) {
          const outcomes = [...repositories.values()];
          const [dropped] = outcomes;

          if (dropped !== undefined && !outcomes.includes(undefined)) {
            return yield* Effect.fail(dropped);
          }

          const workspace = workspaceOf(agentId);
          yield* fileSystem.makeDirectory(workspace, { recursive: true });

          return yield* ready(mirror, workspace);
        }

        const { repository } = message;

        if (repository !== undefined && repositories.get(repository) !== undefined) return;

        switch (message.type) {
          case MIRROR_FRAME.HEADER: {
            if (repository === undefined) {
              return yield* ready(mirror, yield* made(agentId, mirror, message.base));
            }

            repositories.set(repository, undefined);

            return yield* made(agentId, mirror, message.base, repository).pipe(
              Effect.asVoid,
              Effect.catchTag("MirrorDropped", (dropped) => {
                repositories.set(repository, dropped);

                return counted(agentId, mirror, dropped);
              }),
            );
          }

          case MIRROR_FRAME.MANIFEST:
            return yield* matched(agentId, socket, message);
          case MIRROR_FRAME.FILE:
            yield* mirrorWritten(worktreeOf(agentId, repository), message);

            return;
          case MIRROR_FRAME.DELETE:
            yield* mirrorDeleted(worktreeOf(agentId, repository), message.path);

            return;
          case MIRROR_FRAME.SKIPPED:
            return;
        }
      });

    const tunnelLife = (agentId: string, mirror: Mirror) =>
      Effect.scoped(
        Effect.gen(function* () {
          const socket = yield* stepped(
            agentId,
            MIRROR_STEP.TUNNEL,
            Effect.gen(function* () {
              const dropped = (failure: MirrorFailure, code?: number) =>
                Effect.fail(new MirrorDropped({ step: MIRROR_STEP.TUNNEL, failure, code }));

              if (socketOrigin === undefined) return yield* dropped(MIRROR_FAILURE.UNREACHABLE);
              const address = tunnelAddress(socketOrigin, agentId);
              const opening = yield* openedUnderCredential(account.credential, openSocket, address);

              if ("refused" in opening)
                return yield* dropped(MIRROR_FAILURE.REFUSED, opening.refused);

              if (!("socket" in opening)) return yield* dropped(MIRROR_FAILURE.UNREACHABLE);

              return opening.socket;
            }),
          );

          mirror.failed = undefined;
          yield* told;
          yield* socket.send({
            text: JSON.stringify({ type: TUNNEL_FRAME.OPEN, channel: CHANNEL }),
          });

          const header = yield* Effect.makeSpan(SENTRY_MIRROR_SPAN.HEADER, {
            attributes: { [SPAN_ATTRIBUTE.AGENT]: agentId },
          });

          let waiting = true;

          const headerEnded = (exit: Exit.Exit<unknown, unknown>) =>
            Effect.flatMap(Clock.currentTimeNanos, (now) =>
              Effect.sync(() => {
                if (!waiting) return;
                waiting = false;
                header.end(now, exit);
              }),
            );

          yield* Effect.addFinalizer(headerEnded);
          let inStep = false;
          const repositories = new Map<string, MirrorDropped | undefined>();
          let closeCode: number | undefined;
          yield* Stream.runForEach(socket.arrivals, (arrival) => {
            if ("close" in arrival) {
              closeCode = arrival.close;

              return Effect.void;
            }

            const message = "text" in arrival ? mirrorMessage(arrival.text) : undefined;

            if (message === undefined) return Effect.void;

            const opens =
              message.type === MIRROR_FRAME.HEADER || message.type === MIRROR_FRAME.WORKSPACE;

            const heardFirst = opens ? headerEnded(Exit.void) : Effect.void;

            return Effect.andThen(
              Effect.andThen(heardFirst, applied(agentId, mirror, socket, repositories, message)),
              Effect.sync(() => {
                if (opens) inStep = true;
              }),
            );
          });

          if (closeCode === TUNNEL_CLOSE.GONE) return TUNNEL_ENDING.GONE;

          if (!inStep) {
            const dropped = new MirrorDropped({
              step: MIRROR_STEP.HEADER,
              failure: closedFailure(closeCode),
              code: closeCode,
            });

            for (const [key, value] of Object.entries(droppedAttributes(dropped))) {
              header.attribute(key, value);
            }

            return yield* Effect.fail(dropped);
          }

          return TUNNEL_ENDING.DROPPED;
        }),
      );

    const failed = (agentId: string, mirror: Mirror, dropped: MirrorDropped) =>
      Effect.gen(function* () {
        mirror.failed = dropped;
        yield* told;
        yield* counted(agentId, mirror, dropped);
      });

    const attempt = (agentId: string, mirror: Mirror) =>
      Effect.suspend(() => {
        mirror.attempts += 1;

        return tunnelLife(agentId, mirror).pipe(
          Effect.tapError((error) =>
            error instanceof MirrorDropped
              ? Effect.andThen(
                  Effect.annotateCurrentSpan(droppedAttributes(error)),
                  failed(agentId, mirror, error),
                )
              : Effect.void,
          ),
          Effect.withSpan(SENTRY_MIRROR_SPAN.ATTEMPT, {
            root: true,
            attributes: {
              [SPAN_ATTRIBUTE.AGENT]: agentId,
              [SPAN_ATTRIBUTE.ATTEMPT]: mirror.attempts,
            },
          }),
          Effect.withTracerEnabled(mirror.attempts <= TRACED_ATTEMPTS),
        );
      });

    const removed = (agentId: string) =>
      Effect.gen(function* () {
        const mirror = mirrors.get(agentId);
        mirrors.delete(agentId);

        if (mirror !== undefined) yield* Deferred.fail(mirror.made, new MirrorGone());
        yield* told;

        for (const worktree of yield* worktreesOf(agentId)) {
          yield* matcher.forget(worktree);
          yield* ran(platform.removeScript(worktree), SCRIPT_WITHIN.LIST);
        }

        yield* Effect.ignore(
          fileSystem.remove(folderOf(agentId), { recursive: true, force: true }),
        );
      });

    const prefetched = (agentId: string, mirror: Mirror) =>
      Effect.gen(function* () {
        const agent = agentListed(agentId);
        const repository = agent?.repository;

        if (repository === undefined || repository === null) return false;
        const ownFolder = `/${repository.toLowerCase()}`;

        if (agent?.cwd !== undefined && !agent.cwd.endsWith(ownFolder)) return false;

        if (yield* worktreeStands(worktreeOf(agentId))) return false;
        const script = platform.prefetchScript({ repository, worktree: worktreeOf(agentId) });

        const prefetch = stepped(
          agentId,
          MIRROR_STEP.PREFETCH,
          scripted(MIRROR_STEP.PREFETCH, script, SCRIPT_WITHIN.WORKTREE),
        );

        return yield* flagged(prefetch, (up) => {
          mirror.prefetching = up;
        }).pipe(
          Effect.as(true),
          Effect.catchTag("MirrorDropped", (dropped) =>
            Effect.as(counted(agentId, mirror, dropped), false),
          ),
        );
      }).pipe(
        Effect.onExit((exit) =>
          Deferred.succeed(mirror.prefetched, Exit.isSuccess(exit) && exit.value),
        ),
      );

    const sandboxClosed = (agentId: string) => agentListed(agentId)?.sandboxOpen === false;

    const sandboxOpened = (agentId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const drawings = yield* dependencies.listings;

          if (!sandboxClosed(agentId)) return true;

          const opened = yield* Effect.timeoutOption(
            Stream.runHead(Stream.filter(drawings, () => !sandboxClosed(agentId))),
            SANDBOX_WAIT,
          );

          return Option.isSome(opened);
        }),
      );

    const kept = (agentId: string, mirror: Mirror) =>
      Effect.gen(function* () {
        const prefetch = yield* Effect.forkChild(prefetched(agentId, mirror));

        const notRunning = Effect.suspend(() => {
          const dropped = new MirrorDropped({
            step: MIRROR_STEP.HEADER,
            failure: MIRROR_FAILURE.NOT_RUNNING,
            code: TUNNEL_CLOSE.NOT_RUNNING,
          });

          return Effect.andThen(failed(agentId, mirror, dropped), Effect.fail(dropped));
        });

        const ended = yield* Effect.exit(
          Effect.flatMap(sandboxOpened(agentId), (opened) =>
            opened ? attempt(agentId, mirror) : notRunning,
          ),
        );

        yield* Fiber.interrupt(prefetch);

        if (Exit.isSuccess(ended) && ended.value === TUNNEL_ENDING.GONE)
          return yield* removed(agentId);
        mirror.trying = false;
        yield* Deferred.fail(mirror.made, new MirrorGone());
      });

    const started = (agentId: string) =>
      starting.withPermit(
        Effect.gen(function* () {
          const standing = mirrors.get(agentId);

          if (standing?.trying === true) return standing;
          const made = yield* Deferred.make<string, MirrorGone>();
          const prefetchEnded = yield* Deferred.make<boolean>();
          const folder = yield* folderStanding(agentId);
          const stands = folder !== undefined;

          const mirror: Mirror = standing ?? {
            made,
            prefetched: prefetchEnded,
            trying: true,
            startedAt: yield* Clock.currentTimeMillis,
            attempts: 0,
            stands,
            heard: false,
            prefetching: false,
            making: false,
            failed: undefined,
            counted: undefined,
          };

          mirror.made = made;
          mirror.prefetched = prefetchEnded;
          mirror.trying = true;
          mirror.stands = stands;
          mirrors.set(agentId, mirror);

          if (folder !== undefined) yield* Deferred.succeed(mirror.made, folder);
          else yield* told;
          const keeping = kept(agentId, mirror);

          const traced =
            platform.tracer === undefined ? keeping : Effect.withTracer(keeping, platform.tracer);

          yield* FiberMap.run(fibers, agentId, Effect.provideContext(traced, context));

          return mirror;
        }),
      );

    const archivedRemoved = Effect.suspend(() =>
      Effect.forEach(
        [...mirrors.keys()].filter((agentId) => agentListed(agentId)?.archivedAt !== undefined),
        (agentId) =>
          FiberMap.run(fibers, agentId, Effect.provideContext(removed(agentId), context)),
        { discard: true },
      ),
    );

    const checkedLately = (marker: string, now: number) =>
      Effect.map(
        Effect.option(fileSystem.readFileString(marker)),
        (text) =>
          Option.isSome(text) && now - Number(text.value) < Duration.toMillis(LEFTOVERS.EVERY),
      );

    const leftoversChecked = Effect.scoped(
      Effect.gen(function* () {
        yield* Effect.sleep(LEFTOVERS.AFTER);
        const drawings = yield* dependencies.listings;

        if (!listDrawn()) yield* Stream.runHead(Stream.filter(drawings, listDrawn));
        const marker = path.join(platform.folder, LEFTOVERS.MARKER);
        const now = yield* Clock.currentTimeMillis;

        if (yield* checkedLately(marker, now)) return;
        yield* Effect.ignore(fileSystem.writeFileString(marker, String(now)));

        const standing = yield* Effect.orElseSucceed(
          fileSystem.readDirectory(platform.folder),
          () => [],
        );

        for (const agentId of standing) {
          if (Result.isFailure(readId(unparsedWire(agentId)))) continue;

          const listed = agentListed(agentId);

          if (listed?.archivedAt !== undefined) {
            yield* Effect.provideContext(removed(agentId), context);
            continue;
          }

          if (listed !== undefined) continue;
          yield* started(agentId);
          const attempt = yield* FiberMap.get(fibers, agentId);

          if (Option.isSome(attempt)) {
            yield* Effect.timeoutOption(Fiber.await(attempt.value), LEFTOVERS.STEP_WAIT);
          }
        }
      }),
    );

    const methods: MirrorMethods = {
      [GATEWAY_METHOD.MIRRORS_ENSURE]: (params) =>
        Effect.gen(function* () {
          const { agentId } = yield* readParams(
            mirrorEnsureParamsSchema,
            params,
            "ensuring a mirror names the agent",
          );

          const agent = agentListed(agentId);

          if (
            !kernel.runMode.sendsNetwork ||
            agent === undefined ||
            agent.archivedAt !== undefined ||
            agent.machine !== undefined
          ) {
            return yield* Effect.fail(
              new RefusedRefusal({ message: "no cloud agent of this account to mirror" }),
            );
          }

          const mirror = yield* started(agentId);

          const folder = yield* Effect.mapError(
            Deferred.await(mirror.made),
            () => new RefusedRefusal({ message: "the mirror could not be made" }),
          );

          return { folder };
        }),
    };

    const lifetime = Effect.gen(function* () {
      if (!kernel.runMode.sendsNetwork) return;

      const listings = yield* dependencies.listings;
      yield* Effect.forkScoped(Stream.runForEach(listings, () => archivedRemoved));
      yield* Effect.forkScoped(leftoversChecked);
    });

    const reset = starting.withPermit(
      Effect.gen(function* () {
        const ended = [...mirrors.values()];
        mirrors.clear();
        yield* FiberMap.clear(fibers);

        for (const mirror of ended) yield* Deferred.fail(mirror.made, new MirrorGone());
        yield* told;
      }),
    );

    return { methods, lifetime, reset };
  });
}
