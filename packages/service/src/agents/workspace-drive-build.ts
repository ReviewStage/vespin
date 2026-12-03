/**
 * workspace-drive-build.ts -- the steps of a workspace's drive build: a builder sandbox opened on the drive, its repositories copied in rounds by a detached command, each recorded as it lands, and the builder closed.
 *
 * A workspace's drive holds every repository it connects
 * (`workspace-drive.ts`), and a build brings it there: it prunes the
 * repositories the workspace no longer connects, then copies the ones the
 * drive misses in rounds, each round one detached command in the builder's
 * sandbox (`repository-copies.ts`), so no function waits on a clone however
 * long it takes. Each step here is one step of the build's workflow, which
 * runs them in order and waits between them durably; every step may run
 * again for the same build, so each one finds what an earlier run of it
 * left and goes on from there. A round copies what the drive misses as the
 * workspace's repositories stand at its start, so a repository a failed
 * round left out is copied again in the next, and one connected while the
 * build ran is copied too. A repository that landed is recorded as it
 * lands; one that failed is recorded with git's words and reported, never
 * dropped silently. While the builder's sandbox stands the drive is
 * building, mounted read-write, so no launch forks it; once the builder is
 * closed it is ready, whatever failed.
 *
 * The clones' credentials are each repository's read token, written at the
 * builder's firewall, renewed before the hour GitHub gives one, and taken
 * off as the builder closes.
 */

import { randomUUID } from "node:crypto";
import { workspaceDriveOwner } from "@repo/database/models/base-drive-repositories";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveFailures,
  recordWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import {
  Sandbox,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  UP_STATUSES,
} from "@repo/sandbox";
import { DateTime, Duration, Effect, Option } from "effect";
import { bookSandboxUsageCheck } from "../billing/usage-queues.js";
import { ORGANIZATION_TAG } from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { firewallSessionOf } from "./machine/sandbox-checkout.js";
import {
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

const DRIVE_BUILD = {
  /** How old a round's credentials may grow before a poll mints them afresh: well inside the hour GitHub gives an installation token. */
  RENEW_AFTER: Duration.minutes(45),
  /** How long a round may copy before what it has not copied is recorded failed: past any one repository's clone, so it bounds only a copy gone wrong. */
  ROUND_LIMIT: Duration.hours(6),
} as const;

const DRIVE_FAILURE = {
  DIED: "the copy stopped before it copied the repository",
  OVERRAN: "the copy ran past six hours before it copied the repository",
  UNSAID: "git said nothing",
} as const;

const BUILDER_STOPPED = "the build's sandbox stopped while it copied";

/** A build's builder: the sandbox open on the workspace's drive, the owner whose firewall it writes under, and the build's own mark for its rounds. */
export interface DriveBuilder {
  readonly workspaceId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly running: string;
  readonly mark: string;
}

/** One repository a round copies: its copy, and how its read token is minted again. */
interface DriveCopyRepository extends RepositoryCopy {
  readonly fullName: string;
  readonly member: string | undefined;
}

/** A round of a build as it stands: its run, its repositories, when it began and its credentials were minted, which outcomes it recorded, whether it ended, and whether its builder is gone. */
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

/** The repositories the workspace connects as GitHub lists them now, and the ones its drive holds. */
const driveAsItStands = (workspaceId: string, ownerId: string) =>
  Effect.all(
    [
      connectedRepositories({ workspaceId, userId: ownerId }),
      workspaceDriveRepositories(workspaceId),
    ],
    { concurrency: "unbounded" },
  );

/**
 * The builder's sandbox, open on the workspace's drive read-write: the one
 * standing up where an earlier run of this step opened it, and one created
 * afresh otherwise, past any a dead build left stopped. Its workspace is
 * recorded as its owner and its usage booked, as every sandbox opened for a
 * workspace is.
 */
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

    const created = yield* api.create({
      name,
      from: { image: yield* (yield* AgentImage).reference },
      drive: { fill: name, at: WORKSPACE_DRIVE.MOUNT },
      tags: { [ORGANIZATION_TAG]: workspaceId },
      vcpus: SANDBOX_SIZE.VCPUS,
      env: {},
    });

    return { name, running: created.running } satisfies SandboxRunning;
  });

