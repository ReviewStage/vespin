import { type InboxRow, inboxReadRows } from "@repo/features/inbox-digest";
import {
  type InboxAnyHolder,
  type InboxGroup,
  type InboxListed,
  inboxGroups,
  needsYou,
} from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppInboxTaskHolding } from "@repo/host/app-state";
import { inboxHoldingsWithOlder, inboxOlderItem } from "@repo/host/app-state-reads";
import { useMemo } from "react";
import { useTaskListRows } from "../task-list-collections.js";
import { wholeInboxItems } from "./inbox-whole-items.js";
import { NO_HOLDINGS, taskHoldings, useHolderInboxItems } from "./use-holder-inbox-items.js";
import { useInboxServiceSearch } from "./use-inbox-service-search.js";
import { useListedInbox } from "./use-inbox-slices.js";
import { searchWordsOf, useKeptSearchWords } from "./use-kept-search-words.js";
import { useTasklessInboxGroups } from "./use-taskless-inbox-groups.js";
import type { TasksControl } from "./use-tasks-tab.js";

export interface InboxSearch {
  readonly items: readonly InboxListed<InboxAnyHolder>[];
  readonly wordsOf: (row: InboxRow) => readonly string[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

function searchOrder(
  groups: readonly InboxGroup<InboxAnyHolder>[],
  readerId: string | undefined,
): InboxListed<InboxAnyHolder>[] {
  const listed = groups.flatMap(({ holder, items }) => items.map((item) => ({ holder, item })));

  return listed.toSorted(
    (first, second) =>
      Number(needsYou(second, readerId)) - Number(needsYou(first, readerId)) ||
      second.item.updatedAt - first.item.updatedAt,
  );
}

const NO_HELD = {
  held: [],
  listed: [],
} satisfies { held: readonly AppInboxTaskHolding[]; listed: readonly TaskSummary[] };

const NO_AGENTS: Readonly<Record<string, readonly InboxItem[]>> = {};

const NO_TASKS: readonly TaskSummary[] = [];

export function useInboxSearch(tasks: TasksControl, asked: boolean, query: string): InboxSearch {
  const { inboxTasks } = useListedInbox(tasks);
  const holderRows = useTaskListRows(tasks.typedNames);
  const workspaceId = tasks.workspace?.id;

  const { held, listed } = useMemo(() => {
    if (!asked) return NO_HELD;

    const found = inboxTasks.flatMap((holding) => {
      const task = holderRows.task(holding.taskId);

      return task === undefined || (workspaceId !== undefined && task.workspaceId !== workspaceId)
        ? []
        : [{ holding, task }];
    });

    return { held: found.map(({ holding }) => holding), listed: found.map(({ task }) => task) };
  }, [asked, inboxTasks, holderRows, workspaceId]);

  const holdings = useMemo(() => (asked ? taskHoldings(held) : NO_HOLDINGS), [asked, held]);
  const read = useHolderInboxItems(holdings);
  const service = useInboxServiceSearch(INBOX_SEARCH_PLACE.EVERYTHING, query, asked);
  const found = asked ? service.found : undefined;

  const { listed: taskless, listedWhole: tasklessWhole } = useTasklessInboxGroups(
    workspaceId,
    tasks.agentsCarried,
    tasks.agents.models,
    found,
  );

  const withFound = useMemo(
    () =>
      found === undefined
        ? undefined
        : inboxHoldingsWithOlder(
            { read: read.items, tasks: held, agents: NO_AGENTS, keptHolders: NO_TASKS },
            found,
          ),
    [found, read.items, held],
  );

  const kept = useKeptSearchWords(query, asked);

  const wordsOf = useMemo(() => {
    const whole = wholeInboxItems(withFound?.read ?? read.items, tasklessWhole);

    return searchWordsOf(kept, (itemId) =>
      kept === undefined ? whole.get(itemId) : (inboxOlderItem(found, itemId) ?? whole.get(itemId)),
    );
  }, [kept, found, withFound, read.items, tasklessWhole]);

  const items = useMemo(() => {
    if (!asked) return searchOrder([], tasks.me);

    const foundListed = (withFound?.tasks ?? []).flatMap(({ taskId }) => {
      const task = holderRows.task(taskId);

      return task === undefined || (workspaceId !== undefined && task.workspaceId !== workspaceId)
        ? []
        : [task];
    });

    const onTasks =
      withFound === undefined
        ? inboxGroups(inboxReadRows(read.items), { tasks: held, listed })
        : inboxGroups(inboxReadRows(withFound.read), {
            tasks: withFound.tasks,
            listed: foundListed,
          });

    const groups: readonly InboxGroup<InboxAnyHolder>[] = [...onTasks, ...taskless];

    return searchOrder(groups, tasks.me);
  }, [asked, held, listed, read.items, withFound, holderRows, workspaceId, taskless, tasks.me]);

  const reading = read.pending || service.searching;
  const { onRetry } = read;

  return { items, wordsOf, reading, failed: read.failed, onRetry };
}
