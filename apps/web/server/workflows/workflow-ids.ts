/**
 * workflow-ids.ts -- each workflow's id, as the Workflow SDK names a workflow function by its file and name, which a start names it by.
 *
 * The web build checks each against the ids the SDK compiled
 * (`../workflow-bundle.ts`), so a workflow moved or renamed fails the build
 * rather than every start of it.
 */

export const WORKFLOW_ID = {
  WORKSPACE_DRIVE_BUILD: "workflow//./server/workflows/workspace-drive-build//workspaceDriveBuild",
  AGENT_REPOSITORY_COPY: "workflow//./server/workflows/agent-repository-copy//agentRepositoryCopy",
} as const;
