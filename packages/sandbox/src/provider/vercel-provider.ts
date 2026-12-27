import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  APIError,
  type Command,
  type Session,
  StreamError,
  Sandbox as VercelSandbox,
} from "@vercel/sandbox";
import { Clock, Duration, Effect, Predicate, Redacted } from "effect";
import { commandLine } from "../command-line.js";
import {
  createRefusal,
  fileRefusal,
  type ProviderRefusal,
  REFUSAL,
  refused,
  sandboxRefusal,
} from "../refusal.js";
import { BeforeSandboxDelete, SANDBOX_STOP_AFTER } from "../sandbox.js";
import { causeDetail, neutralOf, Refused, SANDBOX_CALL_SPAN } from "../sandbox-call.js";
import {
  type CommandAsk,
  type CommandRun,
  type ListedSandbox,
  type OpenedSandbox,
  SANDBOX_CALL,
  SANDBOX_ROUTED_PORT,
  SANDBOX_STATUS,
  type SandboxCall,
  type SandboxCreate,
  type SandboxError,
  type SandboxStatus,
  type SandboxTarget,
  sandboxNameOf,
  UP_STATUSES,
} from "../vocabulary.js";
import type { SandboxProvider } from "./sandbox-provider.js";

const STATUS_OF_VERCEL = {
  pending: SANDBOX_STATUS.RUNNING,
  running: SANDBOX_STATUS.RUNNING,
  stopping: SANDBOX_STATUS.STOPPED,
  snapshotting: SANDBOX_STATUS.STOPPED,
  stopped: SANDBOX_STATUS.STOPPED,
  failed: SANDBOX_STATUS.FAILED,
  aborted: SANDBOX_STATUS.FAILED,
} as const satisfies Record<VercelSandbox["status"], SandboxStatus>;

const CREDENTIAL_MISSING: ReadonlySet<string> = new Set([
  "VercelOidcContextError",
  "LocalOidcContextError",
]);

const STREAM_REFUSAL: ReadonlyMap<string, ProviderRefusal> = new Map([
  ["sandbox_stopped", refused(REFUSAL.GONE)],
  ["sandbox_stopping", refused(REFUSAL.ENDING)],
  ["sandbox_snapshotting", refused(REFUSAL.ENDING)],
]);

const GONE_STATUS = 410;

const SNAPSHOT_SAID = /snapshot/iu;

const SESSION = {
  LONGEST: Duration.hours(24),
  LEAST_EXTENSION: Duration.seconds(30),
  HELD: 256,
} as const;

const KEEP_LAST_SNAPSHOTS = {
  count: 1,
  expiration: Duration.toMillis(Duration.days(8)),
  deleteEvicted: true,
} as const;

const SNAPSHOT = {
  CREATED: "created",
  AUTOMATIC: "automatic",
  RETENTION: Duration.days(30),
} as const;

const BOUND = {
  GET: Duration.seconds(8),
  FILES: Duration.minutes(3),
  RUN: Duration.seconds(60),
  RUN_BACKSTOP: Duration.minutes(1),
  KILL: Duration.seconds(10),
} as const;

const BOUND_PASSED: CommandRun = {
  exitCode: 124,
  stdout: "",
  stderr: "the command outlasted its bound",
};

interface VercelCredentials {
  readonly token: Redacted.Redacted<string>;
  readonly teamId: string;
  readonly projectId: string;
}

export interface VercelProviderConfig {
  readonly credentials?: VercelCredentials;
  readonly fetch?: typeof globalThis.fetch;
}

function vercelRefusal(
  cause: unknown,
  read: (cause: unknown) => ProviderRefusal = sandboxRefusal,
): ProviderRefusal {
  if (cause instanceof Error && CREDENTIAL_MISSING.has(cause.name)) {
    return refused(REFUSAL.CREDENTIAL);
  }

  const streamed = cause instanceof StreamError ? STREAM_REFUSAL.get(cause.code) : undefined;

  return streamed ?? read(cause);
}

function vercelCreateRefusal(cause: unknown): ProviderRefusal {
  const isSnapshotGone =
    cause instanceof APIError &&
    cause.response.status === GONE_STATUS &&
    SNAPSHOT_SAID.test(`${cause.text ?? ""} ${cause.message}`);

  return isSnapshotGone ? refused(REFUSAL.SNAPSHOT_GONE) : vercelRefusal(cause, createRefusal);
}

