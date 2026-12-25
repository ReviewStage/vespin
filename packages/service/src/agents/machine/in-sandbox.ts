import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";

export interface SandboxedAgent {
  readonly machine?: AgentMachineKind | undefined;
  readonly sandboxProvider?: SandboxProviderKey | null | undefined;
}

export function runsOnHostVm(agent: SandboxedAgent): boolean {
  return agent.machine === AGENT_MACHINE.DEVICE && agent.sandboxProvider === SANDBOX_PROVIDER.HOST;
}

export function runsInSandbox(agent: SandboxedAgent): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE || runsOnHostVm(agent);
}

export function runsInCloudSandbox(agent: SandboxedAgent): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE;
}

const HOST_VM = { TAKES_WORKSPACE_SETUP: true } as const;

export function takesWorkspaceSetup(
  agent: Pick<SandboxedAgent, "sandboxProvider">,
  machine: AgentMachineKind,
): boolean {
  if (agent.sandboxProvider === SANDBOX_PROVIDER.HOST) return HOST_VM.TAKES_WORKSPACE_SETUP;

  return machine === AGENT_MACHINE.VERCEL;
}

export function takesPreviews(
  agent: Pick<SandboxedAgent, "sandboxProvider">,
  machine: AgentMachineKind,
): boolean {
  return machine === AGENT_MACHINE.VERCEL && agent.sandboxProvider !== SANDBOX_PROVIDER.HOST;
}
