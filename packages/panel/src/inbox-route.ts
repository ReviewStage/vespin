import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItemHome } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type NavigateOptions, useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { useCallback, useMemo } from "react";
import { useRoutedExits, useRoutedMemory } from "./places/routed-exits.js";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { ROUTED_PLACE, useWindowPlace } from "./places/routed-places.js";
import { useTaskListCollections, useTaskListRow } from "./task-list-collections.js";
import { inboxItemHomeQueryOptions } from "./tasks/agent-reads.js";
import type { InboxChoice, TasksControl } from "./tasks/use-tasks-tab.js";
import { appStateIn, appStateQuery } from "./use-app-state.js";

const INBOX_LEAF = {
  LIST: "/places/$workspace/inbox/",
  TASK: "/places/$workspace/inbox/task/$taskId",
  ITEM: "/places/$workspace/inbox/$itemId",
} as const;

export interface InboxAt {
  readonly workspace: string;
  readonly narrowed: string | undefined;
}

export interface InboxRoute {
  readonly open: boolean;
  readonly standingIn: string | undefined;
  readonly narrowed: string | undefined;
  readonly chosen: InboxChoice | undefined;
  readonly listAddress: string | undefined;
  readonly onOpen: (at: InboxAt, replace?: boolean) => void;
  readonly choiceOf: (itemId: string) => InboxChoice | undefined;
  readonly onChoose: (chosen: InboxChoice, at?: InboxAt) => void;
  readonly onGoTo: (chosen: InboxChoice, at?: InboxAt) => void;
  readonly onHold: (chosen: InboxChoice) => void;
  readonly onClear: () => void;
  readonly onWiden: () => void;
  readonly onClose: () => void;
  readonly onTurn: (workspace: string) => void;
}

export interface InboxView {
  readonly open: boolean;
  readonly chosen: InboxChoice | undefined;
  readonly narrowed: string | undefined;
}

function listAt(at: InboxAt): NavigateOptions {
  return at.narrowed === undefined
    ? { to: "/$workspace/inbox", params: { workspace: at.workspace } }
    : {
        to: "/$workspace/inbox/task/$taskId",
        params: { workspace: at.workspace, taskId: at.narrowed },
      };
}

function itemAt(itemId: string, at: InboxAt): NavigateOptions {
  return {
    to: "/$workspace/inbox/$itemId",
    params: { workspace: at.workspace, itemId },
    search: at.narrowed === undefined ? {} : { task: at.narrowed },
  };
}

function choiceTaskOf(choice: InboxChoice): string | undefined {
  return "taskId" in choice ? choice.taskId : undefined;
}

function beingFound(choice: InboxChoice): boolean {
  return !("taskId" in choice) && choice.opened !== true;
}

export type ItemHome = Pick<InboxItemHome, "agentId" | "taskId">;

function homeAmong(items: AppInboxItems | undefined, itemId: string): ItemHome | undefined {
  for (const [taskId, held] of Object.entries(items?.[INBOX_SCOPE_KIND.TASK] ?? {})) {
    const item = held.find((each) => each.id === itemId);

    if (item !== undefined) return { agentId: item.agentId, taskId };
  }

  for (const held of Object.values(items?.agents ?? {})) {
    const item = held.find((each) => each.id === itemId);

    if (item !== undefined) return { agentId: item.agentId, taskId: null };
  }

  return undefined;
}

export function keptItemHome(
  document: AppStateSnapshot | undefined,
  itemId: string,
): ItemHome | undefined {
  if (document === undefined) return undefined;

  return (
    homeAmong(document[LIVE_READ.INBOX_ITEMS].rows, itemId) ??
    homeAmong(document[LIVE_READ.INBOX_OLDER].rows, itemId)
  );
}

function choiceAt(itemId: string, home: ItemHome): InboxChoice {
  const { taskId } = home;

  return taskId === null
    ? { itemId, opened: true }
    : { taskId, itemAgentId: home.agentId, itemId, opened: true };
}

function useFoundChoice(itemId: string | undefined, held: boolean): InboxChoice | undefined {
  const asked = itemId !== undefined && !held;

  const select = useCallback(
    (document: AppStateSnapshot) => (asked ? (keptItemHome(document, itemId) ?? null) : undefined),
    [asked, itemId],
  );

  const { data: kept } = useQuery({ ...appStateQuery, select });
  const unkept = asked && kept === null;
  const home = useQuery({ ...inboxItemHomeQueryOptions(itemId ?? ""), enabled: unkept });
  const { isPending, data } = home;

  return useMemo(() => {
    if (!asked) return undefined;

    if (kept !== undefined && kept !== null) return choiceAt(itemId, kept);

    if (!unkept || isPending) return { itemId };
    const found = data === undefined || "failure" in data ? undefined : data;

    return found === undefined ? { itemId, opened: true } : choiceAt(itemId, found);
  }, [asked, itemId, kept, unkept, isPending, data]);
}

