import { createHash, randomUUID } from "node:crypto";
import type { StoreFailure } from "@repo/database/core/query";
import {
  baseDriveWorkspaceOfInstallation,
  workspaceDriveOwner,
} from "@repo/database/models/base-drive-repositories";
import { hostAgentOf, hostMachineOf } from "@repo/database/models/host-sandboxes";
import {
  type HostWorkspaceSeed,
  type HostWorkspaceSeedKey,
  hostWorkspaceSeed,
  hostWorkspaceSeedFailures,
  hostWorkspaceSeedKeyOfMac,
  hostWorkspaceSeedKeysOfWorkspace,
  recordHostWorkspaceSeedFailures,
  recordHostWorkspaceSeedImage,
  recordHostWorkspaceSeedLost,
  recordHostWorkspaceSeedPublished,
} from "@repo/database/models/host-workspace-seeds";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { SANDBOX_SEED } from "@repo/features/sandbox-request-wire";
import {
  isHostAway,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  touchedWhileOpen,
  UP_STATUSES,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Clock, Context, DateTime, Duration, Effect, Option } from "effect";
import { GitHubApp } from "../github/github-app.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { seedCredentials } from "./box-git-env.js";
import { HostSandbox } from "./machine/host-sandbox.js";
import { handoverWarned, WORKSPACE_TO_AGENT } from "./machine/sandbox-checkout.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  type CopyPace,
  type CopyProgress,
  copiesCleared,
  copiesStarted,
  copyCredentialsWritten,
  copyPaced,
  copyPaceFrom,
  copyProgress,
  copyStalled,
  prunedFolders,
  type RepositoryCopy,
} from "./repository-copies.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import {
  type ConnectedRepository,
  connectedRepositories,
  credentialsOf,
  WORKSPACE_DRIVE,
  workspaceDriveBuildStarted,
  workspaceFolderOf,
} from "./workspace-drive.js";

const HOST_SEED = {
  BUILDER_PREFIX: "vespin-seed-build-",
  BASE_PREFIX: "ws-",
  GENERATION: "-g",
  KEPT_GENERATIONS: 3,
  RENEW_AFTER: Duration.minutes(45),
  ROUND_LIMIT: Duration.hours(6),
  OPEN_LIMIT: Duration.subtract(
    Duration.seconds(FUNCTION_DURATION_LIMIT_SECONDS),
    Duration.minutes(2),
  ),
} as const;

const NOTHING_HELD: readonly string[] = [];

const heldIn = (seed: Option.Option<HostWorkspaceSeed>) =>
  Option.match(seed, {
    onNone: () => NOTHING_HELD,
    onSome: (each) => each.repositories,
  });

const SEED_FAILURE = {
  DIED: "the copy stopped before it copied the repository",
  OVERRAN: "the copy ran past six hours before it copied the repository",
  STALLED: "the copy stopped making progress before it copied the repository",
  UNREPORTED: "the copy finished without saying how the repository went",
  UNSAID: "git said nothing",
} as const;

function unfinishedFailure(
  state: CopyProgress["state"],
  overran: boolean,
  stalled: boolean,
): string {
  if (state === COPY_STATE.DONE) return SEED_FAILURE.UNREPORTED;

  if (overran) return SEED_FAILURE.OVERRAN;

  return stalled ? SEED_FAILURE.STALLED : SEED_FAILURE.DIED;
}

export interface SeedBuilder extends HostWorkspaceSeedKey {
  readonly name: string;
  readonly running: string;
  readonly mark: string;
  readonly generation: number;
  readonly imageDigest: string;
  readonly held: readonly string[];
  readonly missing: readonly ConnectedRepository[];
  readonly pruned: boolean;
}

interface SeedCopy extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

export interface SeedRound {
  readonly run: string;
  readonly copies: readonly SeedCopy[];
  readonly startedAt: number;
  readonly credentialsAt: number;
  readonly pace?: CopyPace;
  readonly landed: readonly string[];
  readonly settled: readonly string[];
  readonly done: boolean;
  readonly unfinished: boolean;
}

