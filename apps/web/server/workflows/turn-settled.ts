import type { SettledAgentTurn } from "@repo/database/models/writer";
import {
  createTurnSettledWorkflow,
  type TurnSettledReport,
} from "@repo/durable-agent/vercel-workflow";
import { workflowSteps } from "./workflow-steps.js";

async function turnSettledStepRan(turn: SettledAgentTurn, name: string): Promise<void> {
  "use step";

  return workflowSteps().turnSettledStepRan(turn, name);
}

const settled = createTurnSettledWorkflow({ runStep: turnSettledStepRan });

export async function turnSettled(
  turn: SettledAgentTurn,
  names: readonly string[],
): Promise<TurnSettledReport> {
  "use workflow";

  return settled(turn, names);
}
