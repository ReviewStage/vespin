/**
 * workspace-drive.ts -- a workspace's one shared drive: its name, whether a build holds it, the repositories it should hold, and a build asked for where it misses any.
 *
 * Each workspace has one Vercel drive holding every repository it connects
 * at `/workspace/<owner>/<name>`, which a new cloud agent's sandbox forks so
 * it opens with every repository on disk. The drive is built on the side
 * (`workspace-drive-build.ts`, as a workflow's steps), never by a launch:
 * while a build's sandbox holds it read-write it is building, and no launch
 * forks it; otherwise it is ready, and a launch forks it whatever it still
 * misses. A build is asked for (`WorkspaceDriveBuilds`) wherever the drive
 * may miss what the workspace connects: as a repository is connected or
 * disconnected, at a launch that finds a repository the drive neither holds
 * nor failed lately to copy (`launchDriveBuilt`), and by the daily
 * reconcile. At most one build of a workspace runs at a time, so asking
 * while one runs starts none.
 */

import { createHash } from "node:crypto";
import {
  type BaseDriveWorkspace,
  baseDriveWorkspaceOfInstallation,
  workspaceDriveOwner,
} from "@repo/database/models/base-drive-repositories";
import {
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { type ListedSandbox, SANDBOX_STATUS, UP_STATUSES } from "@repo/sandbox";
import { Cause, Clock, Context, Data, Duration, Effect, ErrorReporter, Option } from "effect";
import { GitHubApp } from "../github/github-app.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

const REPOSITORY_DRIVE_PREFIX = "agent-base-drive-";

export const WORKSPACE_DRIVE = {
  NAME_PREFIX: "agent-workspace-drive-",
  MOUNT: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
  /** How long a repository a build failed to copy is left out of a launch's ask for another build; the daily reconcile tries it sooner. */
  FAILED_LATELY: Duration.hours(24),
} as const;

export const DRIVE_BROKEN = {
  REPOSITORY_FAILED: "repository_failed",
  BUILD_FAILED: "fill_failed",
} as const;

type DriveBroken = (typeof DRIVE_BROKEN)[keyof typeof DRIVE_BROKEN];

class WorkspaceDriveBroken extends Data.TaggedError("WorkspaceDriveBroken")<{
  readonly workspaceId: string;
  readonly broken: DriveBroken;
  readonly detail: string | undefined;
}> {
  override get message(): string {
    return `a workspace's drive is not whole (${this.broken}), so its agents copy what it misses themselves`;
  }

  override get [ErrorReporter.attributes]() {
    return {
      workspaceId: this.workspaceId,
      broken: this.broken,
      ...(this.detail === undefined ? undefined : { detail: this.detail }),
    };
  }
}

/** A drive that is not whole said in the log and reported, with what broke it. */
export function reportedBroken(
  workspaceId: string,
  broken: DriveBroken,
  detail?: string,
): Effect.Effect<void> {
  const why = detail === undefined ? "" : ` (${detail})`;

  return Effect.andThen(
    Effect.logError(`a workspace's drive is not whole: ${broken}${why}`).pipe(
      Effect.annotateLogs({ workspaceId, broken }),
    ),
    ErrorReporter.report(Cause.fail(new WorkspaceDriveBroken({ workspaceId, broken, detail }))),
  );
}

export const DRIVE_STATE = { READY: "ready", BUILDING: "building" } as const;

export type DriveState = (typeof DRIVE_STATE)[keyof typeof DRIVE_STATE];

export function workspaceDriveName(workspaceId: string): string {
  const digest = createHash("sha256").update(workspaceId).update("\0").digest("hex");

  return `${WORKSPACE_DRIVE.NAME_PREFIX}${digest.slice(0, 32)}`;
}

/** The drive's state as its builder's sandbox, named as the drive is, stands: building while it is up or stopping, and ready otherwise. */
export function driveStateOf(builder: ListedSandbox | undefined): DriveState {
  if (builder === undefined) return DRIVE_STATE.READY;

  return UP_STATUSES.has(builder.status) || builder.status === SANDBOX_STATUS.STOPPING
    ? DRIVE_STATE.BUILDING
    : DRIVE_STATE.READY;
}

export function baseDriveName(workspaceId: string, fullName: string): string {
  const digest = createHash("sha256")
    .update(workspaceId)
    .update("\0")
    .update(fullName.toLowerCase())
    .update("\0")
    .digest("hex");

  return `${REPOSITORY_DRIVE_PREFIX}${digest.slice(0, 32)}`;
}

export function workspaceFolderOf(fullName: string): string {
  return fullName.toLowerCase();
}

/** A repository the workspace connects: as GitHub spells it, and the member whose own token reaches it, where only theirs does. */
export interface ConnectedRepository {
  readonly fullName: string;
  readonly member: string | undefined;
}

/** Every repository the workspace connects: its installation's as GitHub lists them now, then those members added on their own tokens. */
export const connectedRepositories = (workspace: BaseDriveWorkspace) =>
  Effect.gen(function* () {
    const listed = yield* (yield* GitHubApp).workspaceRepositories(workspace.workspaceId);

    const installed: ConnectedRepository[] = Option.getOrElse(listed, () => []).map(
      (repository) => ({ fullName: repository.fullName, member: undefined }),
    );

    const seen = new Set(installed.map((each) => workspaceFolderOf(each.fullName)));
    const added = yield* listWorkspaceTokenRepositories(workspace.userId, workspace.workspaceId);

    const onTokens = added
      .filter((row) => !seen.has(workspaceFolderOf(row.repository)))
      .map((row) => ({ fullName: row.repository, member: row.addedByUserId }));

    return [...installed, ...onTokens];
  });

/** The drive's folders of every repository the workspace connects; none where it has no owner to read them under. */
const workspaceDriveWanted = Effect.fn("web/workspaceDriveWanted")(function* (workspaceId: string) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return [];

  return (yield* connectedRepositories(owner.value)).map((each) =>
    workspaceFolderOf(each.fullName),
  );
});

