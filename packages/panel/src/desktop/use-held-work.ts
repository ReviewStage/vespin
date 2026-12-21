import type { ListedAgent } from "@repo/features/agent-wire";
import { type AgentWork, agentWork } from "@repo/features/sidebar-work-model";
import { useCallback, useMemo, useReducer, useRef } from "react";

export interface HeldWork {
  readonly workOf: (agent: ListedAgent) => AgentWork;
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
}

export function useHeldWork(agents: readonly ListedAgent[], asks: ReadonlySet<string>): HeldWork {
  const live = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agentWork(agent, asks)])),
    [agents, asks],
  );

  const over = useRef(false);
  const latest = useRef(live);
  latest.current = live;
  const held = useRef<ReadonlyMap<string, AgentWork>>(live);
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  if (!over.current) held.current = live;
  else if ([...live.keys()].some((id) => !held.current.has(id)))
    held.current = new Map([...live, ...held.current]);

  const standing = held.current;

  const workOf = useCallback(
    (agent: ListedAgent) => standing.get(agent.id) ?? agentWork(agent, asks),
    [standing, asks],
  );

  const onPointerEnter = useCallback(() => {
    over.current = true;
  }, []);

  const onPointerLeave = useCallback(() => {
    over.current = false;

    if (held.current !== latest.current) redraw();
  }, []);

  return { workOf, onPointerEnter, onPointerLeave };
}
