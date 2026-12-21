import { offersStop } from "@repo/features/agent-status";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { holderTask, holderWorkspaceId, isUnread } from "@repo/features/inbox-list-model";
import { REMIND_TIMES } from "@repo/features/inbox-remind-times";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { IOS_NEW_AGENT_ROUTE, IOS_TAB, iosRouteOnTab } from "@repo/features/ios-app-links";
import {
  MENU_COMMAND,
  MENU_SUBJECT,
  type MenuCommand,
  type MenuFocus,
  type MenuRouteParams,
  menuFocusOf,
  menuOwnPageLink,
  menuOwnPageOf,
} from "@repo/features/ios-menu-commands";
import { LATER_WORDS } from "@repo/features/later-words";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  linkWorkspaceStep,
} from "@repo/features/link-grammar";
import { LINK_PAGE } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { READ_MARK } from "@repo/features/read-mark";
import { taskAgentsWorking } from "@repo/features/task-agents-model";
import { taskRowLook } from "@repo/features/task-tree-model";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import {
  keptStatusWords,
  MARK_FAILED_NOTES,
  settleFailedNote,
  settleStopWords,
  TASK_MARK,
} from "@repo/features/tasks-model";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { CONTACT_MAILTO } from "@repo/host/contract";
import { HELD_STANDING, standingHolds, taskListStanding } from "@repo/host/held-read";
import { WINDOW_READ } from "@repo/host/read-window";
import { BUZZ, ConfirmAsk, useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { openURL } from "expo-linking";
import {
  useGlobalSearchParams,
  useNavigationContainerRef,
  usePathname,
  useRootNavigationState,
  useRouter,
} from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAgentPinned } from "../agents/agent-pins-drawn.js";
import { askChief } from "../agents/chief-ask.js";
import { useAgentRowActs } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useFrontSteps, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { laterThreadSubject, useLater } from "../later/use-later.js";
import { openInSafari } from "../open-link.js";
import { SEARCH_FOCUS_PARAM } from "../search-field.js";
import { SETTINGS_ROUTE, useOpenSettings } from "../settings-button.js";
import { useAppSidebar, useSidebarShown } from "../sidebar-shown.js";
import { useSignOut } from "../sign-out.js";
import { showPlaceList } from "../split-columns.js";
import { useOnTab } from "../tab-route.js";
import { useAgentRow, useAgentsOnTasksRead, useTaskRow } from "../tasks/task-windows.js";
import { useHeldTasksNamed } from "../tasks/use-found-task.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { menuCommandsModule } from "./menu-commands-module.js";
import { type NavigatorState, tabStackBacks, tabsInFront } from "./window-back.js";

const NO_TASK_IDS: readonly string[] = [];

const SIGN_OUT_ASK = {
  TITLE: `Sign out of ${PRODUCT_NAME}?`,
  ACT: VERB.SIGN_OUT,
} as const;

const SHEET_ROUTE = {
  SETTINGS: "/settings",
} as const;

const SIGNED_IN_COMMANDS: readonly MenuCommand[] = [
  MENU_COMMAND.SETTINGS,
  MENU_COMMAND.SIGN_OUT,
  MENU_COMMAND.MESSAGE_CHIEF,
  MENU_COMMAND.TASKS,
  MENU_COMMAND.SEARCH,
];

const ALWAYS: readonly MenuCommand[] = [MENU_COMMAND.HELP, MENU_COMMAND.FEEDBACK];

const LATER_TIME_COMMANDS = [
  MENU_COMMAND.LATER_HOUR,
  MENU_COMMAND.LATER_TOMORROW,
  MENU_COMMAND.LATER_NEXT_WEEK,
] as const;

const LATER_PRESETS: ReadonlyMap<MenuCommand, (typeof REMIND_TIMES)[number]> = new Map(
  REMIND_TIMES.flatMap((time, at) => {
    const command = LATER_TIME_COMMANDS[at];

    return command === undefined ? [] : [[command, time] as const];
  }),
);

const LATER_SETS: readonly MenuCommand[] = [
  MENU_COMMAND.LATER_SET_ASIDE,
  ...LATER_PRESETS.keys(),
  MENU_COMMAND.LATER_PICK,
];

