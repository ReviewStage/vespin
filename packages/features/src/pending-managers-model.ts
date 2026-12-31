import { AGENT_KIND, type ListedAgent } from "./agent-wire.js";

export function isPendingManager(agent: ListedAgent): boolean {
  return agent.pending === true && agent.kind === AGENT_KIND.MANAGER;
}
