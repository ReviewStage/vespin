import { turnHeld } from "@repo/features/agent-status";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  type ListedAgent,
  listedAgentOfPage,
} from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { agentHolder, type InboxHolderAgent } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { NumberedAddress } from "@repo/features/link-grammar";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { managerAskMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  managerIsOnlyYours,
  managerLockWords,
  managerSharedWithCount,
} from "@repo/features/manager-members-view";
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
  managerViewOnInbox,
  managerViewsShown,
  shownManagerView,
} from "@repo/features/manager-overview-model";
import type { PagePlace } from "@repo/features/page-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { TRANSCRIPT_COPY } from "@repo/features/transcript-copy";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  CHOICE_BAR_LOOK,
  ChoiceBar,
  dropBelowStart,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  IconButton,
  type KeptShown,
  moreLabel,
  NOT_FOUND_THING,
  NotFound,
  PaneBar,
  SideSplit,
  TOOLBAR_CORNERS,
  Toolbar,
  ToolbarBadge,
  type ToolbarTitleEdit,
  useKeptShown,
  useMenu,
  useSideSplit,
  whileKeptShown,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  agentTab,
  pageTab,
  STRIP_TAB_KIND,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { Predicate } from "effect";
import {
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { readFailedShown } from "../failure-report.js";
import { useFeatureFlag } from "../feature-flags.js";
import { FIND_PAGE, FindScope } from "../find-in-tab.js";
import { focusSeek } from "../focus-seek.js";
import { useInboxMailThread } from "../inbox-route.js";
import { HERE } from "../places/pressed-address.js";
import { useInboxDoor } from "../places/routed-doors.js";
import { useRoutedExits } from "../places/routed-exits.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSteadyDoor } from "../steady-door.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { AddressesOpenHere } from "../tasks/addresses-open-here.js";
import { agentPageFailure, agentPageQueryOptions } from "../tasks/agent-reads.js";
import { ListedAgentCallButton } from "../tasks/agent-talk.js";
import { useChiefAsks } from "../tasks/chief-composer.js";
import { isOwnChiefOfStaff } from "../tasks/chief-setup.js";
import { useDropsHanded } from "../tasks/handed-drops.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import { ThreadDoneKey } from "../tasks/inbox-feed.js";
import { BareInboxZeroContext } from "../tasks/inbox-zero.js";
import { ManagerAsksProvider, useManagerAsks } from "../tasks/manager-chat-ask.js";
import { ManagerChatBackground, useManagerBackground } from "../tasks/manager-chat-background.js";
import { ManagerInstructionsProvider } from "../tasks/manager-chat-intro.js";
import { ManagerChatPinsTab } from "../tasks/manager-chat-pins-tab.js";
import { ManagerThreadTab } from "../tasks/manager-chat-tab.js";
import {
  ChatPlaceProvider,
  type OpenedThread,
  ThreadDoorsProvider,
  ThreadResolveButton,
  ThreadSlackMark,
} from "../tasks/manager-chat-threads.js";
import { useManagerInboxStanding } from "../tasks/manager-inbox-count.js";
import { useManagerNameOf } from "../tasks/manager-name.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { asksTranscriptLine, useMessageAsked } from "../tasks/message-links.js";
import {
  OpenSkillFileProvider,
  type SkillFileAsk,
  skillFilePressed,
} from "../tasks/open-skill-file.js";
import { ChosenPageAsk } from "../tasks/page-ask-dock.js";
import { lockOf, PrivateLock } from "../tasks/private-name.js";
import { ManagerGlyph } from "../tasks/tab-look.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { PULL_REQUEST_VIEW, THREAD_PANE_WIDTH } from "../tasks/task-tab-model.js";
import type { AgentThreads } from "../tasks/threads-dock.js";
import { useListedPullRequest } from "../tasks/use-agent-pull-request.js";
import { type AgentsControl, placeAgents, type TaskAgentsControl } from "../tasks/use-agents.js";
import { openPullRequestsHere } from "../tasks/use-open-link.js";
import { usePinnedThreads } from "../tasks/use-pinned-threads.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { type TaskInboxControl, useTaskInbox } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectDeveloperMode, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuEntry } from "./action-menu.js";
import { copyTranscriptEntry, useAgentActions } from "./agent-actions.js";
import {
  AGENT_THING,
  AgentPageLoading,
  MANAGER_VIEWS_LABEL,
  managerViews,
  PHONE_PLACE,
} from "./agent-page-frame.js";
import { useAgentRowMenu } from "./agent-row-menu.js";
import { InboxViews, ManagerInboxViews, useInboxView } from "./inbox-views.js";
import { AgentPane } from "./main-tabs.js";
import { managerMembersQuery, membersOf } from "./manager-members.js";
import { ManagerOverview, useManagerOverviewHolds } from "./manager-overview.js";
import {
  MANAGER_SIDEBAR_OPENED,
  MANAGER_SIDEBAR_TAB,
  type ManagerPageHeld,
  type ManagerPagesHeld,
  managerViewOf,
  showsThreadBeside,
} from "./manager-page-held.js";
import { MANAGER_SETTINGS } from "./manager-settings-section.js";
import {
  ManagerSidebar,
  type ManagerSidebarBodies,
  ManagerSidebarButtons,
  type ManagerSidebarDoors,
  sidebarTabOfView,
  TranscriptBar,
  useManagerSidebar,
} from "./manager-sidebar.js";
import { ManagerSidebarAutomations, NewManagerAutomation } from "./manager-sidebar-automations.js";
import { ManagerSidebarOverview } from "./manager-sidebar-overview.js";
import { ManagerSidebarSettings } from "./manager-sidebar-settings.js";
import { type OwnAgentPlace, OwnAgentPlaceProvider, useOwnAgentPlace } from "./own-agent-place.js";
import { AgentDetails, AgentTitleMenu, DETAILS, inboxEntry } from "./phone-agent-head.js";
import type { TaskHeadBack } from "./phone-head.js";
import { PhoneBack, PhoneHead, PlaceMore, phoneBar, phoneFindGroups } from "./phone-head.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";
import {
  SIDE_PANEL_HOST,
  SidePanel,
  showPullRequest,
  taskCards,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";
import { THREAD_PANE_WORDS, ThreadPane } from "./thread-pane.js";

const NOT_READ = "Couldn't load this agent.";

const OWN_AGENT_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
  APP_COMMAND.DELETE,
];

const THREAD_PANE_CHAT_MIN = 400;

const THREAD_PANE_BACK = {
  label: THREAD_PANE_WORDS.BACK,
  place: THREAD_PANE_WORDS.BACK_PLACE,
} as const;

type AgentFound =
  | { readonly taskId: string }
  | { readonly agent: ListedAgent }
  | { readonly missing: true }
  | { readonly reading: true }
  | {
      readonly failed: true;
      readonly beneath: FailureFacts | undefined;
      readonly onRetry: () => void;
    };

function placeFound(agent: ListedAgent): AgentFound {
  return agent.taskId === null ? { agent } : { taskId: agent.taskId };
}

function useAgentFound(
  tasks: Pick<TasksControl, "agentsCarried" | "listFailed">,
  agentId: string,
): AgentFound {
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);
  const pending = useAgentPending(agentId);
  const unlisted = listed === undefined && !pending && (tasks.agentsCarried || tasks.listFailed);
  const read = useQuery({ ...agentPageQueryOptions(agentId), enabled: unlisted });

  if (listed !== undefined) return placeFound(listed);

  if (pending) return { reading: true };

  if (read.isPending) return { reading: true };
  const answer = read.data;

  if (answer !== undefined && !("failure" in answer)) {
    return placeFound(listedAgentOfPage(answer.agent));
  }

  if (answer !== undefined && answer.failure === AGENT_CALL_FAILURE.NOT_FOUND) {
    return { missing: true };
  }

  return { failed: true, beneath: agentPageFailure(read), onRetry: () => void read.refetch() };
}

