import { inboxReadRows } from "@repo/features/inbox-digest";
import {
  type InboxAnyHolder,
  type InboxGroup,
  type InboxListed,
  inboxGroups,
  openItems,
} from "@repo/features/inbox-list-model";
import { useMemo } from "react";
import { useTaskListRows } from "../task-list-collections.js";
import {
  type HolderInboxItems,
  taskHoldings,
  useHolderInboxItems,
} from "./use-holder-inbox-items.js";
import { useListedInbox } from "./use-inbox-slices.js";
import { useTasklessInboxGroups } from "./use-taskless-inbox-groups.js";
import type { TasksControl } from "./use-tasks-tab.js";

export interface WaitingItems {
  readonly items: readonly InboxListed<InboxAnyHolder>[];
  readonly readTasks: ReadonlySet<string>;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

type UseListedInboxGroupsResult = {
  readonly groups: readonly InboxGroup[];
  readonly read: HolderInboxItems;
};

export function useListedInboxGroups(
  tasks: Pick<TasksControl, "workspace" | "typedNames">,
): UseListedInboxGroupsResult {
  const { inboxTasks } = useListedInbox(tasks);
  const holderRows = useTaskListRows(tasks.typedNames);
  const workspaceId = tasks.workspace?.id;

  const { holdings, listed } = useMemo(() => {
    const held = inboxTasks.flatMap((holding) => {
      const task = holderRows.task(holding.taskId);

      return task === undefined || (workspaceId !== undefined && task.workspaceId !== workspaceId)
        ? []
        : [{ holding, task }];
    });

    return { holdings: held.map(({ holding }) => holding), listed: held.map(({ task }) => task) };
  }, [inboxTasks, holderRows, workspaceId]);

  const read = useHolderInboxItems(useMemo(() => taskHoldings(holdings), [holdings]));

  const groups = useMemo(
    () => inboxGroups(inboxReadRows(read.items), { tasks: holdings, listed }),
    [read.items, holdings, listed],
  );

  return { groups, read };
}

export function useWaitingItems(tasks: TasksControl): WaitingItems {
  const { groups, read } = useListedInboxGroups(tasks);

  const { groups: taskless } = useTasklessInboxGroups(
    tasks.workspace?.id,
    tasks.agentsCarried,
    tasks.agents.models,
  );

  const items = useMemo(() => {
    const held: readonly InboxGroup<InboxAnyHolder>[] = [...groups, ...taskless];

    return openItems(held);
  }, [groups, taskless]);

  return {
    items,
    readTasks: read.current,
    reading: read.pending,
    failed: read.failed,
    onRetry: read.onRetry,
  };
}
