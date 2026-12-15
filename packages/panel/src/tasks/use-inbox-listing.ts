import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxReadRows } from "@repo/features/inbox-digest";
import {
  type InboxAnyHolder,
  type InboxGroup,
  type InboxListed,
  inboxAtNow,
  inboxGroups,
  inboxItemAtNow,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppInboxItems, AppInboxTaskHolding } from "@repo/host/app-state";
import {
  inboxHoldingsWithOlder,
  inboxWithOlder,
  selectInboxHeldBeyondFeed,
  selectInboxOlder,
} from "@repo/host/app-state-reads";
import { useMinute } from "@repo/ui";

import { useMemo } from "react";
import { useInboxChosen } from "../inbox-route.js";
import {
  type TaskListRows,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
  useTaskListRows,
} from "../task-list-collections.js";
import { useAppStateSlice } from "../use-app-state.js";
import { wholeInboxItems } from "./inbox-whole-items.js";
import { useAgents, useTaskAgents } from "./use-agents.js";
import { taskHoldings, useHolderInboxItems } from "./use-holder-inbox-items.js";
import { useInboxReadMarks } from "./use-inbox-read-marks.js";
import { useInboxWaitingTasks, useListedInbox } from "./use-inbox-slices.js";
import { useHeldTaskInbox, useInboxDraftsLetGo } from "./use-task-inbox.js";
import { useTasklessInboxGroups } from "./use-taskless-inbox-groups.js";
import type { InboxChoice, TasksControl } from "./use-tasks-tab.js";

const NO_AGENTS: Readonly<Record<string, readonly InboxItem[]>> = {};

const NO_TASKS: readonly TaskSummary[] = [];

function listedHoldings(
  holdings: readonly AppInboxTaskHolding[],
  listed: Pick<TaskListRows, "task">,
): readonly AppInboxTaskHolding[] {
  return holdings.filter((holding) => listed.task(holding.taskId) !== undefined);
}

function choiceOf({ holder, item }: InboxListed): InboxChoice {
  return { taskId: holder.task.id, itemAgentId: item.agentId, itemId: item.id };
}

export function anyChoiceOf(listed: InboxListed<InboxAnyHolder>): InboxChoice {
  const held = onTask(listed);

  return held === undefined ? { itemId: listed.item.id, opened: true } : choiceOf(held);
}

function openedAmong(
  held: AppInboxItems | undefined,
  itemId: string | undefined,
): AppInboxItems | undefined {
  if (held === undefined || itemId === undefined) return undefined;

  const onTask = Object.entries(held[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, items]) =>
    items.flatMap((item) =>
      item.id === itemId ? [{ [INBOX_SCOPE_KIND.TASK]: { [taskId]: [item] } }] : [],
    ),
  );

  const onAgent = Object.entries(held.agents ?? {}).flatMap(([agentId, items]) =>
    items.flatMap((item) =>
      item.id === itemId ? [{ [INBOX_SCOPE_KIND.TASK]: {}, agents: { [agentId]: [item] } }] : [],
    ),
  );

  return [...onTask, ...onAgent][0];
}

function holdsAny(items: AppInboxItems | undefined): items is AppInboxItems {
  if (items === undefined) return false;

  return (
    Object.keys(items[INBOX_SCOPE_KIND.TASK]).length > 0 ||
    Object.keys(items.agents ?? {}).length > 0
  );
}

function olderShown(
  paged: AppInboxItems | undefined,
  opened: AppInboxItems | undefined,
): AppInboxItems | undefined {
  if (!holdsAny(paged)) return opened;

  return opened === undefined ? paged : inboxWithOlder(paged, opened);
}

function onTask(listed: InboxListed<InboxAnyHolder>): InboxListed | undefined {
  const { holder, item } = listed;

  return "task" in holder ? { holder, item } : undefined;
}

