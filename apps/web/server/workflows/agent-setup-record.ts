import type { AgentSetupRun } from "@repo/service/agents/agent-setup-record";
import { sleep } from "workflow";
import { pollDelay } from "./poll-delay.js";
import { workflowSteps } from "./workflow-steps.js";

async function agentSetupPolled(setup: AgentSetupRun): Promise<AgentSetupRun> {
  "use step";

  return workflowSteps().agentSetupPolled(setup);
}

export async function agentSetupRecord(started: AgentSetupRun): Promise<void> {
  "use workflow";

  let setup = started;

  for (let poll = 0; !setup.done; poll += 1) {
    await sleep(pollDelay(poll));
    setup = await agentSetupPolled(setup);
  }
}