function useOwnAgents(
  control: TaskAgentsControl,
  agent: ListedAgent,
  place: OwnAgentPlace,
): AgentsControl {
  const { skills, keywords } = place;

  const pullRequest = useListedPullRequest(agent.id);

  return useMemo(() => {
    const archived = agent.archivedAt !== undefined;

    return {
      ...placeAgents(control, {
        agents: archived ? [] : [agent],
        archived: archived ? [agent] : [],
        pullRequests: new Map(pullRequest === undefined ? [] : [[agent.id, pullRequest]]),
      }),
      agentIds: [agent.id],
      heldIds: [agent.id],
      readSkills: skills,
      keywords,
    };
  }, [control, agent, pullRequest, skills, keywords]);
}

interface OwnAgentThreads {
  readonly inbox: TaskInboxControl;
  readonly threads: AgentThreads | undefined;
}

function useOwnAgentThreads(
  tasks: TasksControl,
  agents: AgentsControl,
  agentId: string,
  onOpenHere: (item: InboxItem) => boolean,
): OwnAgentThreads {
  const control = useTaskInbox({
    taskId: undefined,
    agentId,
    shown: tasks.shown,
    waiting: false,
    readerId: tasks.me,
    agents,
  });

  const inbox = useInboxDoor(tasks);

  const onOpen = useSteadyDoor((item: InboxItem) => {
    if (!onOpenHere(item)) inbox.openItem({ itemId: item.id, opened: true });
  });

  const { open, settled, waiting } = control.board;

  const threads = useMemo(() => {
    const posted = [...open, ...settled]
      .filter((item) => item.agentId === agentId)
      .toSorted((a, b) => b.updatedAt - a.updatedAt);

    if (posted.length === 0) return undefined;

    return {
      waiting: waiting.filter((item) => item.agentId === agentId),
      posted,
      onOpen,
    };
  }, [open, settled, waiting, agentId, onOpen]);

  return { inbox: control, threads };
}

function AccessTag({ agent, lock }: { agent: ListedAgent; lock: string }): React.JSX.Element {
  const onlyYours = managerIsOnlyYours(agent);
  const { data } = useQuery({ ...managerMembersQuery(agent.id), enabled: !onlyYours });
  const people = membersOf(data)?.length;

  if (!onlyYours && people === undefined) return <PrivateLock words={lock} />;

  return (
    <ToolbarBadge icon={<GLYPH.PRIVATE_CHANNEL />}>
      {people === undefined ? lock : managerSharedWithCount(people)}
    </ToolbarBadge>
  );
}

