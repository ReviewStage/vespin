import { createHash } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type BaseDriveWorkspace,
  baseDriveWorkspaceOfInstallation,
  workspaceDriveOwner,
} from "@repo/database/models/base-drive-repositories";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  forgetWorkspaceDriveRepositories,
  recordWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { causeKind } from "@repo/runtime/effect";
import {
  deletedIfStill,
  filledDrive,
  isSandboxError,
  type ListedSandbox,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxError,
  SandboxUnavailable,
  UP_STATUSES,
} from "@repo/sandbox";
import {
  Cause,
  Context,
  Data,
  DateTime,
  Duration,
  Effect,
  ErrorReporter,
  Layer,
  Option,
  Predicate,
} from "effect";
import { bookSandboxUsageCheck } from "../billing/usage-queues.js";
import { GitHubApp } from "../github/github-app.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { ORGANIZATION_TAG } from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";
import {
  firewallSessionOf,
  repositoryFirewallOver,
  repositorySandboxOver,
  type SandboxRunner,
} from "./machine/sandbox-checkout.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import {
  prunedWorkspaceFolders,
  type RepositorySandbox,
  syncedWorkspaceRepositories,
} from "./repository-shell.js";

const REPOSITORY_DRIVE_PREFIX = "agent-base-drive-";

export const WORKSPACE_DRIVE = {
  NAME_PREFIX: "agent-workspace-drive-",
  MOUNT: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
  BATCH: 16,
  DEADLINE: Duration.minutes(10),
} as const;

interface WorkspaceDriveFillsService {
  readonly run: SandboxRunner;
  readonly image: Effect.Effect<string, unknown>;
}

export class WorkspaceDriveFills extends Context.Service<
  WorkspaceDriveFills,
  WorkspaceDriveFillsService
>()("WorkspaceDriveFills") {}

export function workspaceDriveFillsLayer(
  run: SandboxRunner,
): Layer.Layer<WorkspaceDriveFills, never, AgentImage> {
  return Layer.effect(
    WorkspaceDriveFills,
    Effect.map(AgentImage, (agentImage) => ({ run, image: agentImage.reference })),
  );
}

export const DRIVE_BROKEN = {
  REPOSITORY_FAILED: "repository_failed",
  FILL_FAILED: "fill_failed",
  UNFINISHED: "unfinished",
} as const;

type DriveBroken = (typeof DRIVE_BROKEN)[keyof typeof DRIVE_BROKEN];

class WorkspaceDriveBroken extends Data.TaggedError("WorkspaceDriveBroken")<{
  readonly workspaceId: string;
  readonly broken: DriveBroken;
  readonly detail: string | undefined;
}> {
  override get message(): string {
    return `a workspace's drive is not whole (${this.broken}), so its agents start from the image and clone`;
  }

  override get [ErrorReporter.attributes]() {
    return {
      workspaceId: this.workspaceId,
      broken: this.broken,
      ...(this.detail === undefined ? undefined : { detail: this.detail }),
    };
  }
}

class WorkspaceDriveDeadline extends Data.TaggedError("WorkspaceDriveDeadline")<{
  readonly workspaceId: string;
  readonly landed: number;
}> {
  override get message(): string {
    return "a workspace's drive fill ran past its deadline";
  }
}

/**
 * Whether a fill was cut off at its deadline having landed a repository,
 * so another round clones only the rest and is sure to come nearer whole;
 * a round that landed nothing would only fail the same way again.
 */
export function cutOffWithProgress(cause: Cause.Cause<unknown>): boolean {
  const failure = Cause.squash(cause);

  return failure instanceof WorkspaceDriveDeadline && failure.landed > 0;
}

const isSandboxFailure = (failure: unknown): failure is SandboxError =>
  Predicate.hasProperty(failure, "_tag") &&
  Predicate.isString(failure._tag) &&
  isSandboxError({ _tag: failure._tag });

/**
 * Why a fill failed, as a log line may say it: a sandbox failure's own
 * message, which names the call and what Vercel answered with its secrets
 * redacted, and any other failure's kind alone.
 */