const PRUNE_SCRIPT = [
  "set -e",
  'printf "%s\\n" "$@" | while IFS= read -r folder; do [ -n "$folder" ] && rm -rf -- "$folder"; done',
].join("\n");

/** The folders of repositories the workspace no longer connects taken off the drive, and their records forgotten. */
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

/**
 * A build's first step: nothing where the workspace has no owner to build
 * under, or its drive holds exactly the repositories it connects; and
 * otherwise its builder opened on the drive, the repositories it no longer
 * connects pruned off it.
 */
export const driveBuildOpened = Effect.fn("web/driveBuildOpened")(function* (workspaceId: string) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return null;
  const [wanted, held] = yield* driveAsItStands(workspaceId, owner.value.userId);
  const wantedFolders = new Set(wanted.map((each) => workspaceFolderOf(each.fullName)));
  const prune = held.filter((folder) => !wantedFolders.has(folder));
  const missing = [...wantedFolders].filter((folder) => !held.includes(folder));

  if (prune.length === 0 && missing.length === 0) return null;
  const place = yield* builderOpened(workspaceId);
  yield* pruned(yield* Sandbox, place, workspaceId, prune);

  yield* Effect.logInfo(
    `a workspace's drive build opened: ${missing.length} repositories to copy, ${prune.length} pruned`,
  );

  return {
    workspaceId,
    ownerId: owner.value.userId,
    name: place.name,
    running: place.running,
    mark: randomUUID(),
  } satisfies DriveBuilder;
});

/** The round's credentials written at the builder's firewall, each repository's own read token for its clone alone. */
const credentialsWritten = (builder: DriveBuilder, credentials: readonly RepositoryCredential[]) =>
  Effect.flatMap(Sandbox, (api) =>
    sandboxFirewall(api).write(firewallSessionOf(runningOf(builder), builder.ownerId), {
      clones: credentials,
    }),
  );

/** Failures recorded against the drive, each with why, and each reported. */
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

/**
 * A round of the build started: the repositories the workspace connects
 * that the drive misses now, each one's read token written at the builder's
 * firewall and the copy started detached under the round's own run. Nothing
 * where the drive misses none, or where GitHub no longer reaches any it
 * misses, each of those recorded failed.
 */
export const driveRoundStarted = Effect.fn("web/driveRoundStarted")(function* (
  builder: DriveBuilder,
  round: number,
) {
  const [wanted, held] = yield* driveAsItStands(builder.workspaceId, builder.ownerId);
  const missing = wanted.filter((each) => !held.includes(workspaceFolderOf(each.fullName)));

  if (missing.length === 0) return null;
  const { reached, unreached } = yield* credentialsOf(builder.workspaceId, missing);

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
  yield* copiesStarted(yield* Sandbox, runningOf(builder), run, copies);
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
});

/** The outcomes a poll read that the round has not recorded yet, recorded: each landed one held, each failed one recorded with git's words and reported. */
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

/**
 * A round polled: the builder touched so it stands while the copy runs, its
 * credentials minted afresh where they grew old, and each outcome written
 * since the last poll recorded. A copy whose process died, or that ran past
 * the round's limit, ends the round, each repository it had not copied
 * recorded failed. A builder no longer up ends the build, reported, with no
 * repository blamed for it: whatever landed is on the drive, and the next
 * build finds it there.
 */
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

  yield* api.touch(builder.name);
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
});

/**
 * A build's last step, run however its others ended, an opening that failed
 * among them: the workspace's builder, where one stands, its credentials
 * taken off its firewall and its sandbox stopped and deleted, the drive
 * kept, so the drive is ready to fork. Note that it finds the builder by
 * the drive's name, since at most one build of a workspace runs at a time.
 */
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
