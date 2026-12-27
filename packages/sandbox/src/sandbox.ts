import type { SandboxVcpus } from "@repo/wire";
import { Context, Duration, Effect, Schedule, type Scope } from "effect";
import type {
  CommandAsk,
  CommandExit,
  CommandInput,
  CommandRun,
  DetachedCommandAsk,
  ListedSandbox,
  OpenedSandbox,
  PutAway,
  SandboxCapabilities,
  SandboxCreate,
  SandboxError,
  SandboxFile,
  SandboxGetOrCreate,
  SandboxGitCredential,
  SandboxGotOrCreated,
  SandboxIds,
  SandboxPortAuth,
  SandboxRoute,
  SandboxSnapshot,
  SandboxTarget,
  SandboxUnsupported,
  SnapshotProgress,
  SnapshotTaking,
} from "./vocabulary.js";

export interface SandboxService {
  readonly provider: string;
  readonly namespace: string;
  readonly ids: SandboxIds;
  readonly defaultVcpus: SandboxVcpus;
  readonly untouchedLifetime: Duration.Duration | undefined;
  readonly snapshotRetention: Duration.Duration | undefined;
  readonly pausedSavedAfter: Duration.Duration | undefined;
  readonly capabilities: SandboxCapabilities;
  readonly portAuth: SandboxPortAuth;
  readonly gitCredential: SandboxGitCredential;
  readonly putAway: Effect.Effect<PutAway, SandboxUnsupported>;
  readonly get: (name: string) => Effect.Effect<ListedSandbox | undefined, SandboxError>;
  readonly create: (ask: SandboxCreate) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly getOrCreate: (
    ask: SandboxGetOrCreate,
  ) => Effect.Effect<SandboxGotOrCreated, SandboxError>;
  readonly resume: (name: string) => Effect.Effect<OpenedSandbox | undefined, SandboxError>;
  readonly delete: (name: string) => Effect.Effect<void, SandboxError>;
  readonly pause: (target: SandboxTarget) => Effect.Effect<void, SandboxError>;
  readonly route: (
    target: SandboxTarget,
    port: number,
  ) => Effect.Effect<SandboxRoute, SandboxError>;
  readonly run: (target: SandboxTarget, ask: CommandAsk) => Effect.Effect<CommandRun, SandboxError>;
  readonly start: (
    target: SandboxTarget,
    ask: DetachedCommandAsk,
  ) => Effect.Effect<string, SandboxError>;
  readonly commandInput: (
    target: SandboxTarget,
    commandId: string,
    input: CommandInput,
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
  readonly stageFiles: (
    target: SandboxTarget,
    files: readonly SandboxFile[],
  ) => Effect.Effect<string, SandboxError>;
  readonly readFile: (
    target: SandboxTarget,
    path: string,
    maxBytes: number,
  ) => Effect.Effect<Uint8Array | undefined, SandboxError>;
  readonly snapshot: (target: SandboxTarget) => Effect.Effect<SandboxSnapshot, SandboxError>;
  readonly snapshotSource: (target: SandboxTarget) => Effect.Effect<string, SandboxError>;
  readonly snapshotStarted: (
    target: SandboxTarget,
    source: string,
  ) => Effect.Effect<SandboxSnapshot, SandboxError>;
  readonly snapshotProgress: (
    name: string,
    taking: SnapshotTaking,
  ) => Effect.Effect<SnapshotProgress, SandboxError>;
  readonly deleteSnapshot: (snapshotId: string) => Effect.Effect<void, SandboxError>;
  readonly volumeStands: (name: string) => Effect.Effect<boolean, SandboxError>;
  readonly deleteVolume: (name: string) => Effect.Effect<void, SandboxError>;
  readonly volumeNames: Effect.Effect<readonly string[], SandboxError>;
  readonly touch: (name: string, bound?: TouchBound) => Effect.Effect<boolean, SandboxError>;
}

export interface TouchBound {
  readonly until?: number;
  readonly endingWithin?: number;
}

export class Sandbox extends Context.Service<Sandbox, SandboxService>()("@repo/sandbox/Sandbox") {}

export interface SandboxDeleting {
  readonly name: string;
  readonly provider: string;
}

export const BeforeSandboxDelete = Context.Reference<
  (deleting: SandboxDeleting) => Effect.Effect<void>
>("@repo/sandbox/BeforeSandboxDelete", { defaultValue: () => () => Effect.void });

export const SANDBOX_LEASE_TTL = Duration.seconds(60);

export const SANDBOX_STOP_AFTER = Duration.minutes(10);

export const SANDBOX_PUT_AWAY_GRACE = Duration.subtract(SANDBOX_STOP_AFTER, SANDBOX_LEASE_TTL);

export const SANDBOX_TOUCH_EVERY = Duration.minutes(1);

function loggedIfUnconfirmed<R>(
  touch: Effect.Effect<void, SandboxError, R>,
): Effect.Effect<void, never, R> {
  return Effect.catch(touch, (failure) =>
    Effect.logWarning(`a sandbox was not touched: ${failure.message}`),
  );
}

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