function digestOf(key: HostWorkspaceSeedKey): string {
  return createHash("sha256")
    .update(key.organizationId)
    .update("\0")
    .update(key.deviceId)
    .update("\0")
    .update(key.userId)
    .digest("hex")
    .slice(0, 32);
}

export function seedBuilderName(key: HostWorkspaceSeedKey): string {
  return `${HOST_SEED.BUILDER_PREFIX}${digestOf(key)}`;
}

function seedBaseName(key: HostWorkspaceSeedKey, generation: number): string {
  return `${HOST_SEED.BASE_PREFIX}${digestOf(key)}${HOST_SEED.GENERATION}${generation}${SANDBOX_SEED.BASE_SUFFIX}`;
}

function cloneUrl(fullName: string): string {
  return `https://github.com/${fullName}.git`;
}

const runningOf = (builder: SeedBuilder): SandboxRunning => ({
  name: builder.name,
  running: builder.running,
});

const keptUp = (builder: SeedBuilder) =>
  Effect.flatMap(HostSandbox, (api) => {
    const touch = Effect.asVoid(api.touch(builder.name));

    return Effect.andThen(touch, touchedWhileOpen(touch));
  });

const connectedOf = (organizationId: string) =>
  Effect.gen(function* () {
    const owner = yield* workspaceDriveOwner(organizationId);

    if (Option.isNone(owner)) return [];

    return yield* connectedRepositories(owner.value);
  });

const failuresRecorded = (
  key: HostWorkspaceSeedKey,
  failures: readonly { readonly repository: string; readonly failure: string }[],
) =>
  Effect.gen(function* () {
    if (failures.length === 0) return;
    yield* recordHostWorkspaceSeedFailures(key, failures, yield* DateTime.nowAsDate);
    yield* Effect.logWarning(`a Mac's workspace seed misses ${failures.length} repositories`);
  });

const prunedIn = (api: SandboxService, place: SandboxRunning, folders: readonly string[]) =>
  Effect.gen(function* () {
    if (folders.length === 0) return;

    const ran = yield* api.run(place, {
      ...prunedFolders(folders),
      cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.SEED,
    });

    if (ran.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the seed's pruned folders were not removed",
      });
    }
  });

const builderDeleted = (key: HostWorkspaceSeedKey) =>
  Effect.flatMap(HostSandbox, (host) =>
    host.seedBuilderDeleted({
      name: seedBuilderName(key),
      userId: key.userId,
      deviceId: key.deviceId,
    }),
  );

const endedWhenAway = <A, E, R>(
  key: HostWorkspaceSeedKey,
  what: string,
  build: Effect.Effect<A, E, R>,
) =>
  build.pipe(
    Effect.onError(() => Effect.ignore(builderDeleted(key))),
    Effect.catch((failure) => {
      if (!isHostAway(failure)) return Effect.fail(failure);
      const log = failure.hostOffline === true ? Effect.logInfo : Effect.logWarning;

      return log(`a Mac's workspace seed build ended as it ${what}: ${failure.detail}`).pipe(
        Effect.annotateLogs({ deviceId: key.deviceId }),
        Effect.as(null),
      );
    }),
  );

const builderOpened = (key: HostWorkspaceSeedKey, base: string) =>
  Effect.gen(function* () {
    const host = yield* HostSandbox;
    const name = seedBuilderName(key);

    yield* builderDeleted(key);

    const opened = yield* host.seedBuilderOpened({ ...key, name, base });
    const place = { name, running: opened.running } satisfies SandboxRunning;
    const handed = yield* host.run(place, WORKSPACE_TO_AGENT);

    if (handed.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the seed was not handed to the agent's user",
      });
    }

    yield* handoverWarned(handed);

    return place;
  });

