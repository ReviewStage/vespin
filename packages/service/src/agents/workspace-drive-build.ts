import { randomUUID } from "node:crypto";
import { AGENT_USER } from "@repo/agent-runner/pins";
import { workspaceDriveOwner } from "@repo/database/models/base-drive-repositories";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveFailures,
  recordWorkspaceDriveRepositories,
  staleWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { causeKind } from "@repo/runtime/effect";
import {
  Sandbox,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  touchedWhileOpen,
  UP_STATUSES,
} from "@repo/sandbox";
import { Cause, DateTime, Duration, Effect, Option } from "effect";
import { bookSandboxUsageCheck } from "../billing/usage-queues.js";
import { ORGANIZATION_TAG } from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";
import {
  firewallSessionOf,
  handoverWarned,
  WORKSPACE_TO_AGENT,
} from "./machine/sandbox-checkout.js";
import {
  COPY_HELD,
  COPY_OUTCOME,
  COPY_STATE,
  type CopyOutcome,
  copiesStarted,
  copyProgress,
  type RepositoryCopy,
} from "./repository-copies.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import type { RepositoryCredential } from "./sandbox-firewall.js";
import { sandboxFirewall } from "./sandbox-firewall.js";
import {
  connectedRepositories,
  credentialsOf,
  DRIVE_BROKEN,
  reportedBroken,
  WORKSPACE_DRIVE,
  workspaceDriveName,
  workspaceFolderOf,
} from "./workspace-drive.js";
import {
  DRIVE_BASE_MISSING,
  type DriveBaseMissing,
  type DriveWaitingForBase,
} from "./workspace-drive-build-vocabulary.js";

const DRIVE_BUILD = {
  RENEW_AFTER: Duration.minutes(45),
  ROUND_LIMIT: Duration.hours(6),
  REFRESH_AFTER: Duration.hours(20),
} as const;

const DRIVE_FAILURE = {
  DIED: "the copy stopped before it copied the repository",
  OVERRAN: "the copy ran past six hours before it copied the repository",
  UNSAID: "git said nothing",
} as const;

const FIRST_ROUND = 1;

const BUILDER_STOPPED = "the build's sandbox stopped while it copied";

export interface DriveStepAttempt {
  readonly attempt: number;
  readonly maxAttempts: number;
}

export interface DriveBuilder {
  readonly workspaceId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly running: string;
  readonly mark: string;
}

interface DriveCopyRepository extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

export interface DriveRound {
  readonly run: string;
  readonly copies: readonly DriveCopyRepository[];
  readonly startedAt: number;
  readonly credentialsAt: number;
  readonly recorded: readonly string[];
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

const staleBefore = Effect.map(
  DateTime.nowAsDate,
  (now) => new Date(now.getTime() - Duration.toMillis(DRIVE_BUILD.REFRESH_AFTER)),
);

const driveAsItStands = (workspaceId: string, ownerId: string) =>
  Effect.gen(function* () {
    const before = yield* staleBefore;

    return yield* Effect.all(
      [
        connectedRepositories({ workspaceId, userId: ownerId }),
        workspaceDriveRepositories(workspaceId),
        staleWorkspaceDriveRepositories(workspaceId, before),
      ],
      { concurrency: "unbounded" },
    );
  });

const dueForCopy = (folder: string, held: readonly string[], stale: readonly string[]) =>
  !held.includes(folder) || stale.includes(folder);

const builderOpened = (workspaceId: string) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const name = workspaceDriveName(workspaceId);
    const standing = yield* api.get(name);

    if (standing !== undefined && UP_STATUSES.has(standing.status) && standing.running) {
      return { name, running: standing.running } satisfies SandboxRunning;
    }

    if (standing !== undefined) yield* api.delete(name);

