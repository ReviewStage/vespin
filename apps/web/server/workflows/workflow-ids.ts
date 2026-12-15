export const WORKFLOW_ID = {
  WORKSPACE_DRIVE_BUILD: "workflow//./server/workflows/workspace-drive-build//workspaceDriveBuild",
  AGENT_REPOSITORY_COPY: "workflow//./server/workflows/agent-repository-copy//agentRepositoryCopy",
  AGENT_SETUP_RECORD: "workflow//./server/workflows/agent-setup-record//agentSetupRecord",
  HOST_SEED_BUILD: "workflow//./server/workflows/host-seed-build//hostSeedBuild",
  TURN_SETTLED: "workflow//./server/workflows/turn-settled//turnSettled",
} as const;
