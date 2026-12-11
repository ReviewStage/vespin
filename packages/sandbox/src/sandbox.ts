import { Context, Duration, Effect, Schedule, type Scope } from "effect";
import type { WebSocket } from "ws";
import {
  type CommandAsk,
  type CommandExit,
  type CommandRun,
  type CreatedSandbox,
  type DetachedCommandAsk,
  type InteractiveShell,
  type ListedSandbox,
  type OpenedSandbox,
  SANDBOX_STATUS,
  type SandboxCreate,
  type SandboxError,
  type SandboxFile,
  type SandboxGetOrCreate,
  type SandboxRoute,
  type SandboxRunning,
  type SandboxSession,
  type SandboxTarget,
  type SnapshotsKept,
  UP_STATUSES,
} from "./vocabulary.js";

export interface SandboxService {
  readonly provider: string;
  readonly listTagged: (
    tag: string,
    value: string,
  ) => Effect.Effect<readonly ListedSandbox[], SandboxError>;
  readonly sessionsOf: (name: string) => Effect.Effect<readonly SandboxSession[], SandboxError>;
  readonly get: (name: string) => Effect.Effect<ListedSandbox | undefined, SandboxError>;
  readonly driveStands: (name: string) => Effect.Effect<boolean, SandboxError>;
  readonly ownDriveStands: (sandboxName: string) => Effect.Effect<boolean, SandboxError>;
  readonly resume: (name: string) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly create: (ask: SandboxCreate) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly getOrCreate: (
    ask: SandboxGetOrCreate,
    onCreate?: (created: CreatedSandbox) => Promise<void>,
  ) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly delete: (name: string, keeping?: SnapshotsKept) => Effect.Effect<void, SandboxError>;
  readonly deleteDrive: (name: string) => Effect.Effect<void, SandboxError>;
  readonly stop: (target: SandboxTarget) => Effect.Effect<void, SandboxError>;
  readonly updateTags: (
    name: string,
    tags: Readonly<Record<string, string>>,
  ) => Effect.Effect<void, SandboxError>;
  readonly updatePorts: (
    name: string,
    ports: readonly number[],
  ) => Effect.Effect<readonly SandboxRoute[], SandboxError>;
  readonly run: (target: SandboxTarget, ask: CommandAsk) => Effect.Effect<CommandRun, SandboxError>;
  readonly start: (
    target: SandboxTarget,
    ask: DetachedCommandAsk,
  ) => Effect.Effect<string, SandboxError>;
  readonly commandExit: (
    target: SandboxTarget,
    commandId: string,
    within?: Duration.Duration,
  ) => Effect.Effect<CommandExit, SandboxError>;
  readonly commandStderrTail: (
    target: SandboxTarget,
    commandId: string,
    secrets?: readonly string[],
  ) => Effect.Effect<string | undefined, SandboxError>;
  readonly kill: (target: SandboxTarget, commandId: string) => Effect.Effect<void, SandboxError>;
  readonly writeFiles: (
    target: SandboxTarget,
    files: readonly SandboxFile[],
  ) => Effect.Effect<void, SandboxError>;
  readonly openInteractive: (
    target: SandboxTarget,
  ) => Effect.Effect<InteractiveShell, SandboxError>;
  readonly connectPty: (
    shell: InteractiveShell,
  ) => Effect.Effect<WebSocket, SandboxError, Scope.Scope>;
  readonly snapshot: (
    target: SandboxTarget,
    expiresAfter: Duration.Duration,
  ) => Effect.Effect<string, SandboxError>;
  readonly deleteSnapshot: (snapshotId: string) => Effect.Effect<void, SandboxError>;
  readonly touch: (name: string, bound?: TouchBound) => Effect.Effect<boolean, SandboxError>;
}

export interface TouchBound {
  readonly until?: number;
  readonly endingWithin?: number;
}

export class Sandbox extends Context.Service<Sandbox, SandboxService>()("@repo/sandbox/Sandbox") {}

export const EndedSessionsOnDelete = Context.Reference<
  (sessions: readonly SandboxSession[]) => Effect.Effect<void>
>("@repo/sandbox/EndedSessionsOnDelete", { defaultValue: () => () => Effect.void });

export const SANDBOX_LEASE_TTL = Duration.minutes(5);

export const SANDBOX_PUT_AWAY_GRACE = Duration.minutes(5);

export const SANDBOX_STOP_AFTER = Duration.sum(SANDBOX_LEASE_TTL, SANDBOX_PUT_AWAY_GRACE);

export const SANDBOX_TOUCH_EVERY = Duration.minutes(1);

const RESUME_WAIT = { POLL: Duration.seconds(1) } as const;

function loggedIfUnconfirmed<R>(
  touch: Effect.Effect<void, SandboxError, R>,
): Effect.Effect<void, never, R> {
  return Effect.catch(touch, (failure) =>
    Effect.logWarning(`a sandbox was not touched: ${failure.message}`),
  );
}

function sameSandbox(one: ListedSandbox, other: ListedSandbox): boolean {
  return one.createdAt === other.createdAt && one.running === other.running;
}

export const deletedIfStill = (read: ListedSandbox) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const now = yield* sandbox.get(read.name);

    if (now === undefined) return true;

    if (!sameSandbox(now, read)) return false;
    yield* sandbox.delete(read.name);

    return true;
  });

export const touchSandbox = (name: string, until?: number): Effect.Effect<void, never, Sandbox> =>
  loggedIfUnconfirmed(
    Effect.flatMap(Sandbox, (sandbox) =>
      Effect.asVoid(sandbox.touch(name, until === undefined ? undefined : { until })),
    ),
  );

export const touchedWhileOpen = (
  touch: Effect.Effect<void, SandboxError>,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.asVoid(
    Effect.forkScoped(
      Effect.repeat(loggedIfUnconfirmed(touch), { schedule: Schedule.spaced(SANDBOX_TOUCH_EVERY) }),
    ),
  );

export const deletedFilledDrive = (fill: { readonly name: string; readonly drive: string }) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const found = yield* sandbox.get(fill.name);

    if (found?.running !== undefined && UP_STATUSES.has(found.status)) {
      yield* sandbox.stop({ name: fill.name, running: found.running });
    }

    yield* sandbox.delete(fill.name);
    yield* sandbox.deleteDrive(fill.drive);
  }).pipe(Effect.withSpan("web/deleteFilledDrive"));

export const resumedRunning = (name: string) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const resumed = yield* sandbox.resume(name);

    const running = yield* sandbox.get(name).pipe(
      Effect.map((found) => (found?.status === SANDBOX_STATUS.RUNNING ? found.running : undefined)),
      Effect.repeat({
        schedule: Schedule.spaced(RESUME_WAIT.POLL),
        until: (found) => found !== undefined,
      }),
    );

    return { name: resumed.name, running: running ?? resumed.running } satisfies SandboxRunning;
  });
