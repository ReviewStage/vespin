import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import {
  workspaceInstallScript,
  workspaceRepositoryRunAction,
  workspaceRepositorySetup,
} from "@repo/database/schemas";
import { workspaceSandboxSize } from "@repo/database/schemas/workspace-sandbox-size";
import { TOPIC } from "@repo/database/sync/notification";
import {
  memberSync,
  workspaceInstallScriptSync,
  workspaceRepositoryRunActionSync,
  workspaceRepositorySetupSync,
  workspaceSandboxSizeSync,
} from "@repo/database/sync/tables";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { and, eq } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

export const workspaceSandboxMovedRead = bindLiveRead(WORKSPACE_SANDBOX_MOVED_READ, {
  reads: [
    workspaceSandboxSizeSync,
    workspaceInstallScriptSync,
    workspaceRepositorySetupSync,
    workspaceRepositoryRunActionSync,
    memberSync,
  ],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, workspaceId }) => {
    const reached = workspaceReachableBy(userId, workspaceId);

    return {
      size: liveRowsStatement(
        WORKSPACE_SANDBOX_MOVED_READ.parts.size,
        {
          columns: {
            workspaceId: workspaceSandboxSize.organizationId,
            vcpus: workspaceSandboxSize.vcpus,
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(workspaceSandboxSize)
            .where(and(eq(workspaceSandboxSize.organizationId, workspaceId), reached)),
      ),
      install: liveRowsStatement(
        WORKSPACE_SANDBOX_MOVED_READ.parts.install,
        {
          columns: { id: workspaceInstallScript.organizationId },
          instants: { updatedAt: workspaceInstallScript.updatedAt },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(workspaceInstallScript)
            .where(and(eq(workspaceInstallScript.organizationId, workspaceId), reached)),
      ),
      setups: liveRowsStatement(
        WORKSPACE_SANDBOX_MOVED_READ.parts.setups,
        {
          columns: { id: workspaceRepositorySetup.id },
          instants: { updatedAt: workspaceRepositorySetup.updatedAt },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(workspaceRepositorySetup)
            .where(
              and(
                eq(workspaceRepositorySetup.organizationId, workspaceId),
                eq(workspaceRepositorySetup.kind, REPOSITORY_SCRIPT_KIND.SETUP),
                reached,
              ),
            ),
      ),
      runActions: liveRowsStatement(
        WORKSPACE_SANDBOX_MOVED_READ.parts.runActions,
        {
          columns: { id: workspaceRepositoryRunAction.id },
          instants: { updatedAt: workspaceRepositoryRunAction.updatedAt },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(workspaceRepositoryRunAction)
            .where(and(eq(workspaceRepositoryRunAction.organizationId, workspaceId), reached)),
      ),
    };
  },
  admit: admitWorkspaceMember,
});