export function brokenDetail(cause: Cause.Cause<unknown>): string {
  const failure = Cause.squash(cause);

  return isSandboxFailure(failure) ? failure.message : causeKind(cause);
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

export const DRIVE_STATE = { READY: "ready", FILLING: "filling", WANTED: "wanted" } as const;

type DriveRead =
  | { readonly state: typeof DRIVE_STATE.READY }
  | { readonly state: typeof DRIVE_STATE.FILLING }
  | { readonly state: typeof DRIVE_STATE.WANTED; readonly stale: ListedSandbox };

interface HeldRepository {
  readonly fullName: string;
  readonly member: string | undefined;
}

export function workspaceDriveName(workspaceId: string): string {
  const digest = createHash("sha256").update(workspaceId).update("\0").digest("hex");

  return `${WORKSPACE_DRIVE.NAME_PREFIX}${digest.slice(0, 32)}`;
}

function stillFilling(found: ListedSandbox): boolean {
  return UP_STATUSES.has(found.status) || found.status === SANDBOX_STATUS.STOPPING;
}

export function readOf(found: ListedSandbox | undefined): DriveRead {
  if (found === undefined) return { state: DRIVE_STATE.READY };

  if (stillFilling(found)) return { state: DRIVE_STATE.FILLING };

  return { state: DRIVE_STATE.WANTED, stale: found };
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

const heldRepositories = (workspace: BaseDriveWorkspace) =>
  Effect.gen(function* () {
    const listed = yield* (yield* GitHubApp).workspaceRepositories(workspace.workspaceId);

    const installed: HeldRepository[] = Option.getOrElse(listed, () => []).map((repository) => ({
      fullName: repository.fullName,
      member: undefined,
    }));

    const seen = new Set(installed.map((each) => workspaceFolderOf(each.fullName)));
    const added = yield* listWorkspaceTokenRepositories(workspace.userId, workspace.workspaceId);

    const onTokens = added
      .filter((row) => !seen.has(workspaceFolderOf(row.repository)))
      .map((row) => ({ fullName: row.repository, member: row.addedByUserId }));

    return [...installed, ...onTokens];
  });

export const workspaceDriveWanted = Effect.fn("web/workspaceDriveWanted")(function* (
  workspaceId: string,
) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return [];

  return (yield* heldRepositories(owner.value)).map((each) => workspaceFolderOf(each.fullName));
});

const reportedFailed = (workspaceId: string) => (cause: Cause.Cause<unknown>) =>
  Cause.hasInterruptsOnly(cause)
    ? Effect.failCause(cause)
    : reportedBroken(workspaceId, DRIVE_BROKEN.REPOSITORY_FAILED, brokenDetail(cause));

/**
 * A batch of the held repositories synced onto the drive, each pushed onto
 * `landed` as its clone lands, so a fill cut off at its deadline records
 * every repository it cloned.
 */
const heldBatch = (
  sandbox: RepositorySandbox,
  workspaceId: string,
  held: readonly HeldRepository[],
  landed: string[],
) =>
  Effect.gen(function* () {
    const app = yield* GitHubApp;

    const reached = yield* Effect.forEach(
      held,
      (each) =>
        app
          .repositoryReadToken(workspaceId, each.fullName, each.member)
          .pipe(
            Effect.catchCause((cause) =>
              Effect.as(reportedFailed(workspaceId)(cause), Option.none()),
            ),
          ),
      { concurrency: "unbounded" },
    );

    const batch = reached.flatMap((each) =>
      Option.isNone(each)
        ? []
        : [
            {
              fullName: each.value.repository.fullName,
              branch: each.value.repository.defaultBranch,
              folder: workspaceFolderOf(each.value.repository.fullName),
              token: each.value.bearer.token,
              access: each.value.access,
            },
          ],
    );

    if (batch.length === 0) return;

    const failed = yield* syncedWorkspaceRepositories(sandbox, batch, (folder) =>
      Effect.sync(() => void landed.push(folder)),
    );

    yield* Effect.forEach(
      failed,
      () => reportedBroken(workspaceId, DRIVE_BROKEN.REPOSITORY_FAILED, "the sync failed"),
      { discard: true },
    );
  });

const lockedFill = <E, R, E2, R2>(
  run: SandboxRunner,
  image: string,
  workspace: BaseDriveWorkspace,
  steps: (sandbox: RepositorySandbox) => Effect.Effect<void, E, R>,
  whole: Effect.Effect<void, E2, R2>,
) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const name = workspaceDriveName(workspace.workspaceId);
    const read = readOf(yield* api.get(name));

    if (read.state === DRIVE_STATE.FILLING) return false;

    if (read.state === DRIVE_STATE.WANTED && !(yield* deletedIfStill(read.stale))) return false;
    const context = yield* Effect.context<DatabaseServices>();
    let cutOff = false;

    yield* recordSandboxOwner({
      sandboxName: name,
      organizationId: workspace.workspaceId,
      agentId: null,
      userId: null,
      createdAt: yield* DateTime.nowAsDate,
    });
    yield* bookSandboxUsageCheck(name).pipe(
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: "its usage check was not booked" }),
      ),
    );

    const filled = yield* filledDrive(
      {
        name,
        drive: name,
        at: WORKSPACE_DRIVE.MOUNT,
        image,
        vcpus: SANDBOX_SIZE.VCPUS,
        tags: { [ORGANIZATION_TAG]: workspace.workspaceId },
      },
      (running) =>
        steps(
          repositorySandboxOver(
            api,
            running,
            run,
            repositoryFirewallOver(api, context, firewallSessionOf(running, workspace.userId), {}),
          ),
        ).pipe(
          Effect.timeoutOrElse({
            duration: WORKSPACE_DRIVE.DEADLINE,
            orElse: () =>
              Effect.sync(() => {
                cutOff = true;
              }),
          }),
        ),
    );

    if (!filled) return false;
    yield* whole;

    if (cutOff) {
      return yield* new WorkspaceDriveDeadline({ workspaceId: workspace.workspaceId, landed: 0 });
    }

    return true;
  });

