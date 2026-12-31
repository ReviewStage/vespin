import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItemHome } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { type NavigateOptions, useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { useCallback, useMemo } from "react";
import { listedInboxChoice } from "./inbox-choice.js";
import { useRoutedExits, useRoutedMemory } from "./places/routed-exits.js";
import {
  ROUTED_PLACE,
  useWindowPlaceNow,
  useWindowPlaceOf,
  type WindowPlace,
} from "./places/routed-places.js";
import { useTaskListCollections, useTaskListRow } from "./task-list-collections.js";
import { inboxItemHomeQueryOptions } from "./tasks/agent-reads.js";
import { inboxItemHeldAt, type KeptInboxItem } from "./tasks/use-inbox-items.js";
import type { InboxChoice, TasksControl } from "./tasks/use-tasks-tab.js";
import { appStateIn, useAppStateSlice } from "./use-app-state.js";

const INBOX_LEAF = {
  LIST: "/places/$workspace/inbox/",
  ITEM: "/places/$workspace/inbox/$itemId",
} as const;

const AGENT_LEAF = "/places/$workspace/agent/$agentId/";

const MAIL_SEARCH = {
  THREAD: "thread",
} as const;

export interface InboxRoute {
  readonly open: boolean;
  readonly standingIn: string | undefined;
  readonly chosen: InboxChoice | undefined;
  readonly listAddress: string | undefined;
  readonly onOpen: (workspace: string, replace?: boolean) => void;
  readonly choiceOf: (itemId: string) => InboxChoice | undefined;
  readonly onChoose: (chosen: InboxChoice, workspace?: string) => void;
  readonly onGoTo: (chosen: InboxChoice, workspace?: string) => void;
  readonly onHold: (chosen: InboxChoice) => void;
  readonly onClear: () => void;
  readonly onClose: () => void;
  readonly onTurn: (workspace: string, pushes?: boolean) => void;
}

export interface InboxMailThread {
  readonly thread: string | undefined;
  readonly itemId: string | undefined;
  readonly onThread: (key: string | undefined, replace: boolean) => void;
}

export interface InboxView {
  readonly open: boolean;
  readonly chosen: InboxChoice | undefined;
}

function listAt(workspace: string): NavigateOptions {
  return { to: "/$workspace/inbox", params: { workspace } };
}

function itemAt(itemId: string, workspace: string): NavigateOptions {
  return { to: "/$workspace/inbox/$itemId", params: { workspace, itemId }, search: {} };
}

function inboxOpenAt(here: WindowPlace): boolean {
  return here.place === ROUTED_PLACE.INBOX;
}

function inboxWorkspaceAt(here: WindowPlace): string | undefined {
  return inboxOpenAt(here) ? here.params.workspace : undefined;
}

function inboxItemAt(here: WindowPlace): string | undefined {
  return inboxOpenAt(here) && here.leaf === INBOX_LEAF.ITEM ? here.params.itemId : undefined;
}

interface MailAt {
  readonly workspace: string;
  readonly thread: string | undefined;
}

function mailStandsAt(here: WindowPlace, managerId: string | undefined): boolean {
  if (managerId === undefined) {
    return inboxOpenAt(here) && (here.leaf === INBOX_LEAF.LIST || here.leaf === INBOX_LEAF.ITEM);
  }

  return (
    here.place === ROUTED_PLACE.AGENT &&
    here.leaf === AGENT_LEAF &&
    here.params.agentId === managerId
  );
}

function mailAt(here: WindowPlace, managerId: string | undefined): MailAt | undefined {
  const workspace = here.params.workspace;

  if (!mailStandsAt(here, managerId) || workspace === undefined) return undefined;

  return { workspace, thread: here.search[MAIL_SEARCH.THREAD] };
}

function mailListAt(workspace: string, managerId: string | undefined): NavigateOptions {
  return managerId === undefined
    ? listAt(workspace)
    : { to: "/$workspace/agent/$agentId", params: { workspace, agentId: managerId } };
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

function keptHome(kept: KeptInboxItem | undefined): ItemHome | undefined {
  return kept === undefined ? undefined : { agentId: kept.item.agentId, taskId: kept.taskId };
}

function itemHomeAt(
  document: AppStateSnapshot,
  client: QueryClient,
  itemId: string,
): ItemHome | undefined {
  return (
    homeAmong(document[LIVE_READ.INBOX_ITEMS].rows, itemId) ??
    keptHome(inboxItemHeldAt(document, client, itemId)) ??
    homeAmong(document[LIVE_READ.INBOX_OLDER].rows, itemId)
  );
}

export function keptItemHome(client: QueryClient, itemId: string): ItemHome | undefined {
  const document = appStateIn(client);

  return document === undefined ? undefined : itemHomeAt(document, client, itemId);
}

function choiceAt(itemId: string, home: ItemHome): InboxChoice {
  const { taskId } = home;

  return taskId === null
    ? { itemId, opened: true }
    : { taskId, itemAgentId: home.agentId, itemId, opened: true };
}

function useFoundChoice(itemId: string | undefined, held: boolean): InboxChoice | undefined {
  const asked = itemId !== undefined && !held;

  const client = useQueryClient();

  const select = useCallback(
    (document: AppStateSnapshot) =>
      asked ? (itemHomeAt(document, client, itemId) ?? null) : undefined,
    [client, asked, itemId],
  );

  const kept = useAppStateSlice(select);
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

function useInboxChoice(itemId: string | undefined): InboxChoice | undefined {
  const choices = useRoutedMemory().inboxChoices;
  const held = useSelector(choices, (map) => (itemId === undefined ? undefined : map.get(itemId)));
  const found = useFoundChoice(itemId, held !== undefined);

  return held ?? found;
}

export function useInboxRoute(): InboxRoute {
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const exits = useRoutedExits();
  const choices = useRoutedMemory().inboxChoices;
  const open = useWindowPlaceOf(inboxOpenAt);
  const standingIn = useWindowPlaceOf(inboxWorkspaceAt);
  const itemId = useWindowPlaceOf(inboxItemAt);
  const chosen = useInboxChoice(itemId);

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

  const onGoTo = (chosen: InboxChoice, workspace?: string) => {
    const to = workspace ?? standingIn;

    if (to === undefined) return;
    visit(itemAt(chosen.itemId, to));
  };

  const onChoose = (chosen: InboxChoice, workspace?: string) => {
    if (workspace === undefined && standingIn === undefined) return;
    onHold(chosen);
    onGoTo(chosen, workspace);
  };

  const list = standingIn === undefined ? undefined : listAt(standingIn);

  return {
    open,
    standingIn,
    chosen,
    listAddress:
      itemId === undefined || list === undefined ? undefined : router.buildLocation(list).href,
    onOpen: (workspace, replace) => visit(listAt(workspace), replace),
    choiceOf: (itemId) => {
      const chosen = choices.state.get(itemId);

      if (chosen !== undefined) return chosen;
      const kept = keptItemHome(queryClient, itemId);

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
    onClose: () => exits.leave(),
    onTurn: (workspace, pushes = false) => {
      if (standingIn === undefined || standingIn === workspace) return;
      void navigate({ to: "/$workspace/inbox", params: { workspace }, replace: !pushes });
    },
  };
}

export function useInboxMailThread(managerId?: string): InboxMailThread {
  const navigate = useNavigate();
  const placeNow = useWindowPlaceNow();
  const thread = useWindowPlaceOf((here) => mailAt(here, managerId)?.thread);
  const routedItem = useWindowPlaceOf(inboxItemAt);
  const itemId = managerId === undefined ? routedItem : undefined;

  return useMemo(
    () => ({
      thread,
      itemId,
      onThread: (key, replace) => {
        const workspace = mailAt(placeNow(), managerId)?.workspace;

        if (workspace === undefined || (key === thread && itemId === undefined)) return;
        void navigate({
          ...mailListAt(workspace, managerId),
          search: key === undefined ? {} : { [MAIL_SEARCH.THREAD]: key },
          replace,
        });
      },
    }),
    [navigate, placeNow, thread, itemId, managerId],
  );
}

export function useInboxChosen(tasks: Pick<TasksControl, "workspace">): InboxChoice | undefined {
  const chosen = useInboxChoice(useWindowPlaceOf(inboxItemAt));
  const chosenTaskId = chosen !== undefined && "taskId" in chosen ? chosen.taskId : undefined;
  const chosenTask = useTaskListRow(useTaskListCollections().tasks, chosenTaskId);

  const listed = {
    workspace: tasks.workspace,
    task: (taskId: string) => (taskId === chosenTaskId ? chosenTask : undefined),
  };

  return listedInboxChoice(chosen, listed);
}

export function useInboxView(tasks: Pick<TasksControl, "workspace">): InboxView {
  return { open: useWindowPlaceOf(inboxOpenAt), chosen: useInboxChosen(tasks) };
}
