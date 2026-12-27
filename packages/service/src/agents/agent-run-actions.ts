import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { listRunActions } from "@repo/database/models/workspace-sandbox-script-store";
import { RUN_ACTION_PLACE, runActionRunsIn } from "@repo/features/workspace-sandbox-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { repositoryFolderOf } from "./repository-folder.js";

export const cloudRunActionsOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "organizationId" | "repository" | "cwd">,
) {
  const db = yield* memberDb(userId);

  const saved = yield* db.requireRole(agent.organizationId, WORKSPACE_ROLE.MEMBER).pipe(
    Effect.flatMap(listRunActions),
    Effect.catchTags({
      WorkspaceUnreached: () => Effect.succeed([]),
      WorkspaceRoleRequired: () => Effect.succeed([]),
    }),
  );

  return saved
    .filter((action) => runActionRunsIn(action, RUN_ACTION_PLACE.CLOUD))
    .map((action) => ({ ...action, cwd: repositoryFolderOf(agent, action.repository) }));
});
