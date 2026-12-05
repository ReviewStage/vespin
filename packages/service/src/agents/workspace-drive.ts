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

export interface ConnectedRepository {
  readonly fullName: string;
  readonly member: string | undefined;
}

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

const workspaceDriveWanted = Effect.fn("web/workspaceDriveWanted")(function* (workspaceId: string) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return [];

  return (yield* connectedRepositories(owner.value)).map((each) =>
    workspaceFolderOf(each.fullName),
  );
});

const UNREACHED = "the workspace's GitHub no longer reaches it";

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
  readonly started: (workspaceId: string) => Effect.Effect<void>;
}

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

export const workspaceDriveBuildStarted = (workspaceId: string) =>
  Effect.flatMap(WorkspaceDriveBuilds, (builds) =>
    afterResponse("a workspace's drive build", builds.started(workspaceId)),
  );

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