const seedBuilderReady = Effect.fnUntraced(function* (key: HostWorkspaceSeedKey) {
  const machine = yield* hostMachineOf(key.userId, key.deviceId);

  if (!Option.exists(machine, (each) => each.seeds)) return null;

  const connected = yield* connectedOf(key.organizationId);
  const api = yield* HostSandbox;
  const pinned = yield* api.pinnedImage;

  if (Option.isNone(pinned)) {
    return yield* new SandboxUnavailable({
      retryable: false,
      detail: "the deployment has no pinned host image",
    });
  }

  const imageDigest = pinned.value;
  const seed = yield* hostWorkspaceSeed(key);
  const held = heldIn(seed);

  const wanted = new Set(connected.map((each) => workspaceFolderOf(each.fullName)));
  const prune = held.filter((folder) => !wanted.has(folder));
  const missing = connected.filter((each) => !held.includes(workspaceFolderOf(each.fullName)));

  const whole = prune.length === 0 && missing.length === 0;

  if (whole && Option.exists(seed, (each) => each.imageDigest === imageDigest)) return null;

  const fromSeed = Option.isSome(seed)
    ? yield* builderOpened(key, seed.value.base).pipe(
        Effect.map((place) => ({ place, held })),
        Effect.catchTag("SandboxGone", () => Effect.succeed(undefined)),
      )
    : undefined;

  const imageRecorded =
    Option.isSome(seed) && fromSeed !== undefined
      ? recordHostWorkspaceSeedImage(key, seed.value.base, imageDigest)
      : Effect.void;

  if (fromSeed !== undefined && whole) {
    yield* builderDeleted(key);
    yield* imageRecorded;
    yield* Effect.logInfo("a Mac's workspace seed took a new image");

    return null;
  }

  const { place, held: standing } = fromSeed ?? {
    place: yield* builderOpened(key, SANDBOX_SEED.EMPTY_BASE),
    held: NOTHING_HELD,
  };

  const pruned = standing.filter((folder) => !wanted.has(folder));
  yield* imageRecorded;
  yield* prunedIn(api, place, pruned);

  yield* Effect.logInfo(
    `a Mac's workspace seed build opened: ${missing.length} repositories to copy, ${pruned.length} pruned`,
  );

  return {
    ...key,
    name: place.name,
    running: place.running,
    mark: randomUUID(),
    generation: Option.match(seed, { onNone: () => 1, onSome: (each) => each.generation + 1 }),
    imageDigest,
    held: standing.filter((folder) => wanted.has(folder)),
    missing: connected.filter((each) => !standing.includes(workspaceFolderOf(each.fullName))),
    pruned: pruned.length > 0 || fromSeed === undefined,
  } satisfies SeedBuilder;
});

export const seedBuildOpened = Effect.fn("web/seedBuildOpened")((key: HostWorkspaceSeedKey) =>
  endedWhenAway(
    key,
    "opened",
    Effect.timeoutOrElse(seedBuilderReady(key), {
      duration: HOST_SEED.OPEN_LIMIT,
      orElse: () =>
        Effect.fail(
          new SandboxUnavailable({
            detail: "the machine did not make the builder in time",
            hostUnanswered: true,
          }),
        ),
    }),
  ),
);

const cloneCredentials = (
  builder: SeedBuilder,
  reached: Effect.Success<ReturnType<typeof credentialsOf>>["reached"],
) =>
  seedCredentials(
    {
      workspaceId: builder.organizationId,
      provider: SANDBOX_PROVIDER.HOST,
      name: builder.name,
      running: builder.running,
    },
    reached.map(({ token }) => ({
      token: token.bearer.token,
      fullName: token.repository.fullName,
      access: token.access,
    })),
  );

export const seedRoundStarted = Effect.fn("web/seedRoundStarted")(function* (builder: SeedBuilder) {
  yield* keptUp(builder);

  if (builder.missing.length === 0) return null;
  const { reached, unreached } = yield* credentialsOf(builder.organizationId, builder.missing);

  yield* failuresRecorded(
    builder,
    unreached.map(({ each, why }) => ({
      repository: workspaceFolderOf(each.fullName),
      failure: why,
    })),
  );

  if (reached.length === 0) return null;

  const copies = reached.map(
    ({ each, token }): SeedCopy => ({
      folder: workspaceFolderOf(token.repository.fullName),
      url: cloneUrl(token.repository.fullName),
      branch: token.repository.defaultBranch,
      fullName: each.fullName,
      member: each.member,
    }),
  );

  yield* copiesStarted(
    yield* HostSandbox,
    runningOf(builder),
    builder.mark,
    copies,
    yield* cloneCredentials(builder, reached),
    COPY_HELD.REFRESH,
    REPOSITORY_SANDBOX_CONTRACT.PATH.SEED,
  );
  const now = (yield* DateTime.nowAsDate).getTime();

  return {
    run: builder.mark,
    copies,
    startedAt: now,
    credentialsAt: now,
    pace: copyPaceFrom(now),
    landed: [],
    settled: [],
    done: false,
    unfinished: false,
  } satisfies SeedRound;
}, Effect.scoped);

