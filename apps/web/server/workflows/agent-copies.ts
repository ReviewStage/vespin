import { AgentRepositoryCopies } from "@repo/service/agents/agent-repository-copy";
import { Effect, Layer } from "effect";
import { WORKFLOW_ID } from "./workflow-ids.js";
import { workflowStarted } from "./workflow-start.js";

function copyToken(agentId: string, sessionId: string): string {
  return `agent-repository-copy:${agentId}:${sessionId}`;
}

const copyStarted = (agentId: string, userId: string, sessionId: string) =>
  workflowStarted({
    workflowId: WORKFLOW_ID.AGENT_REPOSITORY_COPY,
    args: [agentId, userId, sessionId],
    token: copyToken(agentId, sessionId),
    label: "an agent's repository copy",
  }).pipe(Effect.annotateLogs({ agentId }));

export const agentRepositoryCopiesLayer = Layer.succeed(AgentRepositoryCopies, {
  inBackground: true,
  started: copyStarted,
});
