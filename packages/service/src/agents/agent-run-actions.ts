import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import type { Agent } from "@repo/database/models/agent-store";
import { readRunActions } from "@repo/database/models/workspace-sandbox-script-store";
import { RUN_ACTION_PLACE, runActionRunsIn } from "@repo/features/workspace-sandbox-setup-wire";
import { Effect } from "effect";
import { repositoryFolderOf } from "./repository-folder.js";

export const cloudRunActionsOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "id" | "organizationId" | "repository" | "cwd">,
) {
  const repositories = yield* readAgentRepositories(userId, agent.id);

  const actions = yield* Effect.forEach(
    repositories,
    ({ repository }) =>
      Effect.map(readRunActions(agent.organizationId, repository), (saved) =>
        saved.map((action) => ({ ...action, cwd: repositoryFolderOf(agent, repository) })),
      ),
    { concurrency: "unbounded" },
  );

  return actions.flat().filter((action) => runActionRunsIn(action, RUN_ACTION_PLACE.CLOUD));
});