function OwnAgentHead({
  tasks,
  agents,
  agent,
  label,
  away,
  managerDetails,
  threads,
  onOpenPullRequest,
  instructions,
  sidebar,
}: {
  sidebar: ManagerSidebarDoors | undefined;
  tasks: TasksControl;
  agents: AgentsControl;
  agent: ListedAgent;
  label: string;
  away: TaskHeadBack | undefined;
  managerDetails: ManagerDetailsDoors | undefined;
  threads: AgentThreads | undefined;
  onOpenPullRequest: (pullRequest: NumberedAddress) => void;
  instructions: RefObject<(() => void) | undefined>;
}): React.JSX.Element {
  const { shown } = tasks;
  const titleMenu = useMenu(shown);

  const actions = useAgentActions(agent, agents, {
    label,
    shown,
    terminals: {},
    onDeleted: away?.onPress,
  });

  const { onCopy, onOpenTerminal, deletion } = actions.doors;
  const copies = shown ? onCopy : undefined;
  useShortcutTarget(shown ? actions.subject : undefined, OWN_AGENT_KEYS);
  useAppCommand(
    APP_COMMAND.COPY_CONTENT,
    copies === undefined ? undefined : () => copies(TRANSCRIPT_COPY.CONCISE),
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.COPY_FULL_TRANSCRIPT,
    copies === undefined ? undefined : () => copies(TRANSCRIPT_COPY.FULL),
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.DELETE,
    shown && deletion !== undefined && deletion.disabled !== true ? deletion.onSelect : undefined,
    FOCUSED_OFFER,
  );

  const { onSettings } = actions.doors;
  const demo = useInDemo();

  useLayoutEffect(() => {
    instructions.current = onSettings ?? (demo ? inviteFromDemo : undefined);
  }, [instructions, onSettings, demo]);

  const agentMenu = useAgentRowMenu(agent, actions, { name: label, shown });

  const { rename } = actions;
  const editing = rename.editing;

  const titleEdit: ToolbarTitleEdit | undefined = editing
    ? {
        label: "Agent name",
        maxLength: AGENT_BOUNDS.MAX_TITLE_CHARS,
        onEnd: (end) => rename.end(end.value),
      }
    : undefined;

  const lead =
    agent.face === undefined ? undefined : (
      <ManagerGlyph
        face={agent.face}
        status={turnHeld(agent.turn) ? undefined : agent.status}
        showsWork
      />
    );

  const more = (
    <PlaceMore
      thing={AGENT_THING}
      shown={shown}
      groups={() => [
        ...(sidebar?.transcript === undefined ? [] : [[sidebar.transcript]]),
        ...agentMenu.groups(actions.subject, { onCopy, onOpenTerminal }),
      ]}
    />
  );

  const phoneEnd =
    managerDetails === undefined ? (
      <AgentDetails
        agent={agent}
        agents={agents}
        actions={actions}
        shown={shown}
        threads={threads}
        onOpenPullRequest={onOpenPullRequest}
      />
    ) : (
      <ManagerDetails
        {...managerDetails}
        managerId={agent.id}
        shown={shown}
        chatActs={() => [
          ...phoneFindGroups().flat(),
          ...(onCopy === undefined ? [] : [copyTranscriptEntry(onCopy, actions.subject)]),
        ]}
      />
    );

  const lock = managerLockWords(agent);

  return (
    <>
      {away === undefined ? (
        <Toolbar
          lead={onSettings === undefined ? lead : undefined}
          title={editing ? (rename.asked ?? label) : label}
          titleReplayMasked
          titlePress={
            onSettings === undefined
              ? undefined
              : { label: MANAGER_SETTINGS, lead, onPress: onSettings }
          }
          titleMenu={{ contextMenu: titleMenu.contextMenu(), keyMenu: titleMenu.keyMenu }}
          titleEdit={titleEdit}
          tag={lock === undefined ? undefined : <AccessTag agent={agent} lock={lock} />}
          actions={
            <>
              <ListedAgentCallButton agent={agent} control={agents} />
              {more}
              {sidebar === undefined ? null : (
                <ManagerSidebarButtons managerId={agent.id} sidebar={sidebar} />
              )}
            </>
          }
        />
      ) : (
        <PhoneHead
          place={PHONE_PLACE}
          start={<PhoneBack back={away} />}
          title={editing ? (rename.asked ?? label) : label}
          titleReplayMasked
          titleEdit={titleEdit}
          titleStart={editing ? undefined : lead}
          titleEnd={editing ? undefined : lockOf(agent)}
          titleTrigger={titleMenu.trigger(dropBelowStart)}
          end={phoneEnd}
          corners={TOOLBAR_CORNERS.FIT}
        />
      )}
      {titleMenu.drawn === undefined ? null : away !== undefined ? (
        <AgentTitleMenu
          agent={agent}
          actions={actions}
          menu={titleMenu.drawn}
          onClose={titleMenu.close}
        />
      ) : (
        <ActionMenu
          label={moreLabel(AGENT_THING)}
          menu={titleMenu.drawn}
          groups={agentMenu.groups(actions.subject)}
          onClose={titleMenu.close}
        />
      )}
      {actions.dialog}
      {agentMenu.dialog}
    </>
  );
}

function useOwnAgentHolder(agent: ListedAgent, agents: AgentsControl) {
  const nameOf = useManagerNameOf();
  const name = nameOf(agent, agents.models);
  const { id, model, workspaceId, repository, face, isPrivate, managerRole } = agent;

  return useMemo(() => {
    const named: InboxHolderAgent = {
      id,
      name,
      model,
      workspaceId,
      repository,
      ...(face === undefined ? undefined : { face }),
      ...(isPrivate === true ? { isPrivate } : undefined),
      ...(managerRole === undefined ? undefined : { managerRole }),
    };

    return agentHolder(named);
  }, [id, name, model, workspaceId, repository, face, isPrivate, managerRole]);
}

function KeptShownNow({
  kept,
  children,
}: {
  kept: KeptShown;
  children: (shown: boolean) => React.ReactNode;
}): React.ReactNode {
  return children(useSyncExternalStore(kept.listen, kept.now, kept.now));
}

