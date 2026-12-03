import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxReadRows } from "@repo/features/inbox-digest";
import {
  anyToMarkRead,
  EVERYONES,
  INBOX_SHOW,
  INBOX_WHOSE,
  type InboxAnyHolder,
  type InboxGroup,
  type InboxListed,
  type InboxRun,
  inboxAtNow,
  inboxCounts,
  inboxGroups,
  inboxItemAtNow,
  inboxRunOf,
  inboxSearchWordsOf,
  listedItems,
  taskGroups,
} from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import type { InboxItem } from "@repo/features/inbox-wire";
import { searchTokens } from "@repo/features/search-tokens";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppInboxItems, AppInboxTaskHolding } from "@repo/host/app-state";
import {
  inboxBeyondFeed,
  inboxHoldingsWithOlder,
  selectInboxHeldBeyondFeed,
} from "@repo/host/app-state-reads";
import { useMinute } from "@repo/ui";
import { afterPaint } from "@repo/ui/after-paint";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInboxViewChoices } from "../desktop/folded-groups.js";
import { useInboxView } from "../inbox-route.js";
import { inboxOlderQuery } from "../live-reads.js";
import { useAutomationsDoor, useInboxDoor } from "../places/routed-doors.js";
import {
  type TaskListRows,
  useNamedTask,
  useTaskListCollections,
  useTaskListRow,
  useTaskListRows,
} from "../task-list-collections.js";
import { appStateQuery } from "../use-app-state.js";
import { AUTOMATIONS_PAGE } from "./automations-place.js";
import { useInboxResolver } from "./inbox-close.js";
import { wholeInboxItems } from "./inbox-whole-items.js";
import { useAgents, useTaskAgents } from "./use-agents.js";
import { useHeldInboxList } from "./use-held-inbox-list.js";
import { taskHoldings, useHolderInboxItems } from "./use-holder-inbox-items.js";
import { useInboxOlderPages } from "./use-inbox-older-pages.js";
import { useInboxReadMarks } from "./use-inbox-read-marks.js";
import { useInboxServiceSearch } from "./use-inbox-service-search.js";
import { useInboxWaitingTasks, useListedInbox } from "./use-inbox-slices.js";
import { useHeldTaskInbox, useInboxDraftsLetGo } from "./use-task-inbox.js";
import { useTasklessInboxGroups } from "./use-taskless-inbox-groups.js";
import type { InboxChoice, TasksControl } from "./use-tasks-tab.js";

const NO_RUNS: readonly InboxRun[] = [];

const NO_AGENTS: Readonly<Record<string, readonly InboxItem[]>> = {};

const NO_TASKS: readonly TaskSummary[] = [];

