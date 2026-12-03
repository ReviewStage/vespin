import {
  type AgentSandbox,
  SANDBOX_STATE,
  type SandboxState,
} from "@repo/features/agent-sandbox-wire";

const BOOT_STALL_MS = 15 * 60 * 1000;

export function sandboxStandingAt(sandbox: AgentSandbox | undefined, now: number): SandboxState {
  if (sandbox === undefined) return SANDBOX_STATE.OFF;

  if (sandbox.state === SANDBOX_STATE.RUNNING) {
    const { runsUntil } = sandbox;

    return runsUntil !== null && runsUntil > now ? SANDBOX_STATE.RUNNING : SANDBOX_STATE.OFF;
  }

  if (sandbox.state === SANDBOX_STATE.BOOTING) {
    return sandbox.stateAt + BOOT_STALL_MS > now ? SANDBOX_STATE.BOOTING : SANDBOX_STATE.OFF;
  }

  return SANDBOX_STATE.OFF;
}

export function sandboxStandingEdge(
  sandbox: AgentSandbox | undefined,
  now: number,
): number | undefined {
  if (sandbox === undefined) return undefined;

  const edge =
    sandbox.state === SANDBOX_STATE.RUNNING
      ? sandbox.runsUntil
      : sandbox.state === SANDBOX_STATE.BOOTING
        ? sandbox.stateAt + BOOT_STALL_MS
        : null;

  return edge !== null && edge > now ? edge : undefined;
}
