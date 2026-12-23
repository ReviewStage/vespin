import { randomUUID } from "node:crypto";
import { workspaceDriveOwner } from "@repo/database/models/base-drive-repositories";
import {
  recordSandboxOwner,
  recordSandboxProvider,
  seedBuildersSince,
} from "@repo/database/models/sandbox-owners";
import { workspaceTurnQueued } from "@repo/database/models/turn-state";
import {
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveFailures,
  recordWorkspaceDriveRepositories,
  staleWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { recordWorkspaceSeed, workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { causeKind } from "@repo/runtime/effect";
import {
  isFinalRefusal,
  Sandbox,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  touchedWhileOpen,
  UP_STATUSES,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { Cause, DateTime, Duration, Effect, Option } from "effect";
import { bookSandboxUsageCheck } from "../billing/usage-queues.js";
import { ORGANIZATION_TAG } from "./agent-sandbox-open.js";
import { agentUserCommand } from "./agent-user-command.js";
import { builderDeleted } from "./base-snapshots.js";
import { AgentImage, type AgentSnapshotSource } from "./coder-host/agent-image.js";
import type { RepositoryCredential } from "./github-credential.js";
import { handoverWarned, WORKSPACE_TO_AGENT } from "./machine/sandbox-checkout.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  type CopyOutcome,
  type CopyPace,
  type CopyProgress,
  copiesCleared,
  copiesStarted,
  copyCredentialsWritten,
  copyPaced,
  copyPaceFrom,
  copyProgress,
  copyStalled,
  type RepositoryCopy,
} from "./repository-copies.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { sandboxHome } from "./sandbox-home.js";
import { leftBehindRecorded } from "./sandbox-left-behind.js";
import { onProviderSandbox } from "./sandbox-placement.js";
import {
  connectedRepositories,
  credentialsOf,
  DRIVE_BROKEN,
  mintedSeedBuilderName,
  reportedBroken,
  type SeedStanding,
  seedGoneForgotten,
  seedStanding,
  workspaceFolderOf,
  workspaceSeedVcpus,
} from "./workspace-drive.js";
import {
  DRIVE_BASE_MISSING,
  DRIVE_BUILD_BOUNDS,
  DRIVE_BUILD_LIMIT,
  type DriveBaseMissing,
  type DriveWaitingForBase,
} from "./workspace-drive-build-vocabulary.js";

const DRIVE_BUILD = {
  RENEW_AFTER: Duration.minutes(45),
  REFRESH_AFTER: Duration.hours(20),
} as const;

const DRIVE_FAILURE = {
  DIED: "the copy stopped before it copied the repository",
  OVERRAN: "the copy ran past six hours before it copied the repository",
  STALLED: "the copy stopped making progress before it copied the repository",
  UNREPORTED: "the copy finished without saying how the repository went",
  UNSAID: "git said nothing",
} as const;

const FIRST_ROUND = 1;

const BUILDER_STOPPED = "the build's sandbox stopped while it copied";

export interface DriveStepAttempt {
  readonly attempt: number;
  readonly maxAttempts: number;
}

const SEED_UNSEALED = "the build's seed was not snapshotted";

const SEED_SKIPPED = {
  TURN_QUEUED: "seed build skipped: a turn in the workspace is queued",
  PLAN_LIMIT: "seed build skipped: the provider's plan limit",
} as const;

export interface DriveBuilder {
  readonly workspaceId: string;
  readonly provider: SandboxProviderKey;
  readonly ownerId: string;
  readonly name: string;
  readonly running: string;
  readonly mark: string;
  readonly baseSnapshotId: string;
  readonly openedFrom: string | undefined;
  readonly held: readonly string[];
  readonly pruned: readonly string[];
}

interface DriveCopyRepository extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

export interface DriveBuilt {
  readonly builder: DriveBuilder;
  readonly landed: readonly string[];
}

export interface DriveRound {
  readonly run: string;
  readonly copies: readonly DriveCopyRepository[];
  readonly startedAt: number;
  readonly credentialsAt: number;
  readonly pace: CopyPace;
  readonly recorded: readonly string[];
  readonly landed: readonly string[];
  readonly done: boolean;
  readonly builderGone: boolean;
}

function cloneUrl(fullName: string): string {
  return `https://github.com/${fullName}.git`;
}

const runningOf = (builder: DriveBuilder): SandboxRunning => ({
  name: builder.name,
  running: builder.running,
});

const keptUp = (builder: DriveBuilder) =>
  Effect.flatMap(Sandbox, (api) => {
    const touch = Effect.asVoid(api.touch(builder.name));

    return Effect.andThen(touch, touchedWhileOpen(touch));
  });

const seedHeld = (workspaceId: string, standing: SeedStanding) =>
  standing.fresh
    ? Effect.flatMap(sandboxHome, (home) => workspaceDriveRepositories(workspaceId, home))
    : Effect.succeed([]);

const seedStale = (workspaceId: string) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const before = new Date(now.getTime() - Duration.toMillis(DRIVE_BUILD.REFRESH_AFTER));

    return yield* staleWorkspaceDriveRepositories(workspaceId, before);
  });