const MENU_TITLES = {
  [MENU_COMMAND.LATER_SET_ASIDE]: LATER_WORDS.SET_ASIDE,
  ...Object.fromEntries([...LATER_PRESETS].map(([command, time]) => [command, time.label])),
  [MENU_COMMAND.LATER_PICK]: LATER_WORDS.PICK,
  [MENU_COMMAND.LATER_REMOVE]: LATER_WORDS.REMOVE,
} satisfies Readonly<Record<string, string>>;

interface Subject {
  readonly focus: MenuFocus;
  readonly task: TaskSummary | undefined;
  readonly address: string | undefined;
  readonly enabled: readonly MenuCommand[];
  readonly toggled: readonly MenuCommand[];
  readonly thread: InboxItem | undefined;
  readonly later: (until: number | null) => void;
  readonly pickLater: () => void;
  readonly removeFromLater: () => void;
  readonly laterSheet: ReactNode;
  readonly agentId: string | undefined;
  readonly agentPinned: boolean;
  readonly threadUnread: boolean;
}

function useSubject(signedIn: boolean): Subject {
  const pathname = usePathname();
  const params = useGlobalSearchParams<MenuRouteParams>();
  const focus: MenuFocus = signedIn ? menuFocusOf(pathname, params) : { kind: MENU_SUBJECT.NONE };
  const ownPage = signedIn ? menuOwnPageOf(pathname, params) : undefined;

  const thread = useInboxThread(focus.kind === MENU_SUBJECT.THREAD ? focus.id : undefined).listed;
  const later = useLater();

  const laterSubject =
    thread === undefined || !standingHolds(later.standing)
      ? undefined
      : laterThreadSubject(thread.item, later.rows);

  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const agent = useAgentRow(focus.kind === MENU_SUBJECT.AGENT ? focus.id : undefined);

  const agentPinned = useAgentPinned(agent?.id ?? "");

  const taskNamed = useHeldTasksNamed(focus.kind === MENU_SUBJECT.TASK ? focus.id : undefined)[0];

  const task = useTaskRow(taskNamed?.id ?? agent?.taskId ?? undefined);

  const workspaceId =
    (thread === undefined ? undefined : holderWorkspaceId(thread.holder)) ??
    task?.workspaceId ??
    agent?.workspaceId;

  const workspaceStep = linkWorkspaceStep(workspaceId, workspaces);

  const linked = (place: LinkDestination) =>
    workspaceStep === undefined ? undefined : linkOf(place, workspaceStep);

  const enabled: MenuCommand[] = signedIn ? [...SIGNED_IN_COMMANDS, ...ALWAYS] : [...ALWAYS];

  const toggled: MenuCommand[] = [];
  let address: string | undefined;

  if (thread !== undefined) {
    address = linked({
      kind: LINK_DESTINATION.INBOX_ITEM,
      taskId: holderTask(thread.holder)?.id,
      itemId: thread.item.id,
    });
    enabled.push(MENU_COMMAND.TOGGLE_READ);

    if (laterSubject !== undefined) enabled.push(...LATER_SETS);

    if (laterSubject !== undefined && later.holds(laterSubject))
      enabled.push(MENU_COMMAND.LATER_REMOVE);

    if (isUnread(thread.item)) toggled.push(MENU_COMMAND.TOGGLE_READ);

    if (thread.item.status === INBOX_STATUS.OPEN) enabled.push(MENU_COMMAND.RESOLVE);
  } else if (agent !== undefined) {
    address = linked(
      task === undefined
        ? { kind: LINK_DESTINATION.AGENT, agentId: agent.id }
        : { kind: LINK_DESTINATION.AGENT, taskId: task.id, agentId: agent.id },
    );

    if (task !== undefined) enabled.push(MENU_COMMAND.NEW_AGENT);

    if (offersStop(agent)) enabled.push(MENU_COMMAND.STOP_AGENT);

    enabled.push(MENU_COMMAND.PIN);

    if (agentPinned) toggled.push(MENU_COMMAND.PIN);
  } else if (task !== undefined) {
    address = linked({ kind: LINK_DESTINATION.TASK, taskId: task.id });
    enabled.push(MENU_COMMAND.NEW_AGENT, MENU_COMMAND.TOGGLE_READ, MENU_COMMAND.PIN);

    if (task.status !== TASK_STATUS.DONE) enabled.push(MENU_COMMAND.MARK_DONE);

    if (taskRowLook(task, 0, undefined).unread) toggled.push(MENU_COMMAND.TOGGLE_READ);

    if (task.pinnedAt !== undefined) toggled.push(MENU_COMMAND.PIN);
  }

  if (ownPage !== undefined)
    address = menuOwnPageLink(
      ownPage,
      { workspaceId, agentTaskId: agent?.taskId ?? undefined },
      (id) => linkWorkspaceStep(id, workspaces),
    );

  if (address !== undefined) enabled.push(MENU_COMMAND.OPEN_IN_BROWSER);

  return {
    focus,
    task,
    address,
    enabled,
    toggled,
    thread: thread?.item,
    later: (until) => {
      if (laterSubject !== undefined) later.later(laterSubject, until);
    },
    pickLater: () => {
      if (laterSubject !== undefined) later.pick(laterSubject);
    },
    removeFromLater: () => {
      if (laterSubject !== undefined) later.remove(laterSubject);
    },
    laterSheet: later.sheet,
    agentId: agent?.id,
    agentPinned: agent !== undefined && agentPinned,
    threadUnread: thread !== undefined && isUnread(thread.item),
  };
}