export const seedRoundPolled = Effect.fn("web/seedRoundPolled")(function* (
  builder: SeedBuilder,
  round: SeedRound,
) {
  const api = yield* HostSandbox;
  const standing = yield* api.get(builder.name);

  if (
    standing === undefined ||
    !UP_STATUSES.has(standing.status) ||
    standing.running !== builder.running
  ) {
    yield* Effect.logWarning("a Mac's workspace seed builder stopped while it copied");

    return { ...round, done: true, unfinished: true } satisfies SeedRound;
  }

  yield* keptUp(builder);
  const now = (yield* DateTime.nowAsDate).getTime();
  const due = now - round.credentialsAt >= Duration.toMillis(HOST_SEED.RENEW_AFTER);
  const minted = due ? yield* credentialsOf(builder.organizationId, round.copies) : undefined;
  const renewed = minted !== undefined && minted.unreached.length === 0;

  if (minted !== undefined && minted.reached.length > 0) {
    yield* copyCredentialsWritten(
      api,
      runningOf(builder),
      round.run,
      yield* cloneCredentials(builder, minted.reached),
    );
  }

  const progress = yield* copyProgress(
    api,
    runningOf(builder),
    round.run,
    REPOSITORY_SANDBOX_CONTRACT.PATH.SEED,
  );

  const copying = new Set(round.copies.map((copy) => copy.folder));
  const settledBefore = new Set(round.settled);

  const fresh = progress.outcomes.filter(
    (each) => copying.has(each.folder) && !settledBefore.has(each.folder),
  );

  yield* failuresRecorded(
    builder,
    fresh.flatMap((each) =>
      each.outcome === COPY_OUTCOME.FAILED
        ? [{ repository: each.folder, failure: each.reason ?? SEED_FAILURE.UNSAID }]
        : [],
    ),
  );

  const settled = new Set([...round.settled, ...fresh.map((each) => each.folder)]);
  const overran = now - round.startedAt >= Duration.toMillis(HOST_SEED.ROUND_LIMIT);
  const pace = copyPaced(round.pace ?? copyPaceFrom(now), progress, now);
  const stalled = progress.state === COPY_STATE.RUNNING && copyStalled(pace, now);
  const ended = progress.state !== COPY_STATE.RUNNING || overran || stalled;

  if (ended) {
    yield* failuresRecorded(
      builder,
      round.copies.flatMap((copy) =>
        settled.has(copy.folder)
          ? []
          : [
              {
                repository: copy.folder,
                failure: unfinishedFailure(progress.state, overran, stalled),
              },
            ],
      ),
    );
  }

  if (overran || stalled) yield* copiesCleared(api, runningOf(builder));

  return {
    ...round,
    credentialsAt: renewed ? now : round.credentialsAt,
    pace,
    landed: [
      ...round.landed,
      ...fresh.flatMap((each) => (each.outcome === COPY_OUTCOME.LANDED ? [each.folder] : [])),
    ],
    settled: [...settled],
    done: ended,
    unfinished: ended && progress.state !== COPY_STATE.DONE,
  } satisfies SeedRound;
}, Effect.scoped);