    yield* recordSandboxOwner({
      sandboxName: name,
      organizationId: workspaceId,
      agentId: null,
      userId: null,
      createdAt: yield* DateTime.nowAsDate,
    });
    yield* bookSandboxUsageCheck(name).pipe(
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: "its usage check was not booked" }),
      ),
    );

    const image = yield* AgentImage;

    const created = yield* image.fromBase(SANDBOX_SIZE.VCPUS)(({ snapshotId, holdsUser }) =>
      api.create({
        name,
        from: { snapshotId },
        drive: { fill: name, at: WORKSPACE_DRIVE.MOUNT },
        tags: { [ORGANIZATION_TAG]: workspaceId },
        vcpus: SANDBOX_SIZE.VCPUS,
        env: {},
        ...(holdsUser ? undefined : { user: { name: AGENT_USER, homeFolders: [] } }),
      }),
    );

    const place = { name, running: created.running } satisfies SandboxRunning;
    const handed = yield* api.run(place, WORKSPACE_TO_AGENT);

    if (handed.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the drive was not handed to the agent's user",
      });
    }

    yield* handoverWarned(handed);

    return place;
  });

const PRUNE_SCRIPT = [
  "set -e",
  'printf "%s\\n" "$@" | while IFS= read -r folder; do [ -n "$folder" ] && rm -rf -- "$folder"; done',
].join("\n");

const pruned = (
  api: SandboxService,
  place: SandboxRunning,
  workspaceId: string,
  folders: readonly string[],
) =>
  Effect.gen(function* () {
    if (folders.length === 0) return;

    const ran = yield* api.run(place, {
      command: "bash",
      args: ["-c", PRUNE_SCRIPT, "prune", ...folders],
      cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
    });

    if (ran.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        detail: "the drive's pruned folders were not removed",
      });
    }

    yield* forgetWorkspaceDriveRepositories(workspaceId, folders);
  });

const baseReady = Effect.flatMap(AgentImage, (image) => image.base(SANDBOX_SIZE.VCPUS)).pipe(
  Effect.as(true),
  Effect.catchTag("ImageNotReady", () => Effect.succeed(false)),
);

export const driveBuildOpened = Effect.fn("web/driveBuildOpened")(function* (
  workspaceId: string,
  whenBaseMissing: DriveBaseMissing,
) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return null;
  const [wanted, held, stale] = yield* driveAsItStands(workspaceId, owner.value.userId);
  const wantedFolders = new Set(wanted.map((each) => workspaceFolderOf(each.fullName)));
  const prune = held.filter((folder) => !wantedFolders.has(folder));
  const due = [...wantedFolders].filter((folder) => dueForCopy(folder, held, stale));

  if (prune.length === 0 && due.length === 0) return null;

  if (whenBaseMissing === DRIVE_BASE_MISSING.WAIT && !(yield* baseReady)) {
    return { waitingForBase: true } satisfies DriveWaitingForBase;
  }

  const place = yield* builderOpened(workspaceId);
  yield* pruned(yield* Sandbox, place, workspaceId, prune);

  yield* Effect.logInfo(
    `a workspace's drive build opened: ${due.length} repositories to copy or refresh, ${prune.length} pruned`,
  );

  return {
    workspaceId,
    ownerId: owner.value.userId,
    name: place.name,
    running: place.running,
    mark: randomUUID(),
  } satisfies DriveBuilder;
});

const credentialsWritten = (builder: DriveBuilder, credentials: readonly RepositoryCredential[]) =>
  Effect.flatMap(Sandbox, (api) =>
    sandboxFirewall(api).write(firewallSessionOf(runningOf(builder), builder.ownerId), {
      clones: credentials,
    }),
  );

const failuresRecorded = (
  workspaceId: string,
  failures: readonly { readonly folder: string; readonly reason: string }[],
) =>
  Effect.gen(function* () {
    if (failures.length === 0) return;
    yield* recordWorkspaceDriveFailures(
      workspaceId,
      failures.map(({ folder, reason }) => ({ repository: folder, failure: reason })),
      yield* DateTime.nowAsDate,
    );
    yield* Effect.forEach(
      failures,
      ({ folder, reason }) =>
        reportedBroken(workspaceId, DRIVE_BROKEN.REPOSITORY_FAILED, `${folder}: ${reason}`),
      { discard: true },
    );
  });

