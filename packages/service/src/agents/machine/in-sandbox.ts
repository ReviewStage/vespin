import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { DEFAULT_SANDBOX_PROVIDER, SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";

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

export function sandboxProviderOfAgent(agent: SandboxedAgent): SandboxProviderKey | undefined {
  if (!runsInSandbox(agent)) return undefined;

  return agent.sandboxProvider ?? DEFAULT_SANDBOX_PROVIDER;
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