const dueForCopy = (folder: string, held: ReadonlySet<string>, stale: readonly string[]) =>
  !held.has(folder) || stale.includes(folder);

const handedToAgent = (api: SandboxService, place: SandboxRunning) =>
  Effect.gen(function* () {
    const handed = yield* api.run(place, WORKSPACE_TO_AGENT);

    if (handed.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the workspace was not handed to the agent's user",
      });
    }

    yield* handoverWarned(handed);
  });

const builderCreated = (
  api: SandboxService,
  workspaceId: string,
  vcpus: number,
  from: AgentSnapshotSource,
) =>
  api
    .create({
      label: mintedSeedBuilderName(),
      from: { snapshotId: from.snapshotId },
      tags: { [ORGANIZATION_TAG]: workspaceId },
      vcpus,
      env: {},
    })
    .pipe(
      leftBehindRecorded(api),
      Effect.tap((created) => handedToAgent(api, { name: created.name, running: created.running })),
    );

const builderOwned = (workspaceId: string, name: string, provider: string) =>
  Effect.gen(function* () {
    yield* recordSandboxOwner({
      sandboxName: name,
      organizationId: workspaceId,
      agentId: null,
      userId: null,
      createdAt: yield* DateTime.nowAsDate,
    });
    yield* recordSandboxProvider(name, provider);
    yield* bookSandboxUsageCheck(name).pipe(
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: "its usage check was not booked" }),
      ),
    );
  });

const builderMade = (workspaceId: string, standing: SeedStanding) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const { seed } = standing;
    const vcpus = yield* workspaceSeedVcpus(workspaceId);

    if (standing.fresh && seed !== undefined) {
      const created = yield* builderCreated(api, workspaceId, vcpus, {
        snapshotId: seed.snapshotId,
      }).pipe(
        Effect.catchTag("SnapshotGone", () =>
          Effect.as(seedGoneForgotten(workspaceId, seed.snapshotId), undefined),
        ),
      );

      if (created !== undefined) {
        return {
          name: created.name,
          provider: api.provider,
          running: created.running,
          baseSnapshotId: seed.baseSnapshotId,
          openedFrom: seed.snapshotId,
        };
      }
    }

    const image = yield* AgentImage;

    return yield* image.fromBase(vcpus)((base) =>
      Effect.map(builderCreated(api, workspaceId, vcpus, base), (created) => ({
        name: created.name,
        provider: api.provider,
        running: created.running,
        baseSnapshotId: base.snapshotId,
        openedFrom: undefined,
      })),
    );
  });

const builderOpened = <A, E, R>(
  workspaceId: string,
  standing: SeedStanding,
  use: (place: Effect.Success<ReturnType<typeof builderMade>>) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const place = yield* builderMade(workspaceId, standing);

    return yield* Effect.andThen(
      builderOwned(workspaceId, place.name, place.provider),
      use(place),
    ).pipe(Effect.tapError(() => builderDeleted(place.name)));
  });

const PRUNE_SCRIPT = [
  "set -e",
  'printf "%s\\n" "$@" | while IFS= read -r folder; do [ -n "$folder" ] && rm -rf -- "$folder"; done',
].join("\n");

const pruned = (api: SandboxService, place: SandboxRunning, folders: readonly string[]) =>
  Effect.gen(function* () {
    if (folders.length === 0) return;

    const ran = yield* api.run(
      place,
      agentUserCommand({
        command: "bash",
        args: ["-c", PRUNE_SCRIPT, "prune", ...folders],
        cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
      }),
    );

    if (ran.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the seed's pruned folders were not removed",
      });
    }
  });

const baseReady = (workspaceId: string) =>
  Effect.flatMap(workspaceSeedVcpus(workspaceId), (vcpus) =>
    Effect.flatMap(AgentImage, (image) => image.base(vcpus)),
  ).pipe(
    Effect.as(true),
    Effect.catchTag("ImageNotReady", () => Effect.succeed(false)),
  );