export function useInboxListing(tasks: TasksControl) {
  const asked = useInboxChosen(tasks);
  const { inboxTasks } = useListedInbox(tasks);
  const listedTasks = useTaskListRows();
  const inboxWaiting = useInboxWaitingTasks();

  const holdings = useMemo(
    () => listedHoldings(inboxTasks, listedTasks),
    [inboxTasks, listedTasks],
  );

  const read = useHolderInboxItems(useMemo(() => taskHoldings(holdings), [holdings]));

  const chosenTask = useNamedTask(
    asked !== undefined && "taskId" in asked ? asked.taskId : undefined,
    tasks.typedNames,
  );

  const taskId = chosenTask?.id;

  const heldBeyond = useAppStateSlice(selectInboxHeldBeyondFeed);
  const opened = useMemo(() => openedAmong(heldBeyond, asked?.itemId), [heldBeyond, asked?.itemId]);
  const paged = useAppStateSlice(selectInboxOlder);
  const older = useMemo(() => olderShown(paged, opened), [paged, opened]);

  const {
    groups: taskless,
    listed: tasklessListed,
    listedWhole: tasklessListedWhole,
    ...tasklessFeed
  } = useTasklessInboxGroups(tasks.workspace?.id, tasks.agentsCarried, tasks.agents.models, older);

  const askedItemId = asked?.itemId;

  const askedAgent = useMemo(
    () =>
      taskId !== undefined || askedItemId === undefined
        ? undefined
        : taskless.find(({ items }) => items.some((item) => item.id === askedItemId))?.holder.agent,
    [taskless, taskId, askedItemId],
  );

  const agents = useTaskAgents(
    useAgents({
      taskId,
      settledTaskId: taskId,
      repository: chosenTask?.repository ?? null,
      agentsFollowed: tasks.agentsCarried,
      list: { failed: tasks.listFailed, onRetry: tasks.onRetryList },
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onStarted: () => undefined,
      me: tasks.me,
      workspace: tasks.workspace,
    }).control,
  );

  const liveScope = { taskId };

  const live = useHeldTaskInbox({
    ...liveScope,
    agentId: askedAgent?.id,
    shown: tasks.shown,
    onScreen: taskId !== undefined && tasks.inboxShown === taskId,
    waiting: inboxWaiting.some((each) => each.taskId === taskId),
    readerId: tasks.me,
    agents,
  });

  useInboxDraftsLetGo(live, liveScope);
  const models = agents.models ?? tasks.agents.models;
  const askedAgentId = askedAgent?.id;

  const askedRow = useTaskListRow(useTaskListCollections().agents, askedAgentId);
  const ownAgent = tasks.agentsCarried ? askedRow : undefined;

  const named = useMemo(() => {
    if (ownAgent === undefined) return { ...agents, models };
    const archived = ownAgent.archivedAt !== undefined;

    return {
      ...agents,
      models,
      agents: archived ? [] : [ownAgent],
      archived: archived ? [ownAgent] : [],
      agentIds: [ownAgent.id],
      heldIds: [ownAgent.id],
    };
  }, [agents, models, ownAgent]);

  const liveBoard = live.board;

  const liveItems = useMemo(
    (): readonly InboxItem[] => [...liveBoard.open, ...liveBoard.settled],
    [liveBoard],
  );

  const holdsLive = live.read && !live.failed;
  const liveId = holdsLive ? taskId : undefined;
  const readItems = read.items;

  const held = useMemo(
    () => (liveId === undefined ? readItems : new Map(readItems).set(liveId, liveItems)),
    [readItems, liveId, liveItems],
  );

  const holderRows = useTaskListRows(tasks.typedNames);

  const everyItem: readonly InboxGroup<InboxAnyHolder>[] = useMemo(() => {
    const holders = holdings.flatMap(({ taskId }) => {
      const task = holderRows.task(taskId);

      return task === undefined ? [] : [task];
    });

    return [...inboxGroups(inboxReadRows(held), { tasks: holdings, listed: holders }), ...taskless];
  }, [held, holdings, holderRows, taskless]);

  const withOlder = useMemo(
    () =>
      older === undefined
        ? undefined
        : inboxHoldingsWithOlder(
            { read: held, tasks: holdings, agents: NO_AGENTS, keptHolders: NO_TASKS },
            older,
          ),
    [held, holdings, older],
  );

  const workspaceId = tasks.workspace?.id;

  const everyListed: readonly InboxGroup<InboxAnyHolder>[] = useMemo(() => {
    if (withOlder === undefined) return everyItem;

    const holders = withOlder.tasks.flatMap(({ taskId }) => {
      const task = holderRows.task(taskId);

      return task === undefined || (workspaceId !== undefined && task.workspaceId !== workspaceId)
        ? []
        : [task];
    });

    return [
      ...inboxGroups(inboxReadRows(withOlder.read), { tasks: withOlder.tasks, listed: holders }),
      ...tasklessListed,
    ];
  }, [withOlder, everyItem, holderRows, tasklessListed, workspaceId]);

  const whole = useMemo(
    () => wholeInboxItems(withOlder?.read ?? held, tasklessListedWhole),
    [withOlder, held, tasklessListedWhole],
  );

  const now = useMinute();
  const listedStanding = useMemo(() => inboxAtNow(everyListed, now), [everyListed, now]);
  const marks = useInboxReadMarks({ workspaceId: tasks.workspace?.id, readerId: tasks.me });

  const chosen = useMemo((): InboxListed<InboxAnyHolder> | undefined => {
    for (const { holder, items } of listedStanding) {
      const item = items.find((each) => each.id === askedItemId);

      if (item !== undefined) return { holder, item };
    }

    return undefined;
  }, [listedStanding, askedItemId]);

  const chosenWhole = chosen === undefined ? undefined : whole.get(chosen.item.id);

  const chosenItem = useMemo(
    () => (chosenWhole === undefined ? undefined : inboxItemAtNow(chosenWhole, now)),
    [chosenWhole, now],
  );

  const listUnread = !tasks.listRead && !tasks.listFailed;
  const feedUnread = tasks.signedIn && tasklessFeed.pending;
  const listDrawn = tasks.listKept;

  const reading =
    (listUnread && !listDrawn) ||
    feedUnread ||
    holdings.some((holding) => !read.items.has(holding.taskId));

  const failed = read.failed || tasks.listFailed || tasklessFeed.failed;

  const onRetry = () => {
    read.onRetry();

    if (tasks.listFailed) tasks.onRetryList();
  };

  return {
    named,
    marks,
    groups: everyListed,
    whole,
    chosen,
    chosenItem,
    reading,
    failed,
    onRetry,
  };
}
