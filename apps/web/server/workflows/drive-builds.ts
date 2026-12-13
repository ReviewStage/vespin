import { failureKind } from "@repo/runtime/effect";
import { WorkspaceDriveBuilds } from "@repo/service/agents/workspace-drive";
import type { SandboxProviderKey } from "@repo/wire";
import { Effect, Layer } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { WORKFLOW_ID } from "./workflow-ids.js";

function buildToken(workspaceId: string): string {
  return `workspace-drive:${workspaceId}`;
}

const buildStarted = (workspaceId: string, provider: SandboxProviderKey) =>
  Effect.tryPromise(() =>
    start({ workflowId: WORKFLOW_ID.WORKSPACE_DRIVE_BUILD }, [workspaceId, provider], {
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
    Effect.annotateLogs({ workspaceId, provider }),
  );

export const workspaceDriveBuildsLayer = Layer.succeed(WorkspaceDriveBuilds, {
  started: buildStarted,
});