const vercelFileRefusal = (cause: unknown) => vercelRefusal(cause, fileRefusal);

function called<A>(
  call: SandboxCall,
  run: (signal: AbortSignal) => Promise<A>,
  refusalOf: (cause: unknown) => ProviderRefusal = vercelRefusal,
): Effect.Effect<A, Refused> {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => new Refused({ call, refusal: refusalOf(cause), detail: causeDetail(cause) }),
  }).pipe(Effect.withSpan(SANDBOX_CALL_SPAN[call]));
}

function gone(call: SandboxCall): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.GONE) });
}

function unavailable(call: SandboxCall, detail: string, retryable = false): Refused {
  return new Refused({ call, refusal: refused(REFUSAL.UNAVAILABLE, retryable), detail });
}

function isGone({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.GONE;
}

function isOver({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.GONE || refusal.code === REFUSAL.ENDING;
}

function isUnresumable({ refusal }: Refused): boolean {
  return refusal.code === REFUSAL.GONE || refusal.code === REFUSAL.SNAPSHOT_GONE;
}

function within<A>(call: SandboxCall, bound: Duration.Duration, retryable: boolean) {
  return (effect: Effect.Effect<A, Refused>) =>
    Effect.timeoutOrElse(effect, {
      duration: bound,
      orElse: () =>
        Effect.fail(
          unavailable(call, `Vercel gave no answer within ${Duration.format(bound)}`, retryable),
        ),
    });
}

const neutral = <A>(effect: Effect.Effect<A, Refused>): Effect.Effect<A, SandboxError> =>
  Effect.mapError(effect, (failure) => neutralOf(failure, SANDBOX_PROVIDER.VERCEL));

function statusOf(box: VercelSandbox): SandboxStatus {
  return STATUS_OF_VERCEL[box.status];
}

function isUp(box: VercelSandbox): boolean {
  return UP_STATUSES.has(statusOf(box));
}

function startedAtOf(session: Session): number {
  return (session.startedAt ?? session.createdAt).getTime();
}

function openedOf(box: VercelSandbox): OpenedSandbox {
  const session = box.currentSession();

  return {
    name: box.name,
    status: statusOf(box),
    running: session.sessionId,
    createdAt: box.createdAt.getTime(),
    endsBy: startedAtOf(session) + Duration.toMillis(SESSION.LONGEST),
    vcpus: box.vcpus ?? session.vcpus,
  };
}

function listedOf(box: VercelSandbox): ListedSandbox {
  const { running, ...described } = openedOf(box);

  return isUp(box) ? { ...described, running } : described;
}

function createParams(ask: SandboxCreate) {
  return {
    name: ask.label,
    persistent: true,
    keepLastSnapshots: KEEP_LAST_SNAPSHOTS,
    ports: [SANDBOX_ROUTED_PORT],
    timeout: Duration.toMillis(ask.lifetime ?? SANDBOX_STOP_AFTER),
    env: { ...ask.env },
    tags: { ...ask.tags },
    ...(ask.vcpus === undefined ? undefined : { resources: { vcpus: ask.vcpus } }),
    ...(ask.volumes === undefined
      ? undefined
      : {
          mounts: Object.fromEntries(
            ask.volumes.map(({ volume, at }) => [
              at,
              { drive: volume, mode: "read-write" as const },
            ]),
          ),
        }),
  };
}

async function firstBytes(
  stream: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let read = 0;

  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    chunks.push(bytes);
    read += bytes.byteLength;

    if (read >= maxBytes) break;
  }

  return new Uint8Array(Buffer.concat(chunks).subarray(0, maxBytes));
}

function ranOn(session: Session, ask: CommandAsk): Effect.Effect<CommandRun, Refused> {
  return Effect.suspend(() => {
    const bound = ask.within ?? BOUND.RUN;
    let command: Command | undefined;

    const killed = Effect.suspend(() => {
      const running = command;

      return running === undefined
        ? Effect.void
        : called(SANDBOX_CALL.KILL, (abortSignal) => running.kill("SIGKILL", { abortSignal })).pipe(
            Effect.timeout(BOUND.KILL),
            Effect.ignore,
          );
    });

    return called(SANDBOX_CALL.CMD, async (signal) => {
      const finished = await session.runCommand({
        cmd: "sh",
        args: ["-c", commandLine([ask.command, ...ask.args])],
        ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
        ...(ask.env === undefined ? undefined : { env: { ...ask.env } }),
        timeoutMs: Math.ceil(Duration.toMillis(Duration.sum(bound, BOUND.RUN_BACKSTOP))),
        signal,
        onStart: (started) => {
          command = started;
        },
      });

      return {
        exitCode: finished.exitCode,
        stdout: await finished.stdout(),
        stderr: await finished.stderr(),
      };
    }).pipe(
      Effect.onInterrupt(() => killed),
      Effect.timeoutOrElse({ duration: bound, orElse: () => Effect.succeed(BOUND_PASSED) }),
    );
  });
}

export function vercelProvider(config: VercelProviderConfig = {}): SandboxProvider {
  const sessions = new Map<string, Session>();

  const access = {
    ...(config.credentials === undefined
      ? undefined
      : { ...config.credentials, token: Redacted.value(config.credentials.token) }),
    ...(config.fetch === undefined ? undefined : { fetch: config.fetch }),
  };

  const held = (box: VercelSandbox): VercelSandbox => {
    const session = box.currentSession();
    sessions.delete(session.sessionId);

    if (isUp(box)) sessions.set(session.sessionId, session);

    if (sessions.size > SESSION.HELD) {
      const [oldest] = sessions.keys();

      if (oldest !== undefined) sessions.delete(oldest);
    }

    return box;
  };

  const looked = (call: SandboxCall, name: string, resume = false) =>
    called(call, (signal) => VercelSandbox.get({ ...access, name, resume, signal })).pipe(
      Effect.map(held),
    );

  const found = (call: SandboxCall, name: string) =>
    looked(call, name).pipe(Effect.catchIf(isGone, () => Effect.succeed(undefined)));

  const reached = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const box = yield* looked(call, sandboxNameOf(target));

      const isSame =
        Predicate.isString(target) || target.running === box.currentSession().sessionId;

      return isUp(box) && isSame ? box : yield* gone(call);
    });

  const sessionOf = (call: SandboxCall, target: SandboxTarget) =>
    Effect.suspend(() => {
      const session = Predicate.isString(target) ? undefined : sessions.get(target.running);

      return session === undefined
        ? Effect.map(reached(call, target), (box) => box.currentSession())
        : Effect.succeed(session);
    });

  const leased = (box: VercelSandbox) =>
    Effect.gen(function* () {
      const session = box.currentSession();
      const now = yield* Clock.currentTimeMillis;
      const startedAt = startedAtOf(session);

      const until = Math.min(
        now + Duration.toMillis(SANDBOX_STOP_AFTER),
        startedAt + Duration.toMillis(SESSION.LONGEST),
      );

      const extension = until - (startedAt + session.timeout);

      if (extension <= Duration.toMillis(SESSION.LEAST_EXTENSION)) return;

      yield* called(SANDBOX_CALL.RESUME, (signal) => session.extendTimeout(extension, { signal }));
    });

  const started = (name: string) =>
    Effect.gen(function* () {
      const box = yield* found(SANDBOX_CALL.RESUME, name);

      if (box === undefined || statusOf(box) === SANDBOX_STATUS.FAILED) return undefined;

      const isLeased =
        isUp(box) &&
        (yield* leased(box).pipe(
          Effect.as(true),
          Effect.catchIf(isOver, () => Effect.succeed(false)),
        ));

      if (isLeased) return openedOf(box);

      const resumed = yield* looked(SANDBOX_CALL.RESUME, name, true).pipe(
        Effect.catchIf(isUnresumable, () => Effect.succeed(undefined)),
      );

      return resumed === undefined ? undefined : openedOf(resumed);
    });

  const destroyed = (name: string) =>
    Effect.gen(function* () {
      const before = yield* BeforeSandboxDelete;
      yield* before({ name, provider: SANDBOX_PROVIDER.VERCEL });
      const box = yield* found(SANDBOX_CALL.DELETE, name);

      if (box === undefined) return;

      if (isUp(box)) {
        yield* called(SANDBOX_CALL.DELETE, (signal) => box.stop({ signal })).pipe(
          Effect.catchIf(isOver, () => Effect.void),
        );
      }

      sessions.delete(box.currentSession().sessionId);

      yield* called(SANDBOX_CALL.DELETE, async (signal) => {
        const snapshots = await (await box.listSnapshots({ signal })).toArray();

        const hasSaved = snapshots.some(
          ({ status, creationMethod }) =>
            status === SNAPSHOT.CREATED && creationMethod !== SNAPSHOT.AUTOMATIC,
        );

        await box.delete({ deleteOrphanSnapshots: !hasSaved, signal });
      }).pipe(Effect.catchIf(isGone, () => Effect.void));
    });

  return {
    name: SANDBOX_PROVIDER.VERCEL,
    create: (ask) =>
      neutral(
        called(
          SANDBOX_CALL.CREATE,
          (signal) => {
            const params = { ...access, ...createParams(ask), signal };

            return "snapshotId" in ask.from
              ? VercelSandbox.create({
                  ...params,
                  source: { type: "snapshot", snapshotId: ask.from.snapshotId },
                })
              : VercelSandbox.create(params);
          },
          vercelCreateRefusal,
        ).pipe(Effect.map((box) => openedOf(held(box)))),
      ),
    find: (name) =>
      neutral(
        found(SANDBOX_CALL.GET, name).pipe(
          within(SANDBOX_CALL.GET, BOUND.GET, true),
          Effect.map((box) => (box === undefined ? undefined : listedOf(box))),
        ),
      ),
    start: (name) => neutral(started(name)),
    stop: (target) =>
      neutral(
        Effect.flatMap(reached(SANDBOX_CALL.PAUSE, target), (box) =>
          called(SANDBOX_CALL.PAUSE, (signal) => box.stop({ signal })),
        ).pipe(Effect.asVoid),
      ),
    destroy: (name) => neutral(destroyed(name)),
    run: (target, ask) =>
      neutral(
        Effect.flatMap(sessionOf(SANDBOX_CALL.CMD, target), (session) => ranOn(session, ask)),
      ),
    writeFiles: (target, files) =>
      neutral(
        Effect.flatMap(sessionOf(SANDBOX_CALL.FS_WRITE, target), (session) =>
          called(
            SANDBOX_CALL.FS_WRITE,
            (signal) =>
              session.writeFiles(
                files.map(({ path, contents, mode }) => ({ path, content: contents, mode })),
                { signal },
              ),
            vercelFileRefusal,
          ),
        ).pipe(within(SANDBOX_CALL.FS_WRITE, BOUND.FILES, false)),
      ),
    readFile: (target, path, maxBytes) =>
      neutral(
        Effect.gen(function* () {
          const session = yield* sessionOf(SANDBOX_CALL.FS_READ, target);

          const bytes = yield* called(
            SANDBOX_CALL.FS_READ,
            async (signal) => {
              const stream = await session.readFile({ path }, { signal });

              return stream === null ? undefined : firstBytes(stream, maxBytes);
            },
            vercelFileRefusal,
          );

          if (bytes === undefined) yield* reached(SANDBOX_CALL.FS_READ, target);

          return bytes;
        }).pipe(within(SANDBOX_CALL.FS_READ, BOUND.FILES, false)),
      ),
    openPort: (target, port) =>
      neutral(
        Effect.flatMap(reached(SANDBOX_CALL.ROUTE, target), (box) =>
          called(SANDBOX_CALL.ROUTE, async () => ({
            port,
            url: box.domain(port),
            token: undefined,
          })),
        ),
      ),
    snapshot: (target) =>
      neutral(
        Effect.gen(function* () {
          const box = yield* reached(SANDBOX_CALL.SNAPSHOT, target);

          const taken = yield* called(SANDBOX_CALL.SNAPSHOT, (signal) =>
            box.currentSession().snapshot({
              expiration: Duration.toMillis(SNAPSHOT.RETENTION),
              signal,
            }),
          );

          if (taken.status !== SNAPSHOT.CREATED) {
            return yield* unavailable(SANDBOX_CALL.SNAPSHOT, "the snapshot was never created");
          }

          return { id: taken.snapshotId, expiresAt: taken.expiresAt };
        }),
      ),
  };
}