export const fillWorkspaceDrive = Effect.fn("web/fillWorkspaceDrive")(function* (
  run: SandboxRunner,
  image: string,
  workspace: BaseDriveWorkspace,
  repositories: readonly string[],
) {
  const wanted = new Set(repositories.map(workspaceFolderOf));
  const reached = yield* heldRepositories(workspace);
  const adding = reached.filter((held) => wanted.has(workspaceFolderOf(held.fullName)));
  const landed: string[] = [];

  const filled = yield* lockedFill(
    run,
    image,
    workspace,
    (sandbox) =>
      Effect.gen(function* () {
        for (let at = 0; at < adding.length; at += WORKSPACE_DRIVE.BATCH) {
          const batch = adding.slice(at, at + WORKSPACE_DRIVE.BATCH);
          yield* heldBatch(sandbox, workspace.workspaceId, batch, landed);
        }
      }),
    Effect.flatMap(DateTime.nowAsDate, (now) =>
      recordWorkspaceDriveRepositories(workspace.workspaceId, landed, now),
    ),
  ).pipe(
    // Note that the deadline says how many repositories the round landed, so a round with progress goes on (`cutOffWithProgress`).
    Effect.mapError((failure) =>
      failure instanceof WorkspaceDriveDeadline
        ? new WorkspaceDriveDeadline({ workspaceId: failure.workspaceId, landed: landed.length })
        : failure,
    ),
  );

  return filled ? landed : false;
});

export const pruneWorkspaceDriveTo = Effect.fn("web/pruneWorkspaceDriveTo")(function* (
  run: SandboxRunner,
  image: string,
  workspace: BaseDriveWorkspace,
  keep: readonly string[],
) {
  const kept = new Set(keep);

  return yield* lockedFill(
    run,
    image,
    workspace,
    (sandbox) => prunedWorkspaceFolders(sandbox, keep),
    Effect.flatMap(workspaceDriveRepositories(workspace.workspaceId), (recorded) =>
      forgetWorkspaceDriveRepositories(
        workspace.workspaceId,
        recorded.filter((repository) => !kept.has(repository)),
      ),
    ),
  );
});

const pruneWorkspaceDrive = Effect.fn("web/pruneWorkspaceDrive")(function* (
  run: SandboxRunner,
  image: string,
  workspace: BaseDriveWorkspace,
) {
  const keep = (yield* heldRepositories(workspace)).map((held) => workspaceFolderOf(held.fullName));

  return yield* pruneWorkspaceDriveTo(run, image, workspace, keep);
});

const prunedFor = (workspace: Option.Option<BaseDriveWorkspace>) =>
  Effect.gen(function* () {
    const fills = yield* Effect.serviceOption(WorkspaceDriveFills);
    const sandbox = yield* Effect.serviceOption(Sandbox);

    if (Option.isNone(fills) || Option.isNone(sandbox) || Option.isNone(workspace)) return;
    const { run, image } = fills.value;
    yield* afterResponse(
      "A workspace's drive",
      Effect.flatMap(image, (reference) =>
        pruneWorkspaceDrive(run, reference, workspace.value),
      ).pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : reportedBroken(
                workspace.value.workspaceId,
                DRIVE_BROKEN.FILL_FAILED,
                brokenDetail(cause),
              ),
        ),
        Effect.provideService(Sandbox, sandbox.value),
      ),
    );
  });

export const workspaceDrivePruned = (workspaceId: string) =>
  Effect.flatMap(
    Effect.orElseSucceed(Effect.tapError(workspaceDriveOwner(workspaceId), logStoreFailure), () =>
      Option.none(),
    ),
    prunedFor,
  );

export const installationDrivePruned = (installationId: number) =>
  Effect.flatMap(
    Effect.orElseSucceed(
      Effect.tapError(baseDriveWorkspaceOfInstallation(installationId), logStoreFailure),
      () => Option.none(),
    ),
    prunedFor,
  );
