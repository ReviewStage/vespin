import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";

export interface SandboxedAgent {
  readonly machine?: AgentMachineKind | undefined;
  readonly inVm?: boolean | undefined;
}

export function runsInSandbox(agent: SandboxedAgent): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE || agent.inVm === true;
}

export function runsInDeviceVm(agent: SandboxedAgent): boolean {
  return agent.machine === AGENT_MACHINE.DEVICE && agent.inVm === true;
}
