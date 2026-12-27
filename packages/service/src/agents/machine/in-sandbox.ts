import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { and, eq, type SQL, sql } from "drizzle-orm";

export interface SandboxedAgent {
  readonly machine?: AgentMachineKind | undefined;
  readonly sandboxProvider?: SandboxProviderKey | null | undefined;
}

export function runsOnHostVm(agent: SandboxedAgent): boolean {
  return agent.machine === AGENT_MACHINE.DEVICE && agent.sandboxProvider === SANDBOX_PROVIDER.HOST;
}

export const RUNS_ON_HOST_VM: SQL<boolean> = sql<boolean>`coalesce(${and(
  eq(agentTable.machine, AGENT_MACHINE.DEVICE),
  eq(agentTable.sandboxProvider, SANDBOX_PROVIDER.HOST),
)}, false)`;

export function runsInSandbox(agent: SandboxedAgent): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE || runsOnHostVm(agent);
}

export function runsInCloudSandbox(agent: SandboxedAgent): boolean {
  return agent.machine !== AGENT_MACHINE.DEVICE;
}

export function takesWorkspaceSetup(
  agent: Pick<SandboxedAgent, "sandboxProvider">,
  machine: AgentMachineKind,
): boolean {
  return agent.sandboxProvider === SANDBOX_PROVIDER.HOST || machine === AGENT_MACHINE.VERCEL;
}

export function takesPreviews(
  agent: Pick<SandboxedAgent, "sandboxProvider">,
  machine: AgentMachineKind,
): boolean {
  return machine === AGENT_MACHINE.VERCEL && agent.sandboxProvider !== SANDBOX_PROVIDER.HOST;
}