function holdsAnyItem(older: AppInboxItems | undefined): boolean {
  if (older === undefined) return false;

  const lists = [
    ...Object.values(older[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(older.agents ?? {}),
  ];

  return lists.some((items) => items.length > 0);
}

const TASK_LISTS = {
  show: INBOX_SHOW.ALL,
  whose: EVERYONES,
  pinnedFirst: false,
  folded: NO_RUNS,
} as const;

function listedHoldings(
  holdings: readonly AppInboxTaskHolding[],
  listed: Pick<TaskListRows, "task">,
): readonly AppInboxTaskHolding[] {
  return holdings.filter((holding) => listed.task(holding.taskId) !== undefined);
}

export function choiceOf({ holder, item }: InboxListed): InboxChoice {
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

export function onTask(listed: InboxListed<InboxAnyHolder>): InboxListed | undefined {
  const { holder, item } = listed;

  return "task" in holder ? { holder, item } : undefined;
}

interface ChoiceOnItsWay {
  readonly choice: InboxChoice;
  readonly over: InboxChoice | undefined;
}

function unmoved(
  way: ChoiceOnItsWay,
  now: InboxChoice | undefined,
  handed: WeakSet<InboxChoice>,
): boolean {
  return now === way.over || (now !== undefined && handed.has(now));
}

type UseChoiceFirstResult = {
  readonly chosen: InboxChoice | undefined;
  readonly settling: boolean;
  readonly choose: (chosen: InboxChoice) => void;
  readonly clear: () => void;
};

function useChoiceFirst(
  chosen: InboxChoice | undefined,
  onChoose: (chosen: InboxChoice) => void,
  onClear: () => void,
): UseChoiceFirstResult {
  const [held, setHeld] = useState<readonly ChoiceOnItsWay[]>([]);
  const latest = useRef({ chosen, onChoose, onClear });
  latest.current = { chosen, onChoose, onClear };
  const waiting = useRef(new Set<ChoiceOnItsWay>());
  const handed = useRef(new WeakSet<InboxChoice>());

  const choose = useCallback((choice: InboxChoice) => {
    const way: ChoiceOnItsWay = { choice, over: latest.current.chosen };
    waiting.current.add(way);
    setHeld((was) => [...was, way]);
    afterPaint(() => {
      if (!waiting.current.delete(way)) return;

      if (unmoved(way, latest.current.chosen, handed.current)) {
        handed.current.add(choice);
        latest.current.onChoose(choice);
      }

      setHeld((was) => was.filter((each) => each !== way));
    });
  }, []);

  const clear = useCallback(() => {
    waiting.current.clear();
    setHeld([]);
    latest.current.onClear();
  }, []);

  const newest = held.at(-1);
  const stands = newest !== undefined && unmoved(newest, chosen, handed.current);

  return { chosen: stands ? newest.choice : chosen, settling: stands, choose, clear };
}

function useFoldOpensOnChoice(
  standing: readonly InboxGroup<InboxAnyHolder>[],
  chosenId: string | undefined,
  folded: ReadonlySet<InboxRun> | undefined,
  onFold: (run: InboxRun, folded: boolean) => void,
): void {
  const handled = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (chosenId === undefined) {
      handled.current = undefined;

      return;
    }

    if (chosenId === handled.current) return;

    const group = standing.find(({ items }) => items.some((item) => item.id === chosenId));
    const item = group?.items.find((each) => each.id === chosenId);

    if (group === undefined || item === undefined) return;

    handled.current = chosenId;
    const run = inboxRunOf({ holder: group.holder, item });

    if (folded?.has(run) === true) onFold(run, false);
  }, [standing, chosenId, folded, onFold]);
}

export function useInboxListing(tasks: TasksControl, narrowedTask?: string) {
  const view = tasks.inboxView;
  const inbox = useInboxView(tasks);
  const { choose: onChoose } = useInboxDoor(tasks);
  const choices = useInboxViewChoices();
  const { open: onOpenAutomations } = useAutomationsDoor(tasks);

  const openAutomation = useCallback(
    (automationId: string) => onOpenAutomations({ kind: AUTOMATIONS_PAGE.EDIT, automationId }),
    [onOpenAutomations],
  );

  const { inboxTasks } = useListedInbox(tasks);
  const listedTasks = useTaskListRows();
  const inboxWaiting = useInboxWaitingTasks();

  const holdings = useMemo(
    () => listedHoldings(inboxTasks, listedTasks),
    [inboxTasks, listedTasks],
  );

  const read = useHolderInboxItems(useMemo(() => taskHoldings(holdings), [holdings]));
  const settlesTask = (id: string) => read.current.has(id) && !read.feedHoldsNothing.has(id);
  const { onClear } = view;

  const {
    chosen: asked,
    settling,
    choose: chooseFirst,
    clear,
  } = useChoiceFirst(inbox.chosen, onChoose, onClear);

  const chosenTask = useNamedTask(
    asked !== undefined && "taskId" in asked ? asked.taskId : undefined,
    tasks.typedNames,
  );

  const taskId = chosenTask?.id;

  const listsOlder = narrowedTask === undefined && choices.show === INBOX_SHOW.ALL;
  const { data: olderHeld } = useQuery(inboxOlderQuery());

  const olderPages = useInboxOlderPages(
    tasks.me,
    listsOlder && inbox.open && tasks.shown,
    holdsAnyItem(olderHeld),
  );

  const [query, setQuery] = useState("");
  const serviceSearch = useInboxServiceSearch(INBOX_SEARCH_PLACE.INBOX, query, tasks.signedIn);
  const { data: heldBeyond } = useQuery({ ...appStateQuery, select: selectInboxHeldBeyondFeed });
  const opened = useMemo(() => openedAmong(heldBeyond, asked?.itemId), [heldBeyond, asked?.itemId]);

  const older = inboxBeyondFeed(
    inboxBeyondFeed(listsOlder ? olderHeld : undefined, serviceSearch.found),
    opened,
  );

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
      repository: chosenTask?.repository ?? null,
      agentsFollowed: tasks.agentsCarried,
      list: { failed: tasks.listFailed, onRetry: tasks.onRetryList },
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onStarted: () => undefined,
      me: tasks.me,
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

  const standing = useMemo(
    () =>
      inboxAtNow(narrowedTask === undefined ? everyItem : taskGroups(everyItem, narrowedTask), now),
    [everyItem, narrowedTask, now],
  );

  const listedStanding = useMemo(() => {
    if (everyListed === everyItem) return standing;

    return inboxAtNow(
      narrowedTask === undefined ? everyListed : taskGroups(everyListed, narrowedTask),
      now,
    );
  }, [everyListed, everyItem, standing, narrowedTask, now]);

  const marks = useInboxReadMarks({ workspaceId: tasks.workspace?.id, readerId: tasks.me });
  const tokens = useMemo(() => searchTokens(query), [query]);

  const search = useMemo(
    () => ({ tokens, wordsOf: inboxSearchWordsOf((itemId) => whole.get(itemId)) }),
    [tokens, whole],
  );

  const me = tasks.me;
  const { show, whose, pinnedFirst, folded } = narrowedTask === undefined ? choices : TASK_LISTS;
  const foldedRuns = useMemo(() => new Set(folded), [folded]);
  const counts = useMemo(() => inboxCounts(standing, me, whose), [standing, me, whose]);
  const markable = useMemo(() => anyToMarkRead(standing, me, now), [standing, me, now]);

  const filter = useMemo(
    () => ({ show, whose, search, readerId: me, pinnedFirst, folded: foldedRuns }),
    [show, whose, search, me, pinnedFirst, foldedRuns],
  );

  useFoldOpensOnChoice(
    listedStanding,
    asked?.itemId,
    pinnedFirst ? foldedRuns : undefined,
    choices.onFold,
  );

  const { list, steps, onPointing } = useHeldInboxList(
    listedStanding,
    filter,
    asked?.itemId,
    inbox.open && tasks.shown,
  );

  const listedRows = useMemo(() => listedItems(list), [list]);

  const askedListed = useMemo(
    () => listedItems(steps).find(({ item }) => item.id === askedItemId),
    [steps, askedItemId],
  );

  const chosen = askedListed;
  const chosenWhole = chosen === undefined ? undefined : whole.get(chosen.item.id);

  const chosenItem = useMemo(
    () => (chosenWhole === undefined ? undefined : inboxItemAtNow(chosenWhole, now)),
    [chosenWhole, now],
  );

  const searched = tokens.length > 0 ? query : undefined;

  const { onDrawn: olderDrawn } = olderPages;
  const drawsOlder = listedRows.length > 0 || searched !== undefined;

  useEffect(() => {
    if (listsOlder) olderDrawn(drawsOlder);
  }, [listsOlder, drawsOlder, olderDrawn]);

  const filteredOut =
    searched === undefined &&
    listedRows.length === 0 &&
    (show !== INBOX_SHOW.ALL || whose.kind !== INBOX_WHOSE.EVERYONE) &&
    listedStanding.some(({ items }) => items.length > 0);

  const holderEmpty = agents.heldIds?.length === 0;
  const agentsUnread = agents.heldIds === undefined;

  const chosenWaits =
    taskId !== undefined &&
    !settlesTask(taskId) &&
    !live.read &&
    (holdings.some((holding) => holding.taskId === taskId) || agentsUnread);

  const listUnread = !tasks.listRead && !tasks.listFailed;
  const feedUnread = tasks.signedIn && tasklessFeed.pending;

  const listDrawn = tasks.listKept;

  const reading =
    (listUnread && !listDrawn) ||
    feedUnread ||
    holdings.some((holding) => !read.items.has(holding.taskId));

  const holderRead = taskId === undefined || settlesTask(taskId) || live.read || holderEmpty;

  const missing =
    asked?.opened === true &&
    chosen === undefined &&
    !chosenWaits &&
    holderRead &&
    !listUnread &&
    !(taskId === undefined && tasklessFeed.pending);

  const chosenFailed = asked?.opened === true && chosen === undefined && !missing && live.failed;
  const { onRetry: retryLive } = live;
  const { onRetryList: retryAgents } = agents;

  const onRetryChosen = useCallback(() => {
    retryLive();
    retryAgents();
  }, [retryLive, retryAgents]);

  const choose = useCallback(
    (listed: InboxListed<InboxAnyHolder>) => chooseFirst(anyChoiceOf(listed)),
    [chooseFirst],
  );

  const resolveItems = useInboxResolver();
  const failed = read.failed || tasks.listFailed || tasklessFeed.failed;

  const onRetry = () => {
    read.onRetry();

    if (tasks.listFailed) tasks.onRetryList();
  };

  return {
    view,
    choices,
    openAutomation,
    read,
    asked,
    settling,
    chosenTask,
    taskId,
    agents,
    live,
    liveScope,
    named,
    marks,
    groups: everyItem,
    whole,
    standing,
    listedStanding,
    markable,
    counts,
    list,
    listedRows,
    olderPages: listsOlder ? olderPages : undefined,
    steps,
    onPointing,
    chosen,
    chosenItem,
    filteredOut,
    search: { query, onQuery: setQuery },
    searched,
    searchingService: serviceSearch.searching,
    missing,
    chosenFailed,
    onRetryChosen,
    reading,
    failed,
    choose,
    clear,
    resolveItems,
    onRetry,
  };
}
