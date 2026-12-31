import { queryBuilder } from "@repo/database/core/query";
import { workspaceInstallScript, workspaceRepositoryRunAction } from "@repo/database/schemas";
import { workspaceRepository } from "@repo/database/schemas/workspace-repository";
import { workspaceSandboxSize } from "@repo/database/schemas/workspace-sandbox-size";
import { TOPIC } from "@repo/database/sync/notification";
import {
  workspaceInstallScriptSync,
  workspaceRepositoryRunActionSync,
  workspaceRepositorySync,
  workspaceSandboxSizeSync,
} from "@repo/database/sync/tables";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const workspaceSandboxMovedRead = bindLiveRead(WORKSPACE_SANDBOX_MOVED_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [
    workspaceSandboxSizeSync,
    workspaceInstallScriptSync,
    workspaceRepositorySync,
    workspaceRepositoryRunActionSync,
  ],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ workspaceId }, reached) => {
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
          columns: { id: workspaceRepository.id },
          instants: {
            updatedAt: sql<Date>`coalesce(${workspaceRepository.setupUpdatedAt}, ${workspaceRepository.updatedAt})`,
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(workspaceRepository)
            .where(
              and(
                eq(workspaceRepository.organizationId, workspaceId),
                isNotNull(workspaceRepository.setupScript),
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
});
