import { AGENT_STATUS, type AgentSummary } from "./agent-wire.js";

export const AGENT_WARM_EVERY_MS = 60_000;

export function agentWarmable(
  agent: Pick<AgentSummary, "machine" | "mac" | "status" | "archivedAt">,
): boolean {
  return (
    agent.machine === undefined &&
    agent.mac === undefined &&
    agent.status !== AGENT_STATUS.STARTING &&
    agent.archivedAt === undefined
  );
}

export function agentWarmSayer(): <Answer>(send: () => Promise<Answer>) => void {
  let saying: Promise<void> = Promise.resolve();

  return (send) => {
    saying = saying
      .then(() => send())
      .then(
        () => undefined,
        () => undefined,
      );
  };
}