const olderDeleted = (builder: SeedBuilder) =>
  Effect.gen(function* () {
    const host = yield* HostSandbox;
    const row = { name: builder.name, userId: builder.userId, deviceId: builder.deviceId };
    const oldest = Math.max(1, builder.generation - HOST_SEED.KEPT_GENERATIONS);

    for (let generation = oldest; generation < builder.generation; generation += 1) {
      yield* host
        .seedDeleted(row, seedBaseName(builder, generation))
        .pipe(
          Effect.catch((failure) =>
            Effect.logDebug(`an older workspace seed was kept: ${failure._tag}`),
          ),
        );
    }
  });

const published = (builder: SeedBuilder, landed: readonly string[]) =>
  Effect.gen(function* () {
    const base = seedBaseName(builder, builder.generation);
    const sizeBytes = yield* (yield* HostSandbox).seedPublished(builder.name, base);

    const kept = yield* recordHostWorkspaceSeedPublished({
      ...builder,
      base,
      repositories: [...builder.held, ...landed],
      sizeBytes,
      at: yield* DateTime.nowAsDate,
    });

    yield* Effect.logInfo(`a Mac's workspace seed was published: ${sizeBytes} bytes`);

    return kept;
  });

const seedPublishedAndClosed = Effect.fnUntraced(function* (
  builder: SeedBuilder,
  round: SeedRound | null,
) {
  const standing = yield* (yield* HostSandbox).get(builder.name);
  const landed = round?.landed ?? [];

  const up =
    standing !== undefined &&
    UP_STATUSES.has(standing.status) &&
    standing.running === builder.running;

  const finished = round === null || (round.done && !round.unfinished);

  const kept =
    up && finished && (landed.length > 0 || builder.pruned)
      ? yield* published(builder, landed)
      : false;

  yield* builderDeleted(builder);

  if (kept) yield* olderDeleted(builder);
  yield* Effect.logInfo("a Mac's workspace seed build closed");
});

export const seedBuildClosed = Effect.fn("web/seedBuildClosed")(
  (builder: SeedBuilder, round: SeedRound | null) =>
    Effect.asVoid(endedWhenAway(builder, "closed", seedPublishedAndClosed(builder, round))),
);

interface HostSeedBuildsService {
  readonly started: (key: HostWorkspaceSeedKey) => Effect.Effect<void>;
}

export const HostSeedBuilds = Context.Reference<HostSeedBuildsService>(
  "@repo/service/HostSeedBuilds",
  {
    defaultValue: () => ({
      started: () => Effect.logDebug("a Mac's workspace seed is built only on a Vercel deployment"),
    }),
  },
);

export const pinnedImage = Effect.flatMap(
  Effect.serviceOption(HostSandbox),
  Option.match({ onNone: () => Effect.succeedNone, onSome: (host) => host.pinnedImage }),
);

const seedBehind = (key: HostWorkspaceSeedKey, seed: Option.Option<HostWorkspaceSeed>) =>
  Effect.gen(function* () {
    const held = heldIn(seed);
    const pinned = yield* pinnedImage;

    if (Option.isSome(pinned) && Option.exists(seed, (each) => each.imageDigest !== pinned.value)) {
      return true;
    }

    const since = new Date(
      (yield* Clock.currentTimeMillis) - Duration.toMillis(WORKSPACE_DRIVE.FAILED_LATELY),
    );

    const failed = new Set(
      (yield* hostWorkspaceSeedFailures(key, since)).map((each) => each.repository),
    );

    const connected = new Set(
      (yield* connectedOf(key.organizationId)).map((each) => workspaceFolderOf(each.fullName)),
    );

    return (
      (Option.isSome(pinned) && Option.isNone(seed) && failed.size === 0) ||
      [...connected].some((folder) => !held.includes(folder) && !failed.has(folder)) ||
      held.some((folder) => !connected.has(folder))
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a Mac's workspace seed was not compared: ${failure._tag}`),
        false,
      ),
    ),
  );

const behindSeedBuilt = (key: HostWorkspaceSeedKey, seed: Option.Option<HostWorkspaceSeed>) =>
  Effect.gen(function* () {
    if (!(yield* seedBehind(key, seed))) return;
    yield* (yield* HostSeedBuilds).started(key);
  });

const seedWarmed = (key: HostWorkspaceSeedKey) =>
  Effect.flatMap(hostWorkspaceSeed(key), (seed) => behindSeedBuilt(key, seed));

