import { useCallback, useMemo, useState } from "react";

export interface AgentThreadsShown {
  readonly itemId: string | undefined;
}

export interface AgentThreadViews {
  readonly shown: (taskId: string, agentId: string) => AgentThreadsShown | undefined;
  readonly onOpen: (taskId: string, agentId: string, itemId: string | undefined) => void;
  readonly onClose: (taskId: string, agentId: string) => void;
}

type TaskThreadViews = ReadonlyMap<string, ReadonlyMap<string, AgentThreadsShown>>;

function withShown(
  views: TaskThreadViews,
  taskId: string,
  agentId: string,
  shown: AgentThreadsShown | undefined,
): TaskThreadViews {
  const agents = new Map(views.get(taskId));

  if (shown === undefined) agents.delete(agentId);
  else agents.set(agentId, shown);

  return new Map(views).set(taskId, agents);
}

export function useAgentThreadViews(): AgentThreadViews {
  const [views, setViews] = useState<TaskThreadViews>(() => new Map());

  const onOpen = useCallback((taskId: string, agentId: string, itemId: string | undefined) => {
    setViews((was) => {
      const held = was.get(taskId)?.get(agentId);

      return held !== undefined && held.itemId === itemId
        ? was
        : withShown(was, taskId, agentId, { itemId });
    });
  }, []);

  const onClose = useCallback((taskId: string, agentId: string) => {
    setViews((was) =>
      was.get(taskId)?.has(agentId) === true ? withShown(was, taskId, agentId, undefined) : was,
    );
  }, []);

  return useMemo(
    () => ({
      shown: (taskId: string, agentId: string) => views.get(taskId)?.get(agentId),
      onOpen,
      onClose,
    }),
    [views, onOpen, onClose],
  );
}
