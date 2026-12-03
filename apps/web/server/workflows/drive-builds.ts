/**
 * drive-builds.ts -- a workspace's drive build started as its workflow's run, one at a time for each workspace.
 *
 * A run is started on the workflow by the id the Workflow SDK gives it
 * (`workflow-ids.ts`), which the build checks against the id it compiled
 * (`../workflow-bundle.ts`), so the routes that start a build need none of
 * the SDK's compiling. Each run takes its workspace's hook token
 * as it is admitted, so a start while a build of the workspace runs starts
 * nothing, and the build that runs finds what the drive misses itself.
 */

import { failureKind } from "@repo/runtime/effect";
import { WorkspaceDriveBuilds } from "@repo/service/agents/workspace-drive";
import { Effect, Layer } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { WORKFLOW_ID } from "./workflow-ids.js";

/** The token a workspace's build holds while it runs. */
function buildToken(workspaceId: string): string {
  return `workspace-drive:${workspaceId}`;
}

const buildStarted = (workspaceId: string) =>
  Effect.tryPromise(() =>
    start({ workflowId: WORKFLOW_ID.WORKSPACE_DRIVE_BUILD }, [workspaceId], {
      hook: { token: buildToken(workspaceId) },
    }),
  ).pipe(
    Effect.flatMap((run) => Effect.logInfo(`a workspace's drive build started: ${run.runId}`)),
    Effect.catch((failure) =>
      HookConflictError.is(failure.cause)
        ? Effect.logDebug("a workspace's drive build runs already")
        : Effect.logError(
            `a workspace's drive build was not started: ${failureKind(failure.cause)}`,
          ),
    ),
    Effect.annotateLogs({ workspaceId }),
  );

/** Drive builds started as workflow runs, as a Vercel deployment offers them. */
export const workspaceDriveBuildsLayer = Layer.succeed(WorkspaceDriveBuilds, {
  started: buildStarted,
});