const seedsWarmed = <R>(
  why: string,
  keys: Effect.Effect<readonly HostWorkspaceSeedKey[], StoreFailure, R>,
) =>
  Effect.gen(function* () {
    const app = yield* Effect.serviceOption(GitHubApp);

    if (Option.isNone(app)) return;
    yield* afterResponse(
      why,
      Effect.flatMap(keys, (each) => Effect.forEach(each, seedWarmed, { discard: true })).pipe(
        Effect.provideService(GitHubApp, app.value),
        Effect.catch((failure) =>
          Effect.logWarning(`a Mac's workspace seed was not warmed: ${failure._tag}`),
        ),
      ),
    );
  });

export const macSeedWarmed = (userId: string, deviceId: string) =>
  seedsWarmed(
    "a connected Mac's workspace seed build",
    Effect.map(hostWorkspaceSeedKeyOfMac(userId, deviceId), Option.toArray),
  );

export const workspaceMacSeedsWarmed = (organizationId: string) =>
  seedsWarmed(
    "a workspace's Mac seed builds",
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      hostWorkspaceSeedKeysOfWorkspace(organizationId, new Date(now - MAC_PRESENCE.FRESH_MS)),
    ),
  );

export const workspaceSeedBuildsStarted = (workspaceId: string) =>
  Effect.andThen(workspaceDriveBuildStarted(workspaceId), workspaceMacSeedsWarmed(workspaceId));

const forInstallationWorkspace = <R>(
  installationId: number,
  build: (workspaceId: string) => Effect.Effect<void, never, R>,
) =>
  Effect.flatMap(
    Effect.orElseSucceed(
      Effect.tapError(baseDriveWorkspaceOfInstallation(installationId), logStoreFailure),
      () => Option.none(),
    ),
    (workspace) => (Option.isNone(workspace) ? Effect.void : build(workspace.value.workspaceId)),
  );

export const installationSeedsBuilt = (installationId: number) =>
  forInstallationWorkspace(installationId, workspaceSeedBuildsStarted);

export const installationMacSeedsWarmed = (installationId: number) =>
  forInstallationWorkspace(installationId, workspaceMacSeedsWarmed);

interface LaunchingAgent {
  readonly id: string;
  readonly sandboxProvider?: string | null;
}

const launchKeyOf = (agent: LaunchingAgent) =>
  Effect.gen(function* () {
    if (agent.sandboxProvider !== SANDBOX_PROVIDER.HOST) return undefined;
    const app = yield* Effect.serviceOption(GitHubApp);
    const owner = yield* hostAgentOf(agent.id);

    if (Option.isNone(app) || Option.isNone(owner) || owner.value.organizationId === null) {
      return undefined;
    }

    return {
      app: app.value,
      key: { ...owner.value, organizationId: owner.value.organizationId },
    };
  });

export const launchSeedLost = Effect.fn("web/launchSeedLost")(function* (
  agent: LaunchingAgent,
  base: string,
) {
  const launch = yield* launchKeyOf(agent);

  if (launch === undefined) return;
  yield* recordHostWorkspaceSeedLost(launch.key, base);
  yield* afterResponse(
    "a lost Mac workspace seed's rebuild",
    Effect.gen(function* () {
      yield* (yield* HostSeedBuilds).started(launch.key);
    }),
  );
});

export const launchSeedOf = Effect.fn("web/launchSeedOf")(function* (agent: LaunchingAgent) {
  const launch = yield* launchKeyOf(agent);

  if (launch === undefined) return undefined;
  const { app, key } = launch;
  const machine = yield* hostMachineOf(key.userId, key.deviceId);

  if (!Option.exists(machine, (each) => each.seeds)) return undefined;
  const seed = yield* hostWorkspaceSeed(key);

  yield* afterResponse(
    "a launch's Mac workspace seed build",
    Effect.provideService(behindSeedBuilt(key, seed), GitHubApp, app),
  );

  return Option.match(seed, { onNone: () => undefined, onSome: (each) => each.base });
});