const driveBuildOpenedOn = Effect.fn("web/driveBuildOpened")(function* (
  workspaceId: string,
  provider: SandboxProviderKey,
  whenBaseMissing: DriveBaseMissing,
) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return null;
  const standing = yield* seedStanding(workspaceId);

  const [wanted, held, stale] = yield* Effect.all(
    [
      connectedRepositories({ workspaceId, userId: owner.value.userId }),
      seedHeld(workspaceId, standing),
      standing.fresh ? seedStale(workspaceId) : Effect.succeed<readonly string[]>([]),
    ],
    { concurrency: "unbounded" },
  );

  const wantedFolders = new Set(wanted.map((each) => workspaceFolderOf(each.fullName)));
  const prune = held.filter((folder) => !wantedFolders.has(folder));
  const heldFolders = new Set(held);
  const due = [...wantedFolders].filter((folder) => dueForCopy(folder, heldFolders, stale));

  if (prune.length === 0 && due.length === 0) return null;

  if (whenBaseMissing === DRIVE_BASE_MISSING.WAIT && !(yield* baseReady(workspaceId))) {
    return { waitingForBase: true } satisfies DriveWaitingForBase;
  }

  if (yield* workspaceTurnQueued(workspaceId, yield* DateTime.nowAsDate)) {
    yield* Effect.logInfo(SEED_SKIPPED.TURN_QUEUED);

    return null;
  }

  return yield* builderOpened(workspaceId, standing, (place) =>
    Effect.gen(function* () {
      const seeded = place.openedFrom !== undefined;
      const pruning = seeded ? prune : [];
      yield* pruned(yield* Sandbox, place, pruning);

      yield* Effect.logInfo(
        `a workspace's seed build opened: ${seeded ? due.length : wantedFolders.size} repositories to copy or refresh, ${pruning.length} pruned`,
      );

      return {
        workspaceId,
        provider,
        ownerId: owner.value.userId,
        name: place.name,
        running: place.running,
        mark: randomUUID(),
        baseSnapshotId: place.baseSnapshotId,
        openedFrom: place.openedFrom,
        held: seeded ? held.filter((folder) => wantedFolders.has(folder)) : [],
        pruned: pruning,
      } satisfies DriveBuilder;
    }),
  ).pipe(
    Effect.catchTag("SandboxPlanLimit", (refused) =>
      Effect.as(Effect.logWarning(`${SEED_SKIPPED.PLAN_LIMIT}: ${refused.message}`), null),
    ),
  );
});

export const driveBuildOpened = (
  workspaceId: string,
  provider: SandboxProviderKey,
  whenBaseMissing: DriveBaseMissing,
) => onProviderSandbox(provider, driveBuildOpenedOn(workspaceId, provider, whenBaseMissing));

export const seedBuilderLiveSince = Effect.fn("web/seedBuilderLiveSince")(function* (
  workspaceId: string,
) {
  const api = yield* Sandbox;
  const now = yield* DateTime.nowAsDate;
  const since = new Date(now.getTime() - Duration.toMillis(DRIVE_BUILD_LIMIT));

  for (const builder of yield* seedBuildersSince(workspaceId, since)) {
    const standing = yield* api.get(builder.sandboxName);

    if (standing !== undefined && UP_STATUSES.has(standing.status)) {
      return Option.some(builder.createdAt);
    }
  }

  return Option.none<Date>();
});

const cloneCredentials = (
  reached: Effect.Success<ReturnType<typeof credentialsOf>>["reached"],
): readonly RepositoryCredential[] =>
  reached.map(({ token }) => ({
    token: token.bearer.token,
    fullName: token.repository.fullName,
    access: token.access,
  }));

const failuresRecorded = (
  workspaceId: string,
  failures: readonly { readonly folder: string; readonly reason: string }[],
) =>
  Effect.gen(function* () {
    if (failures.length === 0) return;
    yield* recordWorkspaceDriveFailures(
      workspaceId,
      yield* sandboxHome,
      failures.map(({ folder, reason }) => ({ repository: folder, failure: reason })),
      yield* DateTime.nowAsDate,
    );
    yield* Effect.forEach(
      failures,
      ({ folder, reason }) =>
        Effect.logWarning(`a workspace's seed missed a repository: ${folder} (${reason})`).pipe(
          Effect.annotateLogs({ workspaceId, repository: folder }),
        ),
      { discard: true },
    );
  });

