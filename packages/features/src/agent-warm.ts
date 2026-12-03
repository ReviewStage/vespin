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

/**
 * A client's sayer of its warm words (`AGENTS_WARM`), one a process, each
 * word handed to it as the send that says it. Note that each word goes only
 * once the one before it was answered, because a hidden that overtook a
 * newer shown would let go of the hold the shown just beat; a word that
 * fails is let go, and the next minute's tries again.
 */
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