const UNREACHED = "the workspace's GitHub no longer reaches it";

/**
 * Each repository's read token, minted now; those GitHub would not mint
 * answered apart with why, each alone, so one repository GitHub would not
 * answer for leaves the rest to copy.
 */
export const credentialsOf = (workspaceId: string, repositories: readonly ConnectedRepository[]) =>
  Effect.gen(function* () {
    const app = yield* GitHubApp;

    const minted = yield* Effect.forEach(
      repositories,
      (each) =>
        app.repositoryReadToken(workspaceId, each.fullName, each.member).pipe(
          Effect.map((token) =>
            Option.isSome(token)
              ? { each, token: token.value, why: undefined }
              : { each, token: undefined, why: UNREACHED },
          ),
          Effect.catch((failure) =>
            Effect.succeed({
              each,
              token: undefined,
              why: `GitHub could not be read for it: ${failure._tag}`,
            }),
          ),
        ),
      { concurrency: "unbounded" },
    );

    return {
      reached: minted.flatMap(({ each, token }) => (token === undefined ? [] : [{ each, token }])),
      unreached: minted.flatMap(({ each, why }) => (why === undefined ? [] : [{ each, why }])),
    };
  });

interface WorkspaceDriveBuildsService {
  /** A build of the workspace's drive started, unless one runs already. */
  readonly started: (workspaceId: string) => Effect.Effect<void>;
}

/**
 * Where a build of a workspace's drive is started: the drive's workflow on
 * a Vercel deployment, which the web runtime provides, and nowhere by
 * default, as in a test or a local run, which says so in the log.
 */
export const WorkspaceDriveBuilds = Context.Reference<WorkspaceDriveBuildsService>(
  "@repo/service/WorkspaceDriveBuilds",
  {
    defaultValue: () => ({
      started: (workspaceId) =>
        Effect.logDebug("a workspace's drive is built only on a Vercel deployment").pipe(
          Effect.annotateLogs({ workspaceId }),
        ),
    }),
  },
);

/** A build of the workspace's drive started past the answer, unless one runs already. */
export const workspaceDriveBuildStarted = (workspaceId: string) =>
  Effect.flatMap(WorkspaceDriveBuilds, (builds) =>
    afterResponse("a workspace's drive build", builds.started(workspaceId)),
  );

/** A build started, past the answer, of the drive of the workspace the installation connects, whose repositories it reaches changed; nothing where it connects none. */
export const installationDriveBuilt = (installationId: number) =>
  Effect.flatMap(
    Effect.orElseSucceed(
      Effect.tapError(baseDriveWorkspaceOfInstallation(installationId), logStoreFailure),
      () => Option.none(),
    ),
    (workspace) =>
      Option.isNone(workspace)
        ? Effect.void
        : workspaceDriveBuildStarted(workspace.value.workspaceId),
  );

/**
 * Whether the workspace's drive misses a repository the workspace connects
 * that no build failed to copy lately, read as GitHub lists them now; never
 * where they could not be read.
 */
const driveMissesAny = (workspaceId: string) =>
  Effect.gen(function* () {
    const since = new Date(
      (yield* Clock.currentTimeMillis) - Duration.toMillis(WORKSPACE_DRIVE.FAILED_LATELY),
    );

    const held = new Set(yield* workspaceDriveRepositories(workspaceId));

    const failed = new Set(
      (yield* workspaceDriveFailures(workspaceId, since)).map((each) => each.repository),
    );

    const wanted = yield* workspaceDriveWanted(workspaceId);

    return wanted.some((folder) => !held.has(folder) && !failed.has(folder));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`a workspace's drive was not compared: ${failure._tag}`), false),
    ),
  );

/**
 * A cloud agent's launch opening a sandbox of its own in the workspace its
 * checkout read: that workspace's drive built, past the answer, where it
 * misses a repository the workspace connects that no build failed to copy
 * lately, so a later launch forks it on disk. Note that no launch waits on
 * the build, and that one finding a repository a build failed to copy
 * asks for none, since it would only fail the same way again: the daily
 * reconcile tries it. Nothing where the runtime offers no GitHub App to list
 * the workspace's repositories with.
 */
export const launchDriveBuilt = Effect.fn("web/launchDriveBuilt")(function* (workspaceId: string) {
  const app = yield* Effect.serviceOption(GitHubApp);

  if (Option.isNone(app)) return;
  yield* afterResponse(
    "a launch's workspace drive build",
    Effect.gen(function* () {
      if (!(yield* driveMissesAny(workspaceId))) return;
      yield* (yield* WorkspaceDriveBuilds).started(workspaceId);
    }).pipe(Effect.provideService(GitHubApp, app.value)),
  );
});
