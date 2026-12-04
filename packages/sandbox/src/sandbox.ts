import { Context, Duration, Effect, Option, Schedule, type Scope } from "effect";
import type { WebSocket } from "ws";
import {
  type CommandAsk,
  type CommandExit,
  type CommandRun,
  type CreatedSandbox,
  type DetachedCommandAsk,
  type InteractiveShell,
  type ListedSandbox,
  type NetworkPolicy,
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
  type SandboxUser,
  UP_STATUSES,
} from "./vocabulary.js";

export interface SandboxService {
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
  readonly delete: (name: string) => Effect.Effect<void, SandboxError>;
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
  readonly writeStdin: (
    target: SandboxTarget,
    commandId: string,
    text: string,
  ) => Effect.Effect<void, SandboxError>;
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
  readonly updateNetworkPolicy: (
    target: SandboxTarget,
    policy: NetworkPolicy,
  ) => Effect.Effect<void, SandboxError>;
  readonly snapshot: (
    target: SandboxTarget,
    expiresAfter: Duration.Duration,
  ) => Effect.Effect<string, SandboxError>;
  readonly touch: (name: string, bound?: TouchBound) => Effect.Effect<boolean, SandboxError>;
}

/**
 * How far a touch keeps a running session up: `SANDBOX_IDLE` from now, or on to `until` where that
 * is later, and only where the session would end within `endingWithin` ms, where named. A touch
 * never pulls a session's end in, and answers whether it pushed it on.
 */
export interface TouchBound {
  readonly until?: number;
  readonly endingWithin?: number;
}

export class Sandbox extends Context.Service<Sandbox, SandboxService>()("@repo/sandbox/Sandbox") {}

export const EndedSessionsOnDelete = Context.Reference<
  (sessions: readonly SandboxSession[]) => Effect.Effect<void>
>("@repo/sandbox/EndedSessionsOnDelete", { defaultValue: () => () => Effect.void });

export const SANDBOX_IDLE = Duration.minutes(5);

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

export interface DriveFill {
  readonly name: string;
  readonly drive: string;
  readonly at: string;
  readonly image: string;
  readonly vcpus?: number;
  readonly tags?: Readonly<Record<string, string>>;
  readonly user?: SandboxUser;
}

export const filledDrive = <E, R>(
  ask: DriveFill,
  steps: (running: SandboxRunning) => Effect.Effect<void, E, R>,
) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;

    const created = yield* sandbox
      .create({
        name: ask.name,
        from: { image: ask.image },
        drive: { fill: ask.drive, at: ask.at },
        tags: ask.tags ?? {},
        ...(ask.vcpus === undefined ? undefined : { vcpus: ask.vcpus }),
        ...(ask.user === undefined ? undefined : { user: ask.user }),
        env: {},
      })
      .pipe(
        Effect.map(Option.some),
        Effect.catchTag("SandboxNameTaken", () => Effect.succeed(Option.none<OpenedSandbox>())),
      );

    if (Option.isNone(created)) return false;
    const running = { name: ask.name, running: created.value.running };
    yield* Effect.gen(function* () {
      yield* touchSandbox(ask.name).pipe(
        Effect.delay(SANDBOX_TOUCH_EVERY),
        Effect.forever,
        Effect.forkScoped,
      );
      yield* steps(running);
    }).pipe(
      Effect.scoped,
      Effect.tapError(() => Effect.ignore(sandbox.stop(running))),
    );
    yield* sandbox.stop(running);
    yield* sandbox.delete(ask.name);

    return true;
  }).pipe(Effect.withSpan("web/fillDrive"));

export const deletedFilledDrive = (fill: Pick<DriveFill, "name" | "drive">) =>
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