function OwnAgentPage({
  tasks,
  agent,
  away,
  staged,
  held,
}: {
  tasks: TasksControl;
  agent: ListedAgent;
  away: TaskHeadBack | undefined;
  staged: boolean;
  held: ManagerPageHeld;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  useShellMark(SHELL_MARK.TASK_PAGE);
  const { sidePanel } = tasks;
  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.takeTabKeys);
  const area = useRef<HTMLDivElement | null>(null);

  const holdArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      const left = onArea(element);

      return () => {
        area.current = null;
        left?.();
      };
    },
    [onArea],
  );

  const { workspaceId, repository } = agent;

  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus }, pressed);

  const openPanelTab = (tab: SidePanelTab, at?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab, place: at });

  const openFile = useSteadyDoor((path: string, lines: OpenFileLines | undefined) =>
    onPressTab({
      kind: TAB_PRESS.FILE,
      ref:
        lines === undefined
          ? { path }
          : { path, startLine: lines.startLine, endLine: lines.endLine },
      commit: lines?.commit,
      reads: repository === null ? undefined : { place: { workspaceId, repository }, repository },
    }),
  );

  const place = useOwnAgentPlace(
    tasks,
    agent,
    tasks.agents.models,
    repository === null ? undefined : openFile,
  );

  const agents = useOwnAgents(tasks.agents, agent, place);

  const manager = agent.kind === AGENT_KIND.MANAGER;

  const tabbed = manager && away === undefined;
  const mailThread = useInboxMailThread(agent.id);
  const keptView = useSelector(held.view);
  const chosenView = managerViewOf(keptView, mailThread.thread);
  const setView = (next: ManagerView) => held.view.setState(() => next);
  const sidebarOn = useFeatureFlag(FEATURE_FLAG.MANAGER_SIDEBAR) === true && tabbed;
  const viewTabbed = tabbed && !sidebarOn;
  const sidebar = useManagerSidebar({ on: sidebarOn, held, panel: sidePanel });
  const { behind } = useRoutedExits();
  const { history } = useRouter();

  const backToChat = () => {
    const chat = { view: MANAGER_VIEW.MESSAGES, threads: undefined };
    const { href, pathname } = history.location;

    if (behind.backTo({ address: pathname, manager: chat })) return;
    behind.upTo({ address: href, manager: chat }, () => setView(MANAGER_VIEW.MESSAGES));
    mailThread.onThread(undefined, true);
  };

  const developer = useAppStateSlice(selectDeveloperMode) === true;

  useChiefAsks(() => setView(MANAGER_VIEW.MESSAGES), manager && isOwnChiefOfStaff(agent, tasks.me));
  const messageAsked = useMessageAsked(agent.id);

  const chosenThread = useSelector(held.inboxThread);
  const inboxView = useInboxView(chosenThread, mailThread);

  const setChosenThread = (next: string | undefined) => held.inboxThread.setState(() => next);

  const landOnChatAsk = (item: Pick<InboxItem, "key">): boolean => {
    const message = managerAskMessage(item, agent.kind);

    if (message !== undefined) {
      tasks.onRevealMessage({
        kind: LINK_DESTINATION.MESSAGE,
        agentId: agent.id,
        messageId: message,
      });
    }

    return message !== undefined;
  };

  const openThreadHere = (item: InboxItem): boolean => {
    if (landOnChatAsk(item)) return true;

    if (!tabbed) return false;
    setChosenThread(item.id);
    setView(MANAGER_VIEW.INBOX);

    return true;
  };

  const { inbox, threads } = useOwnAgentThreads(tasks, agents, agent.id, openThreadHere);

  const holder = useOwnAgentHolder(agent, agents);

  const inboxStanding = useManagerInboxStanding({
    on: manager,
    readerId: tasks.me,
    inbox,
    holder,
    managerId: agent.id,
  });

  const heldView = manager
    ? shownManagerView(chosenView, developer && tabbed)
    : MANAGER_VIEW.MESSAGES;

  const sidebarView = sidebarOn ? sidebarTabOfView(heldView) : undefined;

  const view =
    sidebarView !== undefined
      ? MANAGER_VIEW.MESSAGES
      : tabbed
        ? managerViewOnInbox(heldView, inboxStanding)
        : heldView;

  const { show: showInSidebar } = sidebar;
  useLayoutEffect(() => {
    if (sidebarView !== undefined) showInSidebar(sidebarView);
  }, [sidebarView, showInSidebar]);

  const viewKept = keptView !== undefined;

  useEffect(() => {
    if (view !== heldView || !viewKept) held.view.setState(() => view);
  }, [view, heldView, viewKept, held]);

  const asks = useManagerAsks({
    managerId: agent.id,
    workspaceId: agent.workspaceId,
    inbox,
    agents,
    readerId: tasks.me,
  });

  const views = useTabViews();
  const label = nameOf(agent, agents.models);

  const instructions = useRef<(() => void) | undefined>(undefined);
  const editInstructions = useCallback(() => instructions.current?.(), []);

  const pagePlace = useMemo(() => ({ agentId: agent.id }), [agent.id]);
  const cards = taskCards({ agents, held: views.held, chosen: () => false, pages: pagePlace });
  const findSubject = useMemo(() => ({ agent: agent.id }), [agent.id]);
  const drawing = useSidePanelDrawing(sidePanel);
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);

  const optionKeys = useOptionKeysIn(area);

  const openSkillFile = useSteadyDoor((skill: SkillFileAsk) => onPressTab(skillFilePressed(skill)));

  const openPullRequest = useSteadyDoor((pullRequest: NumberedAddress) =>
    showPullRequest(
      { ...sidePanel, onOpen: openPanelTab },
      pullRequest,
      PULL_REQUEST_VIEW.CONVERSATION,
    ),
  );

  const openPageBeside = useSteadyDoor((page: string, at: PagePlace) =>
    openPanelTab(pageTab(page), at),
  );

  const openHere = useSteadyDoor(
    openPullRequestsHere(
      {
        kind: HERE.TASK,
        taskId: undefined,
        agentId: agent.id,
        workspaceId,
        repository,
        agentIds: agents.agentIds,
        heldIds: agents.heldIds,
      },
      openPullRequest,
      openPageBeside,
    ),
  );

  const ids = useId();

  const panels = (value: ManagerView) => ({ tab: `${ids}tab-${value}`, panel: `${ids}panel` });
  const chat = manager && view === MANAGER_VIEW.MESSAGES;
  const chosenBackground = useManagerBackground(agent.background);
  const background = chat ? chosenBackground : undefined;

  const openTarget = (target: ToolTarget) => {
    if (target.kind !== TOOL_TARGET.TASK) return;

    if (target.agent === undefined) tasks.onShowTask(target.task);
    else tasks.onShowAgent(target.task, target.agent);
  };

  const shownThread =
    sidePanel.open &&
    sidePanel.tab !== undefined &&
    !Predicate.isString(sidePanel.tab) &&
    sidePanel.tab.kind === STRIP_TAB_KIND.THREAD
      ? sidePanel.tab.thread
      : undefined;

  const openThread = useSteadyDoor(({ root }: OpenedThread) =>
    openPanelTab(threadTab(root, agent.id)),
  );

  const kept = useKeptShown();
  const besideThread = useSelector(held.besideThread);
  const reopened = useRef(held.besideThread.state);

  if (!tasks.shown || !kept.now()) reopened.current = besideThread;

  const setBesideThread = useCallback(
    (root: string | undefined) => {
      reopened.current = undefined;
      held.besideThread.setState(() => root);
    },
    [held],
  );

  const threadWidth = useSelector(held.threadWidth);
  const setThreadWidth = (width: number | undefined) => held.threadWidth.setState(() => width);
  const sidebarThread = sidebar.tab === MANAGER_SIDEBAR_OPENED.THREAD;
  const threadShown = !sidebarOn || (sidebar.open && sidebarThread);

  const threadDoors = useMemo(
    () =>
      tabbed
        ? {
            open: threadShown ? besideThread : undefined,
            onOpen: ({ root }: OpenedThread) => {
              setBesideThread(root);

              if (sidebarOn) showInSidebar(MANAGER_SIDEBAR_OPENED.THREAD);
            },
          }
        : { open: shownThread, onOpen: openThread },
    [
      tabbed,
      besideThread,
      setBesideThread,
      shownThread,
      openThread,
      threadShown,
      sidebarOn,
      showInSidebar,
    ],
  );

  const summary =
    agents.agents?.find((each) => each.id === agent.id) ??
    agents.archived?.find((each) => each.id === agent.id);

  const [expandedThread, setExpandedThread] = useState<string | undefined>(undefined);
  const threadExpanded = besideThread !== undefined && expandedThread === besideThread;
  useEffect(() => {
    if (besideThread === undefined) setExpandedThread(undefined);
  }, [besideThread]);

  const split = useSideSplit({
    open: sidebarOn
      ? sidebar.open
      : tabbed && showsThreadBeside(view) && summary !== undefined && besideThread !== undefined,
    expanded: sidebarOn
      ? sidePanel.fullScreen || (sidebarThread && threadExpanded)
      : threadExpanded,
    width: sidebarOn ? sidebar.width : threadWidth,
    bounds: THREAD_PANE_WIDTH,
    mainMin: THREAD_PANE_CHAT_MIN,
    label: sidebarOn ? "Resize panel" : THREAD_PANE_WORDS.RESIZE,
    onResize: sidebarOn ? sidebar.onResize : setThreadWidth,
  });

  const viewFind = (
    page:
      | typeof FIND_PAGE.MANAGER_INBOX
      | typeof FIND_PAGE.MANAGER_OVERVIEW
      | typeof FIND_PAGE.MANAGER_PINS,
  ) => ({
    active: tasks.shown && !sideFocused && split.sideHeld === sidebarOn,
    subject: { page, at: agent.id },
  });

  const closeThread = () => {
    if (messageAsked?.thread === true && messageAsked.messageId === besideThread) {
      tasks.onMessageRevealed(messageAsked.ask);
    }

    if (sidebarOn) sidebar.leave(MANAGER_SIDEBAR_OPENED.THREAD);
    setBesideThread(undefined);
  };

  const closePanelTab = () => {
    if (sidePanel.tab === undefined) return;
    sidebar.leave(MANAGER_SIDEBAR_OPENED.PANEL);
    sidePanel.onClose(sidePanel.tab);

    if (sidePanel.strip.length === 1) sidePanel.onSetOpen(false);
  };

  const uncoverChat = () => {
    if (sidebarOn) sidebar.onHide();
    else setBesideThread(undefined);
  };

  const closeGone = (root: string) =>
    held.besideThread.setState((open) => (open === root ? undefined : open));

  const threadAlone = useRef(false);
  useLayoutEffect(() => {
    threadAlone.current = split.alone;
  });

  const askedAt = messageAsked?.ask;
  const asksThread = messageAsked?.thread === true;
  useEffect(() => {
    if (askedAt === undefined) return;

    const transcript = views.held.agents.get(agent.id)?.messages;

    if (view === MANAGER_VIEW.TRANSCRIPT && asksTranscriptLine(messageAsked, transcript)) return;
    setView(MANAGER_VIEW.MESSAGES);

    if (!asksThread && threadAlone.current) uncoverChat();
  }, [askedAt]);
  const revealing = useRef(false);
  useDropsHanded(manager ? agent.id : undefined, () => {
    if (view !== MANAGER_VIEW.MESSAGES) {
      revealing.current = true;
      setView(MANAGER_VIEW.MESSAGES);
    } else if (threadAlone.current) uncoverChat();
  });
  useLayoutEffect(() => {
    if (!revealing.current || view !== MANAGER_VIEW.MESSAGES) return;
    revealing.current = false;

    if (split.alone) uncoverChat();
  });
  useEffect(() => {
    const root = area.current;

    if (root === null) return undefined;

    const claim = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".manager-thread-pane") !== null
      ) {
        reopened.current = undefined;
      }
    };

    root.addEventListener("focusin", claim);

    return () => root.removeEventListener("focusin", claim);
  }, []);
  const alone = split.alone;

  const chatBeside =
    (view === MANAGER_VIEW.MESSAGES || view === MANAGER_VIEW.TRANSCRIPT) &&
    !alone &&
    !sidePanel.fullScreen;

  const phone = usePhoneRoom();
  useEffect(() => {
    const root = area.current;

    const lost = () => {
      const active = document.activeElement;
      const column = root?.querySelector(".desktop-task-column");

      return active === null || active === document.body || column?.contains(active) === true;
    };

    const pane = root?.querySelector(".manager-thread-pane");

    if (phone || !alone || !tasks.shown || pane === null || pane === undefined || !lost())
      return undefined;

    return focusSeek({
      find: () => pane.querySelector<HTMLElement>(".composer-editor"),
      act: (editor) => {
        if (lost()) editor.focus();
      },
    });
  }, [phone, alone, besideThread, tasks.shown]);
  useAppCommand(
    APP_COMMAND.CLOSE_THREAD,
    split.open && threadShown && tasks.shown && !sideFocused ? closeThread : undefined,
  );

  const threadPane =
    summary === undefined || besideThread === undefined ? null : (
      <ThreadPane
        tab={threadTab(besideThread, agent.id)}
        alone={split.crowded && !sidebarOn}
        seated={sidebarOn}
        findable={tasks.shown && !sideFocused && split.sideHeld}
        doneKey={
          <ThreadDoneKey
            tasks={tasks}
            agents={agents}
            inbox={inbox}
            holder={holder}
            managerId={agent.id}
            workspaceId={agent.workspaceId}
            root={besideThread}
            keys={tasks.shown && !sideFocused && split.sideHeld}
          />
        }
        detail={<ThreadSlackMark agentId={agent.id} root={besideThread} />}
        resolve={
          <ThreadResolveButton agentId={agent.id} root={besideThread} onResolved={closeThread} />
        }
        back={THREAD_PANE_BACK}
        expand={
          split.crowded
            ? undefined
            : {
                expanded: threadExpanded,
                onToggle: () => setExpandedThread(threadExpanded ? undefined : besideThread),
              }
        }
        onClose={closeThread}
      >
        <OptionKeysContext.Provider
          value={tasks.shown && !sideFocused && split.sideHeld ? optionKeys : undefined}
        >
          <KeptShownNow key={besideThread} kept={kept}>
            {(pageShown) => {
              if (!tasks.shown || !pageShown) reopened.current = besideThread;

              return (
                <ManagerThreadTab
                  agent={summary}
                  control={agents}
                  shown={tasks.shown && !sidePanel.fullScreen}
                  root={besideThread}
                  chatBeside={chatBeside}
                  onOpenTarget={openTarget}
                  cards={cards.agent(agent.id)}
                  onGone={() => closeGone(besideThread)}
                  place={held.threadPlace(besideThread)}
                  takesFocus={besideThread !== reopened.current || split.alone || asksThread}
                />
              );
            }}
          </KeptShownNow>
        </OptionKeysContext.Provider>
      </ThreadPane>
    );

  const thread =
    summary === undefined || !manager
      ? undefined
      : (tab: ThreadStripTab, shown: boolean) => (
          <OptionKeysContext.Provider value={shown && sideFocused ? optionKeys : undefined}>
            <KeptShownNow key={tab.thread} kept={kept}>
              {(pageShown) => (
                <ManagerThreadTab
                  agent={summary}
                  control={agents}
                  shown={shown && tasks.shown}
                  root={tab.thread}
                  chatBeside={chatBeside}
                  onOpenTarget={openTarget}
                  cards={cards.agent(agent.id)}
                  takesFocus={
                    shown &&
                    (sidePanel.fullScreen ||
                      asksThread ||
                      (sideFocused && tasks.shown && pageShown))
                  }
                />
              )}
            </KeptShownNow>
          </OptionKeysContext.Provider>
        );

  const inboxShown = sidebarOn
    ? sidebar.tab === MANAGER_SIDEBAR_TAB.INBOX
    : manager && view === MANAGER_VIEW.INBOX;

  const inboxViews = inboxShown ? <InboxViews choice={inboxView} open={tasks.shown} /> : undefined;

  const viewTabs = sidebarOn ? (
    view === MANAGER_VIEW.TRANSCRIPT ? (
      <TranscriptBar onBack={() => setView(MANAGER_VIEW.MESSAGES)} />
    ) : null
  ) : tabbed ? (
    <PaneBar
      actions={inboxViews}
      middle={
        <ManagerViewBar
          tasks={tasks}
          managerId={agent.id}
          needsYou={inboxStanding.needsYou}
          inbox={inboxStanding.holds}
          waiting={threads?.waiting.length ?? 0}
          developer={developer}
          view={view}
          panels={panels}
          onChange={setView}
        />
      }
    />
  ) : null;

  const overviewBody = (
    <ManagerOverview tasks={tasks} manager={agent} threads={threads} staged={staged} />
  );

  const pinsBody = (
    <FindScope {...viewFind(FIND_PAGE.MANAGER_PINS)}>
      <ManagerChatPinsTab
        tasks={tasks}
        agents={agents}
        inbox={inbox}
        holder={holder}
        managerId={agent.id}
        workspaceId={agent.workspaceId}
        shown={tasks.shown && !sidePanel.fullScreen && (sidebarOn || !split.alone)}
      />
    </FindScope>
  );

  const inboxBody = (
    <FindScope {...viewFind(FIND_PAGE.MANAGER_INBOX)}>
      <ManagerInboxViews
        choice={inboxView}
        tasks={tasks}
        agents={agents}
        inbox={inbox}
        holder={holder}
        managerId={agent.id}
        workspaceId={agent.workspaceId}
        shown={tasks.shown && !sidePanel.fullScreen && (sidebarOn || !split.alone)}
        focus={chosenThread}
        keysAside={sideFocused || split.sideHeld !== sidebarOn}
        onFeedKeys={() => setFocus(COLUMN.MAIN)}
        mailThread={mailThread}
      />
    </FindScope>
  );

  const panelBody =
    drawing.panel === undefined ? null : (
      <ChosenPageAsk
        thread={
          besideThread === undefined ? undefined : { managerId: agent.id, root: besideThread }
        }
        readerId={tasks.me}
      >
        <SidePanel
          {...drawing}
          panel={drawing.panel}
          seated={sidebarOn}
          host={{
            kind: SIDE_PANEL_HOST.AGENT,
            agentId: agent.id,
            repository,
            phone: away === undefined ? undefined : { back: label, onBack: sidePanel.onToggle },
            thread,
          }}
          workspaceId={workspaceId}
          agents={agents}
          views={views}
          shown={tasks.shown}
          focused={sideFocused}
          onOpenTarget={openTarget}
        />
      </ChosenPageAsk>
    );

  const sidebarBodies: ManagerSidebarBodies = {
    [MANAGER_SIDEBAR_TAB.OVERVIEW]: () => (
      <FindScope {...viewFind(FIND_PAGE.MANAGER_OVERVIEW)}>
        <ManagerSidebarOverview tasks={tasks} managerId={agent.id} />
      </FindScope>
    ),
    [MANAGER_SIDEBAR_TAB.INBOX]: () => (
      <BareInboxZeroContext value={true}>{inboxBody}</BareInboxZeroContext>
    ),
    [MANAGER_SIDEBAR_TAB.AUTOMATIONS]: () => (
      <ManagerSidebarAutomations tasks={tasks} managerId={agent.id} />
    ),
    [MANAGER_SIDEBAR_TAB.SETTINGS]: () => (
      <ManagerSidebarSettings
        agent={agent}
        agents={agents}
        shown={tasks.shown}
        instructionsDraft={held.instructionsDraft}
      />
    ),
    [MANAGER_SIDEBAR_OPENED.PINNED]: () => pinsBody,
    [MANAGER_SIDEBAR_OPENED.THREAD]: () => threadPane,
    [MANAGER_SIDEBAR_OPENED.PANEL]: () => panelBody,
  };

  return (
    <OwnAgentPlaceProvider place={place} readerId={tasks.me}>
      <OpenSkillFileProvider value={openSkillFile}>
        <ManagerAsksProvider value={manager ? asks : undefined}>
          <AddressesOpenHere open={openHere} ownAgentId={agent.id}>
            <div
              ref={holdArea}
              className="desktop-task relative flex min-h-0 flex-1"
              data-panel-open={String(sidePanel.open && !sidebarOn)}
            >
              <Fill
                as={FILL_ELEMENT.SECTION}
                className="agent-page"
                aria-label={label}
                data-chat={chat ? "" : undefined}
                data-background={background?.kind}
                data-sidebar={sidebarOn ? "" : undefined}
                hidden={sidePanel.fullScreen && !sidebarOn}
              >
                {background === undefined ? null : (
                  <ManagerChatBackground
                    agentId={agent.id}
                    background={background}
                    color={agent.face?.color ?? MANAGER_FACE_COLOR.GRAY}
                  />
                )}
                {away !== undefined && view !== MANAGER_VIEW.MESSAGES ? (
                  <PhoneHead
                    place={PHONE_PLACE}
                    start={<PhoneBack back={{ label, onPress: backToChat }} />}
                    title={MANAGER_VIEW_WORDS[view]}
                    end={inboxViews}
                    corners={TOOLBAR_CORNERS.FIT}
                  />
                ) : (
                  <OwnAgentHead
                    tasks={tasks}
                    agents={agents}
                    agent={agent}
                    label={label}
                    away={away}
                    managerDetails={
                      manager ? { needsYou: inboxStanding.needsYou, onOpen: setView } : undefined
                    }
                    threads={threads}
                    onOpenPullRequest={openPullRequest}
                    instructions={instructions}
                    sidebar={
                      sidebarOn
                        ? {
                            open: sidebar.open,
                            onToggle: sidebar.onToggle,
                            pinnedShown:
                              sidebar.open && sidebar.tab === MANAGER_SIDEBAR_OPENED.PINNED,
                            onPinned: () => showInSidebar(MANAGER_SIDEBAR_OPENED.PINNED),
                            transcript: developer
                              ? {
                                  label: MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT],
                                  icon: <GLYPH.TERMINAL />,
                                  onSelect: () => setView(MANAGER_VIEW.TRANSCRIPT),
                                }
                              : undefined,
                          }
                        : undefined
                    }
                  />
                )}
                {split.crowded ? viewTabs : null}
                <SideSplit
                  split={split}
                  side={
                    <ThreadDoorsProvider value={manager ? threadDoors : undefined}>
                      {sidebarOn ? (
                        <ManagerSidebar
                          face={agent.face}
                          name={label}
                          sidebar={sidebar}
                          needsYou={inboxStanding.needsYou}
                          panelTab={sidePanel.tab}
                          actions={
                            sidebar.tab === MANAGER_SIDEBAR_TAB.AUTOMATIONS ? (
                              <NewManagerAutomation tasks={tasks} managerId={agent.id} />
                            ) : (
                              inboxViews
                            )
                          }
                          bodies={sidebarBodies}
                          onCloseThread={closeThread}
                          onClosePanelTab={closePanelTab}
                        />
                      ) : (
                        threadPane
                      )}
                    </ThreadDoorsProvider>
                  }
                  main={
                    <>
                      {split.crowded ? null : viewTabs}
                      {manager && view === MANAGER_VIEW.OVERVIEW ? (
                        <FindScope
                          {...viewFind(FIND_PAGE.MANAGER_OVERVIEW)}
                          id={viewTabbed ? panels(view).panel : undefined}
                          role={viewTabbed ? "tabpanel" : undefined}
                          aria-labelledby={viewTabbed ? panels(view).tab : undefined}
                        >
                          {overviewBody}
                        </FindScope>
                      ) : (
                        <Fill
                          id={viewTabbed ? panels(view).panel : undefined}
                          role={viewTabbed ? "tabpanel" : undefined}
                          aria-labelledby={viewTabbed ? panels(view).tab : undefined}
                        >
                          <ThreadDoorsProvider value={manager ? threadDoors : undefined}>
                            {manager && view === MANAGER_VIEW.CHAT_PINS ? (
                              pinsBody
                            ) : manager && view === MANAGER_VIEW.INBOX ? (
                              inboxBody
                            ) : (
                              <FindScope
                                className="desktop-task-column flex min-h-0 min-w-0 flex-1 flex-col"
                                active={tasks.shown && !sideFocused && !split.sideHeld}
                                subject={findSubject}
                              >
                                <ChatPlaceProvider value={manager ? held.chat : undefined}>
                                  <ManagerInstructionsProvider
                                    value={manager ? editInstructions : undefined}
                                  >
                                    <AgentPane
                                      label={label}
                                      tabbed={false}
                                      tab={agentTab(agent.id)}
                                      agents={agents}
                                      shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                                      views={views}
                                      onOpenDelegation={(_agent, callId, _task, status) =>
                                        views.onWorkerStatus(callId, status)
                                      }
                                      onOpenPullRequest={openPullRequest}
                                      onOpenTarget={openTarget}
                                      cards={cards}
                                      threads={tabbed ? undefined : threads}
                                      chat={chat}
                                      readOnly={manager && view === MANAGER_VIEW.TRANSCRIPT}
                                    />
                                  </ManagerInstructionsProvider>
                                </ChatPlaceProvider>
                              </FindScope>
                            )}
                          </ThreadDoorsProvider>
                        </Fill>
                      )}
                    </>
                  }
                />
              </Fill>
              {sidebarOn ? null : panelBody}
            </div>
          </AddressesOpenHere>
        </ManagerAsksProvider>
      </OpenSkillFileProvider>
    </OwnAgentPlaceProvider>
  );
}