function useWorkingAgents(task: TaskSummary | undefined): number {
  const onTask = useAgentsOnTasksRead(task === undefined ? NO_TASK_IDS : [task.id], false);

  const listed = onTask.status === WINDOW_READ.ROWS && onTask.settled ? onTask.rows : undefined;

  return task === undefined ? 0 : taskAgentsWorking(listed, task);
}

const ASK = {
  NONE: "none",
  SIGN_OUT: "signOut",
  MARK_DONE: "markDone",
  MARK_DONE_KEPT: "markDoneKept",
} as const;

type Ask = (typeof ASK)[keyof typeof ASK];

export function MenuCommands({ signedIn }: { readonly signedIn: boolean }) {
  const router = useRouter();
  const onTab = useOnTab();
  const pathname = usePathname();
  const acts = useHostActs();
  const write = useWrite();
  const inbox = useInboxActs();
  const agentActs = useAgentRowActs();
  const signOut = useSignOut();
  const openSettings = useOpenSettings();
  const subject = useSubject(signedIn);
  const switcher = useWorkspaceSwitcher();
  const workspaces = signedIn ? (switcher?.workspaces ?? []) : [];
  const workspaceNames = workspaces.map(({ name }) => name);
  const chosenWorkspace = workspaces.findIndex(({ id }) => id === switcher?.chosen.id);
  const sidebar = useSidebarShown();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const appSidebar = useAppSidebar();
  const sidebarStands = signedIn && regular && !appSidebar;

  const root: NavigatorState = useRootNavigationState();
  const navigation = useNavigationContainerRef();
  const tabs = tabsInFront(root);

  const detailBeside = appSidebar && regular;
  const backs = signedIn && tabs !== undefined && tabStackBacks(tabs, detailBeside);

  const steps = useFrontSteps();

  const enabled = [
    ...subject.enabled,
    ...(workspaces.length > 0 ? [MENU_COMMAND.SWITCH_WORKSPACE] : []),
    ...(sidebarStands ? [MENU_COMMAND.SIDEBAR] : []),
    ...(backs ? [MENU_COMMAND.BACK] : []),
    ...(signedIn && steps.previous !== undefined ? [MENU_COMMAND.PREVIOUS_ITEM] : []),
    ...(signedIn && steps.next !== undefined ? [MENU_COMMAND.NEXT_ITEM] : []),
  ];

  const toggled = [
    ...subject.toggled,
    ...(sidebarStands && !sidebar.shown ? [MENU_COMMAND.SIDEBAR] : []),
  ];

  const [asking, setAsking] = useState<Ask>(ASK.NONE);
  const [askedTask, setAskedTask] = useState<TaskSummary>();
  const askedTaskId = askedTask?.id;

  const { data: kept = false } = useQuery({
    ...appStateQuery,
    select: (state) => taskListStanding(state.tasks) !== HELD_STANDING.LIVE,
  });

  const working = useWorkingAgents(asking === ASK.MARK_DONE ? askedTask : subject.task);
  const told = useRef<string>(undefined);
  useEffect(() => {
    const now = JSON.stringify([
      subject.focus.kind,
      enabled,
      toggled,
      workspaceNames,
      chosenWorkspace,
    ]);

    if (told.current === now) return;
    told.current = now;
    menuCommandsModule.setState(
      subject.focus.kind,
      enabled,
      toggled,
      workspaceNames,
      chosenWorkspace,
      LATER_WORDS.LATER,
      MENU_TITLES,
    );
  });

  const signOutNow = () => {
    void signOut();
  };

  const markDone = (taskId: string | undefined, stopAgents?: true) => {
    if (taskId === undefined) return;
    const stopping = stopAgents === undefined ? undefined : { stopAgents };
    write(
      () => acts[ACT_KIND.TASKS_SET_STANDING]({ taskId, status: TASK_STATUS.DONE, ...stopping }),
      {
        refused: (landed) => (landed ? undefined : settleFailedNote(TASK_STATUS.DONE, 1)),
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_STATUS, id: taskId },
        went: BUZZ.SUCCESS,
      },
    );
  };

  const standing = (route: string) => pathname === route || pathname.startsWith(`${route}/`);

  const act = (command: MenuCommand, index: number | undefined) => {
    if (!enabled.includes(command)) return;
    const { task } = subject;
    const preset = LATER_PRESETS.get(command);

    if (preset !== undefined) {
      subject.later(preset.at(Date.now()));

      return;
    }

    switch (command) {
      case MENU_COMMAND.SETTINGS:
        if (!standing(SHEET_ROUTE.SETTINGS)) openSettings();

        return;
      case MENU_COMMAND.SWITCH_WORKSPACE: {
        const picked = index === undefined ? undefined : workspaces[index];

        if (picked !== undefined) switcher?.onChoose(picked.id);

        return;
      }

      case MENU_COMMAND.SIGN_OUT:
        return setAsking(ASK.SIGN_OUT);
      case MENU_COMMAND.MESSAGE_CHIEF:
        return askChief();
      case MENU_COMMAND.NEW_AGENT:
        if (task !== undefined && !standing(IOS_NEW_AGENT_ROUTE))
          router.push({ pathname: onTab(IOS_NEW_AGENT_ROUTE), params: { task: task.id } });

        return;
      case MENU_COMMAND.TASKS:
        return appSidebar
          ? router.navigate(iosRouteOnTab("/tasks", IOS_TAB.TASKS))
          : router.push(`/(${IOS_TAB.AGENTS})/tasks`);
      case MENU_COMMAND.SEARCH:
        showPlaceList();

        return appSidebar
          ? router.navigate({
              pathname: iosRouteOnTab("/search", IOS_TAB.SEARCH),
              params: { [SEARCH_FOCUS_PARAM]: "1" },
            })
          : router.push({
              pathname: `/(${IOS_TAB.AGENTS})/search`,
              params: { [SEARCH_FOCUS_PARAM]: "1" },
            });
      case MENU_COMMAND.SIDEBAR:
        return sidebar.toggle();
      case MENU_COMMAND.BACK: {
        const liveRoot: NavigatorState | undefined = navigation.getRootState();
        const live = tabsInFront(liveRoot);

        if (live !== undefined && tabStackBacks(live, detailBeside)) router.back();

        return;
      }

      case MENU_COMMAND.PREVIOUS_ITEM:
        if (steps.previous !== undefined) steps.go(steps.previous);

        return;
      case MENU_COMMAND.NEXT_ITEM:
        if (steps.next !== undefined) steps.go(steps.next);

        return;
      case MENU_COMMAND.MARK_DONE:
        if (task !== undefined && working > 0) {
          setAskedTask(task);
          setAsking(ASK.MARK_DONE);
        } else if (task !== undefined && kept) {
          setAskedTask(task);
          setAsking(ASK.MARK_DONE_KEPT);
        } else markDone(task?.id);

        return;
      case MENU_COMMAND.TOGGLE_READ:
        if (subject.thread !== undefined)
          inbox.mark(inboxRowOf(subject.thread), !subject.threadUnread);
        else if (task !== undefined) {
          const unread = subject.toggled.includes(MENU_COMMAND.TOGGLE_READ);
          const readMark = unread ? READ_MARK.READ : READ_MARK.UNREAD;
          write(() => acts[ACT_KIND.TASKS_MARK_READ]({ taskId: task.id, readMark }), {
            retry: true,
            subject: { kind: WRITE_SUBJECT.TASK_READ, id: task.id },
          });
        }

        return;
      case MENU_COMMAND.PIN:
        if (subject.agentId !== undefined) {
          agentActs.pin(subject.agentId, !subject.agentPinned, subject.task?.id ?? null);

          return;
        }

        if (task === undefined) return;
        {
          const pinned = task.pinnedAt === undefined;
          write(() => acts[ACT_KIND.TASKS_PIN]({ taskId: task.id, pinned }), {
            refused: (landed) =>
              landed ? undefined : MARK_FAILED_NOTES[pinned ? TASK_MARK.PIN : TASK_MARK.UNPIN],
            retry: true,
            subject: { kind: WRITE_SUBJECT.TASK_PIN, id: task.id },
            went: BUZZ.SELECTION,
          });
        }

        return;
      case MENU_COMMAND.RESOLVE:
        if (subject.thread !== undefined) inbox.resolve(subject.thread);

        return;
      case MENU_COMMAND.STOP_AGENT:
        if (subject.agentId !== undefined) agentActs.stop(subject.agentId);

        return;
      case MENU_COMMAND.LATER_SET_ASIDE:
        subject.later(null);

        return;
      case MENU_COMMAND.LATER_PICK:
        subject.pickLater();

        return;
      case MENU_COMMAND.LATER_REMOVE:
        subject.removeFromLater();

        return;
      case MENU_COMMAND.OPEN_IN_BROWSER:
        if (subject.address !== undefined) openInSafari(subject.address);

        return;
      case MENU_COMMAND.HELP:
        return openInSafari(LINK_PAGE.DOCS);
      case MENU_COMMAND.FEEDBACK:
        if (!signedIn) {
          openURL(CONTACT_MAILTO).catch((cause: unknown) =>
            console.error("The feedback mail did not open.", cause),
          );

          return;
        }

        if (!standing(SETTINGS_ROUTE.FEEDBACK)) openSettings(SETTINGS_ROUTE.FEEDBACK);

        return;
      case MENU_COMMAND.LATER_HOUR:
      case MENU_COMMAND.LATER_TOMORROW:
      case MENU_COMMAND.LATER_NEXT_WEEK:
        return;
      default: {
        const unhandled: never = command;
        console.error(`The menu command ${String(unhandled)} has no handler.`);
      }
    }
  };

  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const listening = menuCommandsModule.addListener("onCommand", ({ command, index }) =>
      latest.current(command, index),
    );

    return () => listening.remove();
  }, []);

  const done = settleStopWords(TASK_STATUS.DONE, working);
  const doneKept = keptStatusWords(TASK_STATUS.DONE);
  const dismiss = () => setAsking(ASK.NONE);

  return (
    <>
      {subject.laterSheet}
      <ConfirmAsk
        title={SIGN_OUT_ASK.TITLE}
        act={SIGN_OUT_ASK.ACT}
        destructive
        presented={asking === ASK.SIGN_OUT}
        onAct={() => {
          dismiss();
          signOutNow();
        }}
        onDismiss={dismiss}
      />
      <ConfirmAsk
        title={done.title}
        message={done.body}
        act={done.verb}
        destructive
        presented={asking === ASK.MARK_DONE}
        onAct={() => {
          dismiss();
          markDone(askedTaskId, true);
        }}
        onDismiss={dismiss}
      />
      <ConfirmAsk
        title={doneKept.title}
        message={doneKept.body}
        act={doneKept.verb}
        presented={asking === ASK.MARK_DONE_KEPT}
        onAct={() => {
          dismiss();
          markDone(askedTaskId);
        }}
        onDismiss={dismiss}
      />
    </>
  );
}
