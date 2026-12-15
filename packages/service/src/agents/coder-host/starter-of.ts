import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { Effect, Option } from "effect";

export const starterOf = (agent: Agent) =>
  Effect.gen(function* () {
    if (agent.startedByAgentId === null) return Option.none<Agent>();
    const starter = yield* readAgent(agent.userId, agent.startedByAgentId);

    return Option.filter(
      starter,
      (found) => found.archivedAt === null && found.organizationId === agent.organizationId,
    );
  });