export const AgentRoutePage = memo(function AgentRoutePage({
  agentId,
  tasks,
  held,
  away,
  staged = false,
}: {
  agentId: string;
  tasks: TasksControl;
  held: ManagerPagesHeld;
  away?: TaskHeadBack | undefined;
  staged?: boolean | undefined;
}): React.JSX.Element {
  const found = useAgentFound(tasks, agentId);
  const taskId = "taskId" in found ? found.taskId : undefined;
  const { onShowAgent } = tasks;
  const shown = useKeptShown();
  useEffect(
    () =>
      whileKeptShown(shown, () => {
        if (taskId !== undefined) onShowAgent(taskId, agentId);

        return undefined;
      }),
    [onShowAgent, taskId, agentId, shown],
  );
  const back = away === undefined ? undefined : <PhoneBack back={away} />;
  useShellMark("missing" in found || "agent" in found ? undefined : SHELL_MARK.TASK_PAGE);

  if ("missing" in found) {
    return (
      <NotFound
        thing={NOT_FOUND_THING.AGENT}
        bar={back === undefined ? {} : phoneBar({ place: PHONE_PLACE, start: back, end: null })}
      />
    );
  }

  if ("agent" in found)
    return (
      <OwnAgentPage
        key={agentId}
        tasks={tasks}
        agent={found.agent}
        away={away}
        staged={staged}
        held={held.of(agentId)}
      />
    );

  if (!("failed" in found)) return <AgentPageLoading away={away} />;

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill as={FILL_ELEMENT.SECTION} className="agent-page" aria-label="Agent">
        {back === undefined ? (
          <Toolbar />
        ) : (
          <PhoneHead place={PHONE_PLACE} start={back} title={null} end={null} />
        )}
        <ErrorState
          failure={readFailedShown(FAILURE_SURFACE.AGENTS_READ, found.beneath)}
          onRetry={found.onRetry}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {NOT_READ}
        </ErrorState>
      </Fill>
    </div>
  );
});

