import type { AgentCopy } from "@repo/service/agents/agent-repository-copy";
import { getWorkflowMetadata, sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

function pollDelay(poll: number): number {
  return Math.min(30, 5 + 5 * poll) * 1000;
}

async function agentCopyStarted(
  agentId: string,
  userId: string,
  sessionId: string,
): Promise<AgentCopy | null> {
  "use step";

  return workflowSteps().agentCopyStarted(
    agentId,
    userId,
    sessionId,
    getWorkflowMetadata().workflowRunId,
  );
}

async function agentCopyPolled(copy: AgentCopy): Promise<AgentCopy> {
  "use step";

  return workflowSteps().agentCopyPolled(copy);
}

async function agentCopyEnded(copy: AgentCopy): Promise<void> {
  "use step";

  return workflowSteps().agentCopyEnded(copy);
}

export async function agentRepositoryCopy(
  agentId: string,
  userId: string,
  sessionId: string,
): Promise<void> {
  "use workflow";

  let copy = await agentCopyStarted(agentId, userId, sessionId);

  if (copy === null) return;

  try {
    for (let poll = 0; !copy.done; poll += 1) {
      await sleep(pollDelay(poll));
      copy = await agentCopyPolled(copy);
    }
  } finally {
    await agentCopyEnded(copy);
  }
}