const driveRoundStartedOn = Effect.fn("web/driveRoundStarted")(function* (
  builder: DriveBuilder,
  round: number,
  landed: readonly string[],
) {
  yield* keptUp(builder);

  const wanted = yield* connectedRepositories({
    workspaceId: builder.workspaceId,
    userId: builder.ownerId,
  });

  const held = new Set([...builder.held, ...landed]);

  const refreshing =
    round === FIRST_ROUND && builder.openedFrom !== undefined
      ? yield* seedStale(builder.workspaceId)
      : [];

  const due = wanted.filter((each) =>
    dueForCopy(workspaceFolderOf(each.fullName), held, refreshing),
  );

  if (due.length === 0) return null;
  const { reached, unreached } = yield* credentialsOf(builder.workspaceId, due);

  yield* failuresRecorded(
    builder.workspaceId,
    unreached.map(({ each, why }) => ({ folder: workspaceFolderOf(each.fullName), reason: why })),
  );

  if (reached.length === 0) return null;

  const copies = reached.map(
    ({ each, token }): DriveCopyRepository => ({
      folder: workspaceFolderOf(token.repository.fullName),
      url: cloneUrl(token.repository.fullName),
      branch: token.repository.defaultBranch,
      fullName: each.fullName,
      member: each.member,
    }),
  );

  const run = `${builder.mark}-${round}`;
  yield* copiesStarted(
    yield* Sandbox,
    runningOf(builder),
    run,
    copies,
    cloneCredentials(reached),
    COPY_HELD.REFRESH,
  );
  const now = (yield* DateTime.nowAsDate).getTime();

  return {
    run,
    copies,
    startedAt: now,
    credentialsAt: now,
    pace: copyPaceFrom(now),
    recorded: [],
    landed: [],
    done: false,
    builderGone: false,
  } satisfies DriveRound;
}, Effect.scoped);

export const driveRoundStarted = (
  builder: DriveBuilder,
  round: number,
  landed: readonly string[],
) => onProviderSandbox(builder.provider, driveRoundStartedOn(builder, round, landed));

const outcomesFailed = (workspaceId: string, outcomes: readonly CopyOutcome[]) =>
  failuresRecorded(
    workspaceId,
    outcomes.flatMap((each) =>
      each.outcome === COPY_OUTCOME.FAILED
        ? [{ folder: each.folder, reason: each.reason ?? DRIVE_FAILURE.UNSAID }]
        : [],
    ),
  );

function unfinishedReason(
  state: CopyProgress["state"],
  overran: boolean,
  stalled: boolean,
): string {
  if (state === COPY_STATE.DONE) return DRIVE_FAILURE.UNREPORTED;

  if (overran) return DRIVE_FAILURE.OVERRAN;

  return stalled ? DRIVE_FAILURE.STALLED : DRIVE_FAILURE.DIED;
}

const driveRoundPolledOn = Effect.fn("web/driveRoundPolled")(function* (
  builder: DriveBuilder,
  round: DriveRound,
) {
  const api = yield* Sandbox;
  const standing = yield* api.get(builder.name);
  const recorded = new Set(round.recorded);

  if (
    standing === undefined ||
    !UP_STATUSES.has(standing.status) ||
    standing.running !== builder.running
  ) {
    yield* reportedBroken(builder.workspaceId, DRIVE_BROKEN.BUILD_FAILED, BUILDER_STOPPED);

    return { ...round, done: true, builderGone: true } satisfies DriveRound;
  }

  yield* keptUp(builder);
  const now = (yield* DateTime.nowAsDate).getTime();
  const renewed = now - round.credentialsAt >= Duration.toMillis(DRIVE_BUILD.RENEW_AFTER);

  if (renewed) {
    const { reached } = yield* credentialsOf(builder.workspaceId, round.copies);
    yield* copyCredentialsWritten(api, runningOf(builder), round.run, cloneCredentials(reached));
  }

  const progress = yield* copyProgress(api, runningOf(builder), round.run);
  const copying = new Set(round.copies.map((copy) => copy.folder));

  const fresh = progress.outcomes.filter(
    (each) => copying.has(each.folder) && !recorded.has(each.folder),
  );

  yield* outcomesFailed(builder.workspaceId, fresh);
  const settled = new Set([...round.recorded, ...fresh.map((each) => each.folder)]);
  const pace = copyPaced(round.pace, progress, now);
  const overran = now - round.startedAt >= Duration.toMillis(DRIVE_BUILD_BOUNDS.ROUND_LIMIT);
  const stalled = progress.state === COPY_STATE.RUNNING && copyStalled(pace, now);
  const ended = progress.state !== COPY_STATE.RUNNING || overran || stalled;

  if (ended) {
    const reason = unfinishedReason(progress.state, overran, stalled);

    yield* failuresRecorded(
      builder.workspaceId,
      round.copies.flatMap((copy) =>
        settled.has(copy.folder) ? [] : [{ folder: copy.folder, reason }],
      ),
    );
  }

  if (overran || stalled) yield* copiesCleared(api, runningOf(builder));

  return {
    ...round,
    credentialsAt: renewed ? now : round.credentialsAt,
    pace,
    recorded: [...settled],
    landed: [
      ...round.landed,
      ...fresh.flatMap((each) => (each.outcome === COPY_OUTCOME.LANDED ? [each.folder] : [])),
    ],
    done: ended,
  } satisfies DriveRound;
}, Effect.scoped);

