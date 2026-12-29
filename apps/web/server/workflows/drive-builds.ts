import { WorkspaceDriveBuilds } from "@repo/service/agents/workspace-drive";
import type { SandboxProviderKey } from "@repo/wire";
import { Duration, Effect, Layer } from "effect";
import { WORKFLOW_ID } from "./workflow-ids.js";
import { workflowStarted } from "./workflow-start.js";

function buildToken(workspaceId: string): string {
  return `workspace-drive:${workspaceId}`;
}

const buildStarted = (
  workspaceId: string,
  provider: SandboxProviderKey,
  startsAfter: Duration.Duration,
) =>
  workflowStarted({
    workflowId: WORKFLOW_ID.WORKSPACE_DRIVE_BUILD,
    args: [workspaceId, provider, Duration.toMillis(startsAfter)],
    token: buildToken(workspaceId),
    label: "a workspace's drive build",
  }).pipe(Effect.asVoid, Effect.annotateLogs({ workspaceId, provider }));

export const workspaceDriveBuildsLayer = Layer.succeed(WorkspaceDriveBuilds, {
  started: buildStarted,
});
