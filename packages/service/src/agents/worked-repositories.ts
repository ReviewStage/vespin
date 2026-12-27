import { memberDb } from "@repo/database/core/scoped-db";
import {
  type AgentRepositoryEntry,
  readAgentRepositories,
} from "@repo/database/models/agent-repositories";
import { type Agent, worksAcrossWorkspace } from "@repo/database/models/agent-store";
import { listRepositorySetups } from "@repo/database/models/workspace-sandbox-script-store";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { sameRepository } from "@repo/wire";
import { Effect } from "effect";
import { connectedRepositories } from "./workspace-drive.js";

type RepositoriesOf = Pick<Agent, "id" | "userId" | "organizationId" | "kind" | "repository">;

export const workedRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: RepositoriesOf,
) {
  const recorded = yield* readAgentRepositories(userId, agent.id);

  if (!worksAcrossWorkspace(agent)) return recorded;

  const connected = yield* connectedRepositories({
    workspaceId: agent.organizationId,
    userId: agent.userId,
  });

  return connected.map(
    ({ fullName }): AgentRepositoryEntry =>
      recorded.find((each) => sameRepository(each.repository, fullName)) ?? {
        repository: fullName,
        baseBranch: null,
        headBranch: null,
        pullRequest: null,
      },
  );
});

export const savedSetups = (agent: Pick<Agent, "userId" | "organizationId">) =>
  Effect.gen(function* () {
    const member = yield* memberDb(agent.userId);

    const saved = yield* listRepositorySetups(
      yield* member.requireRole(agent.organizationId, WORKSPACE_ROLE.MEMBER),
    );

    return saved.filter(({ kind }) => kind === REPOSITORY_SCRIPT_KIND.SETUP);
  }).pipe(
    Effect.catchTags({
      WorkspaceUnreached: () => Effect.succeed([]),
      WorkspaceRoleRequired: () => Effect.succeed([]),
    }),
  );