export const driveRoundPolled = (builder: DriveBuilder, round: DriveRound) =>
  onProviderSandbox(builder.provider, driveRoundPolledOn(builder, round));

const unrecordedSeedDeleted = (api: SandboxService, snapshotId: string) =>
  api
    .deleteSnapshot(snapshotId)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a workspace's unrecorded seed was not deleted: ${failure.message}`),
      ),
    );

const sealed = (api: SandboxService, builder: DriveBuilder, landed: readonly string[]) =>
  Effect.gen(function* () {
    const place = runningOf(builder);
    const held = [...new Set([...builder.held, ...landed])];

    yield* copiesCleared(api, place);
    const { id: snapshotId } = yield* api.snapshot(place);
    const now = yield* DateTime.nowAsDate;

    const home = yield* sandboxHome;

    const earlier = yield* Effect.gen(function* () {
      const [kept, seed] = yield* Effect.all(
        [
          workspaceDriveRepositories(builder.workspaceId, home),
          workspaceSeedOf(builder.workspaceId, home),
        ],
        { concurrency: "unbounded" },
      );

      yield* forgetWorkspaceDriveRepositories(
        builder.workspaceId,
        home,
        kept.filter((folder) => !held.includes(folder)),
      );
      yield* recordWorkspaceSeed(builder.workspaceId, {
        ...home,
        baseSnapshotId: builder.baseSnapshotId,
        snapshotId,
        builtAt: now,
      });

      return seed;
    }).pipe(Effect.tapError(() => unrecordedSeedDeleted(api, snapshotId)));

    yield* recordWorkspaceDriveRepositories(builder.workspaceId, home, held, now);

    if (Option.isSome(earlier) && earlier.value.snapshotId !== snapshotId) {
      yield* api
        .deleteSnapshot(earlier.value.snapshotId)
        .pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`a workspace's earlier seed was not deleted: ${failure.message}`),
          ),
        );
    }

    yield* Effect.logInfo(`a workspace's seed was sealed: ${held.length} repositories`);

    return true;
  });

function changed(builder: DriveBuilder, landed: readonly string[]): boolean {
  return landed.length > 0 || (builder.openedFrom !== undefined && builder.pruned.length > 0);
}

const driveBuildClosedOn = Effect.fn("web/driveBuildClosed")(function* (
  workspaceId: string,
  built: DriveBuilt | null,
) {
  const api = yield* Sandbox;

  if (built === null) return;
  const { name } = built.builder;

  const standing = changed(built.builder, built.landed) ? yield* api.get(name) : undefined;

  const sealable =
    standing !== undefined &&
    UP_STATUSES.has(standing.status) &&
    standing.running === built.builder.running;

  if (sealable) {
    yield* sealed(api, built.builder, built.landed).pipe(
      Effect.catch((failure) =>
        Effect.as(
          reportedBroken(
            workspaceId,
            DRIVE_BROKEN.BUILD_FAILED,
            `${SEED_UNSEALED}: ${failure._tag}: ${failure.message}`,
          ),
          false,
        ),
      ),
    );
  }

  yield* api.delete(name);
  yield* Effect.logInfo("a workspace's seed build closed");
});

export const driveStepTried = <A, E, R>(
  workspaceId: string,
  tried: DriveStepAttempt,
  step: Effect.Effect<A, E, R>,
) =>
  step.pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) return Effect.void;

      const endsBuild = Option.exists(Cause.findErrorOption(cause), isFinalRefusal);

      if (tried.attempt >= tried.maxAttempts || endsBuild) {
        return reportedBroken(workspaceId, DRIVE_BROKEN.BUILD_FAILED, causeKind(cause));
      }

      return Effect.logWarning(
        `a workspace's drive build step failed and will be tried again (attempt ${tried.attempt} of ${tried.maxAttempts}): ${causeKind(cause)}`,
      ).pipe(Effect.annotateLogs({ workspaceId }));
    }),
  );

export const driveBuildClosed = (
  workspaceId: string,
  provider: SandboxProviderKey,
  built: DriveBuilt | null,
) => onProviderSandbox(built?.builder.provider ?? provider, driveBuildClosedOn(workspaceId, built));
