import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { type Agent, listAgentsOfDeletedWorkspace } from "@repo/database/models/agent-store";
import { listMemories, MEMORY_SCOPE } from "@repo/database/models/memory-store";
import { latestTurnsOfReached } from "@repo/database/models/message-reads";
import { deleteWorkspaceRows } from "@repo/database/models/organization-store";
import { storeWriter } from "@repo/database/models/writer";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { everyTurnStoppedByStarter } from "../agents/coder-host/stop.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { SERVER_WORKSPACE_MEMBER_ACTION } from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { revokeIntegrationGrant } from "../integrations/integration-connect.js";
import { readWorkspaceIntegrationConnections } from "../integrations/integration-store.js";
import { workspaceAs } from "./workspace-access.js";
import { afterWorkspaceDeletion, beforeWorkspaceDeletion } from "./workspace-deletion.js";
import { endedGrantResultsPurged, memberChanged } from "./workspace-member-operations.js";
import { listMembers } from "./workspace-members.js";

const DELETE_AGENTS_PAGE = 100;

const STOPPER = storeWriter({ tools: CODER_TOOL_SET });

const workspaceAgentsToStop = Effect.fn("web/workspaceAgentsToStop")(function* (
  workspaceId: string,
) {
  const agents: Agent[] = [];

  for (;;) {
    const page = yield* hostedStoreOrUnavailable(
      listAgentsOfDeletedWorkspace(workspaceId, {
        offset: agents.length,
        limit: DELETE_AGENTS_PAGE,
      }),
    );

    agents.push(...page);

    if (page.length < DELETE_AGENTS_PAGE) return agents;
  }
});

const agentsKeeping = Effect.fn("web/agentsKeeping")(function* (
  db: MemberDatabase,
  workspaceId: string,
  agents: readonly Agent[],
) {
  const chiefs = agents.filter(isChiefOfStaff);

  if (chiefs.length === 0) return agents;

  const turned = yield* hostedStoreOrUnavailable(
    latestTurnsOfReached(chiefs.map((chief) => chief.conversationId)),
  );

  const remembering = yield* Effect.forEach(chiefs, (chief) =>
    Effect.map(
      hostedStoreOrUnavailable(
        listMemories(db, workspaceId, { kind: MEMORY_SCOPE.MANAGER, managerId: chief.id }),
      ),
      (kept) => (kept.length > 0 ? [chief.id] : []),
    ),
  );

  const used = new Set(remembering.flat());

  return agents.filter(
    (agent) => !isChiefOfStaff(agent) || turned.has(agent.conversationId) || used.has(agent.id),
  );
});

export const workspaceDelete = Effect.fn("web/workspaceDelete")(function* (
  db: MemberDatabase,
  workspaceId: string,
  ifAlone: boolean,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.OWNER);
  const { workspace } = scoped;

  if (workspace.personal === true) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const agents = yield* workspaceAgentsToStop(workspace.id);

  if (ifAlone) {
    const members = yield* hostedStoreOrUnavailable(listMembers(workspace.id));

    const kept = yield* agentsKeeping(db, workspace.id, agents);

    if (kept.length > 0 || members.some((member) => member.userId !== db.userId)) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }
  }

  yield* everyTurnStoppedByStarter(STOPPER, agents);
  const pending = yield* hostedStoreOrUnavailable(beforeWorkspaceDeletion(workspace.id));
  const grants = yield* hostedStoreOrUnavailable(readWorkspaceIntegrationConnections(workspace.id));
  yield* endedGrantResultsPurged(grants);
  const deleted = yield* hostedStoreOrUnavailable(deleteWorkspaceRows(scoped, ifAlone));

  if (!deleted) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* afterWorkspaceDeletion(pending).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("A deletion's settling failed after its row was deleted", cause),
    ),
  );
  yield* Effect.forEach(grants, revokeIntegrationGrant, { discard: true });
  yield* memberChanged(db.userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.DELETE);

  return { workspaceId: workspace.id };
});
