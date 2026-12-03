/**
 * agent-repository-copy.ts -- the workflow that copies the repositories an agent's sandbox lacks into it in the background: the copy started detached, polled while the workflow sleeps between polls, and ended.
 *
 * The copy runs in the agent's own sandbox as a detached command, so the
 * agent works at once while each repository lands. Each poll keeps the
 * sandbox up while the copy runs and moves the agent's copy record on, which
 * its panel draws. The copy is ended however the polls end, so its
 * credentials leave the agent's firewall. Each step is `@repo/service`'s
 * (`agents/agent-repository-copy.ts`), run through the steps the Workflow
 * function installed (`workflow-steps.ts`), with this run's id as the
 * copy's run, so a step run twice starts one copy.
 */

import type { AgentCopy } from "@repo/service/agents/agent-repository-copy";
import { getWorkflowMetadata, sleep } from "workflow";
import { workflowSteps } from "./workflow-steps.js";

/** How long the workflow sleeps before its `poll`th poll: five seconds at first, so the first repositories show at once, growing to half a minute. */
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

/** An agent's sandbox given every repository its workspace connects: nothing where it holds them all, and otherwise a copy polled until it ends. */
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