export const driveRoundStarted = Effect.fn("web/driveRoundStarted")(function* (
  builder: DriveBuilder,
  round: number,
) {
  yield* keptUp(builder);
  const [wanted, held, stale] = yield* driveAsItStands(builder.workspaceId, builder.ownerId);
  const refreshing = round === FIRST_ROUND ? stale : [];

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
  yield* credentialsWritten(
    builder,
    reached.map(({ token }) => ({
      token: token.bearer.token,
      fullName: token.repository.fullName,
      access: token.access,
    })),
  );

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
  yield* copiesStarted(yield* Sandbox, runningOf(builder), run, copies, COPY_HELD.REFRESH);
  const now = (yield* DateTime.nowAsDate).getTime();

  return {
    run,
    copies,
    startedAt: now,
    credentialsAt: now,
    recorded: [],
    done: false,
    builderGone: false,
  } satisfies DriveRound;
}, Effect.scoped);

const outcomesRecorded = (workspaceId: string, outcomes: readonly CopyOutcome[]) =>
  Effect.gen(function* () {
    const landed = outcomes.filter((each) => each.outcome === COPY_OUTCOME.LANDED);
    yield* recordWorkspaceDriveRepositories(
      workspaceId,
      landed.map((each) => each.folder),
      yield* DateTime.nowAsDate,
    );
    yield* failuresRecorded(
      workspaceId,
      outcomes.flatMap((each) =>
        each.outcome === COPY_OUTCOME.FAILED
          ? [{ folder: each.folder, reason: each.reason ?? DRIVE_FAILURE.UNSAID }]
          : [],
      ),
    );
  });

export const driveRoundPolled = Effect.fn("web/driveRoundPolled")(function* (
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
    yield* credentialsWritten(
      builder,
      reached.map(({ token }) => ({
        token: token.bearer.token,
        fullName: token.repository.fullName,
        access: token.access,
      })),
    );
  }

  const progress = yield* copyProgress(api, runningOf(builder), round.run);
  const copying = new Set(round.copies.map((copy) => copy.folder));

  const fresh = progress.outcomes.filter(
    (each) => copying.has(each.folder) && !recorded.has(each.folder),
  );

  yield* outcomesRecorded(builder.workspaceId, fresh);
  const settled = new Set([...round.recorded, ...fresh.map((each) => each.folder)]);
  const overran = now - round.startedAt >= Duration.toMillis(DRIVE_BUILD.ROUND_LIMIT);
  const ended = progress.state !== COPY_STATE.RUNNING || overran;

  if (ended && progress.state !== COPY_STATE.DONE) {
    yield* failuresRecorded(
      builder.workspaceId,
      round.copies.flatMap((copy) =>
        settled.has(copy.folder)
          ? []
          : [{ folder: copy.folder, reason: overran ? DRIVE_FAILURE.OVERRAN : DRIVE_FAILURE.DIED }],
      ),
    );
  }

  return {
    ...round,
    credentialsAt: renewed ? now : round.credentialsAt,
    recorded: [...settled],
    done: ended,
  } satisfies DriveRound;
}, Effect.scoped);

export const driveBuildClosed = Effect.fn("web/driveBuildClosed")(function* (workspaceId: string) {
  const api = yield* Sandbox;
  const name = workspaceDriveName(workspaceId);
  const standing = yield* api.get(name);

  if (standing === undefined) return;

  if (UP_STATUSES.has(standing.status) && standing.running !== undefined) {
    const place = { name, running: standing.running };
    const owner = yield* workspaceDriveOwner(workspaceId);

    if (Option.isSome(owner)) {
      yield* sandboxFirewall(api)
        .write(firewallSessionOf(place, owner.value.userId), {})
        .pipe(Effect.ignore);
    }

    yield* api.stop(place);
  }

  yield* api.delete(name);
  yield* Effect.logInfo("a workspace's drive build closed");
});

export const driveStepTried = <A, E, R>(
  workspaceId: string,
  tried: DriveStepAttempt,
  step: Effect.Effect<A, E, R>,
) =>
  step.pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) return Effect.void;

      if (tried.attempt >= tried.maxAttempts) {
        return reportedBroken(workspaceId, DRIVE_BROKEN.BUILD_FAILED, causeKind(cause));
      }

      return Effect.logWarning(
        `a workspace's drive build step failed and will be tried again (attempt ${tried.attempt} of ${tried.maxAttempts}): ${causeKind(cause)}`,
      ).pipe(Effect.annotateLogs({ workspaceId }));
    }),
  );
