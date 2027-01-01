import { queryBuilder } from "@repo/database/core/query";
import { CHOSEN_SANDBOX_VCPUS } from "@repo/database/models/workspace-sandbox-size-store";
import {
  workspaceInstallScript,
  workspaceRepositoryRunAction,
  workspaceRepositorySetup,
} from "@repo/database/schemas";
import { organization } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  organizationSync,
  workspaceInstallScriptSync,
  workspaceRepositoryRunActionSync,
  workspaceRepositorySetupSync,
} from "@repo/database/sync/tables";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const workspaceSandboxMovedRead = bindLiveRead(WORKSPACE_SANDBOX_MOVED_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [
    organizationSync,
    workspaceInstallScriptSync,
    workspaceRepositorySetupSync,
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
            workspaceId: organization.id,
            vcpus: sql<number>`${CHOSEN_SANDBOX_VCPUS}`,
          },
        },
        (selection) =>
          queryBuilder
            .select(selection)
            .from(organization)
            .where(and(eq(organization.id, workspaceId), isNotNull(CHOSEN_SANDBOX_VCPUS), reached)),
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
});