interface ManagerDetailsDoors {
  readonly needsYou: number;
  readonly onOpen: (view: ManagerView) => void;
}

function ManagerDetails({
  managerId,
  needsYou,
  shown,
  chatActs,
  onOpen,
}: ManagerDetailsDoors & {
  managerId: string;
  shown: boolean;
  chatActs: () => readonly MenuEntry[];
}): React.JSX.Element {
  const menu = useMenu(shown);
  const pinned = usePinnedThreads(managerId).threads?.length ?? 0;

  const views: MenuEntry[] = [
    {
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.OVERVIEW],
      icon: <GLYPH.STATUS />,
      onSelect: () => onOpen(MANAGER_VIEW.OVERVIEW),
    },
    inboxEntry(needsYou, () => onOpen(MANAGER_VIEW.INBOX)),
    ...(pinned === 0
      ? []
      : [
          {
            label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
            icon: <GLYPH.PIN />,
            detail: String(pinned),
            onSelect: () => onOpen(MANAGER_VIEW.CHAT_PINS),
          },
        ]),
  ];

  return (
    <>
      <IconButton icon={<GLYPH.DETAILS />} label={DETAILS} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={DETAILS}
          menu={menu.drawn}
          groups={[views, chatActs()].filter((group) => group.length > 0)}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function ManagerViewBar({
  tasks,
  managerId,
  needsYou,
  inbox,
  waiting,
  developer,
  view,
  panels,
  onChange,
}: {
  tasks: TasksControl;
  managerId: string;
  needsYou: number;
  inbox: boolean;
  waiting: number;
  developer: boolean;
  view: ManagerView;
  panels: (value: ManagerView) => { tab: string; panel: string };
  onChange: (next: ManagerView) => void;
}): React.JSX.Element {
  const pinned = usePinnedThreads(managerId).threads?.length ?? 0;
  const overview = useManagerOverviewHolds(tasks, managerId, waiting);

  const shown = managerViewsShown({
    view,
    inbox,
    pinned: pinned > 0,
    overview,
    developer,
  });

  return (
    <ChoiceBar
      label={MANAGER_VIEWS_LABEL}
      items={managerViews({ open: needsYou, pinned }, shown)}
      value={view}
      look={CHOICE_BAR_LOOK.UNDERLINE}
      panels={panels}
      onChange={onChange}
    />
  );
}
