import type { ListedAgent } from "@repo/features/agent-wire";
import { agentWorking } from "@repo/features/sidebar-work-model";
import { useCallback, useMemo, useReducer, useRef } from "react";

export interface HeldWork {
  readonly working: (agent: ListedAgent) => boolean;
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
}

export function useHeldWork(agents: readonly ListedAgent[]): HeldWork {
  const live = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agentWorking(agent)])),
    [agents],
  );

  const over = useRef(false);
  const latest = useRef(live);
  latest.current = live;
  const held = useRef<ReadonlyMap<string, boolean>>(live);
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  if (!over.current) held.current = live;
  else if ([...live.keys()].some((id) => !held.current.has(id)))
    held.current = new Map([...live, ...held.current]);

  const standing = held.current;

  const working = useCallback(
    (agent: ListedAgent) => standing.get(agent.id) ?? agentWorking(agent),
    [standing],
  );

  const onPointerEnter = useCallback(() => {
    over.current = true;
  }, []);

  const onPointerLeave = useCallback(() => {
    over.current = false;

    if (held.current !== latest.current) redraw();
  }, []);

  return { working, onPointerEnter, onPointerLeave };
}
