import type { ListedAgent } from "@repo/features/agent-wire";
import { type AgentWork, agentWork } from "@repo/features/sidebar-work-model";
import { useCallback, useMemo, useReducer, useRef } from "react";

export interface HeldWork {
  readonly workOf: (agent: ListedAgent) => AgentWork;
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
}

interface Held {
  readonly work: ReadonlyMap<string, AgentWork>;
  readonly taskIds: ReadonlySet<string | null>;
}

const JOINED: AgentWork = { working: false, asking: false };

function joining(agents: readonly ListedAgent[], live: Held, held: Held): Held {
  const added = agents.filter(({ id }) => !held.work.has(id));

  if (added.length === 0) return held;

  const work = added.map(({ id, taskId }) => {
    const joins = taskId !== null && held.taskIds.has(taskId);

    return [id, joins ? JOINED : (live.work.get(id) ?? JOINED)] as const;
  });

  return {
    work: new Map([...held.work, ...work]),
    taskIds: new Set([...held.taskIds, ...added.map(({ taskId }) => taskId)]),
  };
}

export function useHeldWork(agents: readonly ListedAgent[], asks: ReadonlySet<string>): HeldWork {
  const live = useMemo(
    (): Held => ({
      work: new Map(agents.map((agent) => [agent.id, agentWork(agent, asks)])),
      taskIds: new Set(agents.map(({ taskId }) => taskId)),
    }),
    [agents, asks],
  );

  const over = useRef(false);
  const latest = useRef(live);
  latest.current = live;
  const held = useRef<Held>(live);
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  held.current = over.current ? joining(agents, live, held.current) : live;

  const standing = held.current;

  const workOf = useCallback(
    (agent: ListedAgent) => standing.work.get(agent.id) ?? agentWork(agent, asks),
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