export function useInboxRoute(): InboxRoute {
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const here = useWindowPlace();
  const exits = useRoutedExits();
  const choices = useRoutedMemory().inboxChoices;
  const open = here.place === ROUTED_PLACE.INBOX;
  const standingIn = open ? here.params.workspace : undefined;
  const itemId = open && here.leaf === INBOX_LEAF.ITEM ? here.params.itemId : undefined;

  const narrowed = !open
    ? undefined
    : here.leaf === INBOX_LEAF.TASK
      ? here.params.taskId
      : here.leaf === INBOX_LEAF.ITEM
        ? here.search.task
        : undefined;

  const held = useSelector(choices, (map) => (itemId === undefined ? undefined : map.get(itemId)));
  const found = useFoundChoice(itemId, held !== undefined);
  const standingAt = standingIn === undefined ? undefined : { workspace: standingIn, narrowed };

  const visit = (options: NavigateOptions, replace = false) => {
    if (router.buildLocation(options).href === router.history.location.href) {
      exits.stay();

      return;
    }

    void navigate({ ...options, replace });
  };

  const onHold = (chosen: InboxChoice) => {
    if (!beingFound(chosen)) choices.setState((map) => new Map(map).set(chosen.itemId, chosen));
  };

  const onGoTo = (chosen: InboxChoice, at?: InboxAt) => {
    const to = at ?? standingAt;

    if (to === undefined) return;
    const keeps = to.narrowed === undefined || to.narrowed === choiceTaskOf(chosen);
    visit(itemAt(chosen.itemId, keeps ? to : { ...to, narrowed: undefined }));
  };

  const onChoose = (chosen: InboxChoice, at?: InboxAt) => {
    if (at === undefined && standingAt === undefined) return;
    onHold(chosen);
    onGoTo(chosen, at);
  };

  const list = standingAt === undefined ? undefined : listAt(standingAt);

  return {
    open,
    standingIn,
    narrowed,
    chosen: held ?? found,
    listAddress:
      itemId === undefined || list === undefined ? undefined : router.buildLocation(list).href,
    onOpen: (at, replace) => visit(listAt(at), replace),
    choiceOf: (itemId) => {
      const chosen = choices.state.get(itemId);

      if (chosen !== undefined) return chosen;
      const kept = keptItemHome(appStateIn(queryClient), itemId);

      if (kept !== undefined) return choiceAt(itemId, kept);
      const home = queryClient.getQueryData(inboxItemHomeQueryOptions(itemId).queryKey);

      return home === undefined || "failure" in home ? undefined : choiceAt(itemId, home);
    },
    onChoose,
    onGoTo,
    onHold,
    onClear: () => {
      if (list !== undefined && itemId !== undefined) void navigate({ ...list, replace: true });
    },
    onWiden: () => {
      if (standingIn !== undefined && narrowed !== undefined) {
        visit(listAt({ workspace: standingIn, narrowed: undefined }));
      }
    },
    onClose: () => exits.leave(),
    onTurn: (workspace) => {
      if (standingIn === undefined || standingIn === workspace) return;
      void navigate({ to: "/$workspace/inbox", params: { workspace }, replace: true });
    },
  };
}

export function listedInboxChoice(
  chosen: InboxChoice | undefined,
  listed: {
    readonly workspace: Pick<Workspace, "id"> | undefined;
    readonly task: (taskId: string) => Pick<TaskSummary, "workspaceId"> | undefined;
  },
): InboxChoice | undefined {
  if (chosen === undefined || !("taskId" in chosen) || listed.workspace === undefined) {
    return chosen;
  }

  return listed.task(chosen.taskId)?.workspaceId === listed.workspace.id ? chosen : undefined;
}

export function useInboxView(tasks: Pick<TasksControl, "workspace">): InboxView {
  const { open, chosen, narrowed } = useInboxRoute();
  const chosenTaskId = chosen !== undefined && "taskId" in chosen ? chosen.taskId : undefined;
  const chosenTask = useTaskListRow(useTaskListCollections().tasks, chosenTaskId);

  const listed = {
    workspace: tasks.workspace,
    task: (taskId: string) => (taskId === chosenTaskId ? chosenTask : undefined),
  };

  return { open, chosen: listedInboxChoice(chosen, listed), narrowed };
}
