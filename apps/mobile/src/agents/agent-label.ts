import type { ListedAgent } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ManagerNames } from "./manager-names.js";

const UNLISTED_AGENT = "Agent";

export interface AgentLabel {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
}

export function agentLabelOf(
  agent: ListedAgent | undefined,
  managerNames: ManagerNames,
): AgentLabel {
  return agent === undefined
    ? { name: UNLISTED_AGENT, harness: undefined, face: undefined }
    : { name: managerNames.nameOf(agent), harness: providerOf(agent.model), face: agent.face };
}
