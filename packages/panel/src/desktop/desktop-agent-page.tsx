import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  type ListedAgent,
  listedAgentOfPage,
} from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { agentHolder, type InboxHolderAgent } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { NumberedAddress } from "@repo/features/link-grammar";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { chatAsksByMessage, managerAskMessage } from "@repo/features/manager-chat-ask";
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
} from "@repo/features/manager-overview-model";
import type { PagePlace } from "@repo/features/page-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { TRANSCRIPT_COPY } from "@repo/features/transcript-copy";
import { readingWords } from "@repo/features/words";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  BUTTON_SIZE,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  type ChoiceItem,
  type CountPart,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  IconButton,
  type InlineEditHandle,
  MoreButton,
  moreLabel,
  NO_BACK_KEY,
  NOT_FOUND_THING,
  NotFound,
  PANE_BAR_SIZE,
  PaneBar,
  PlaceholderScope,
  SideSplit,
  SKELETON_KIND,
  Skeleton,
  TOOLBAR_CORNERS,
  Toolbar,
  type ToolbarTitleEdit,
  Tooltip,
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
  type StripTab,
  TAB_WORDS,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { Predicate } from "effect";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { readFailedShown } from "../failure-report.js";
import { FIND_PAGE, FindScope } from "../find-in-tab.js";
import { focusSeek } from "../focus-seek.js";
import { HERE } from "../places/pressed-address.js";
import { useInboxDoor } from "../places/routed-doors.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { useSteadyDoor } from "../steady-door.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { agentName } from "../tasks/agent-model.js";
import { agentPageFailure, agentPageQueryOptions } from "../tasks/agent-reads.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { useChiefAsks } from "../tasks/chief-composer.js";
import { isOwnChiefOfStaff } from "../tasks/chief-setup.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import { useInboxResolver } from "../tasks/inbox-close.js";
import { ManagerInboxFeed, ThreadStanding } from "../tasks/inbox-feed.js";
import { type ManagerAsks, ManagerAsksProvider } from "../tasks/manager-chat-ask.js";
import { ManagerChatPinsTab } from "../tasks/manager-chat-pins-tab.js";
import { ManagerThreadTab } from "../tasks/manager-chat-tab.js";
import {
  ChatPlaceProvider,
  type OpenedThread,
  ThreadDoorsProvider,
  ThreadSlackMark,
} from "../tasks/manager-chat-threads.js";
import { useManagerNeedsYouCount } from "../tasks/manager-inbox-count.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { useMessageAsked } from "../tasks/message-links.js";
import { ManagerGlyph } from "../tasks/tab-look.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { PULL_REQUEST_VIEW, SIDE_PANEL_WIDTH } from "../tasks/task-tab-model.js";
import type { AgentThreads } from "../tasks/threads-dock.js";
import { useListedPullRequest } from "../tasks/use-agent-pull-request.js";
import { type AgentsControl, placeAgents } from "../tasks/use-agents.js";
import { OpenAddressesHere, openPullRequestsHere } from "../tasks/use-open-link.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { type TaskInboxControl, useTaskInbox } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { selectManagerChatAsks, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu } from "./action-menu.js";
import { agentMenuGroups, FACE_IN, useAgentActions } from "./agent-actions.js";
import { AgentPane } from "./main-tabs.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { ManagerOverview } from "./manager-overview.js";
import {
  type ManagerPageHeld,
  type ManagerPagesHeld,
  showsThreadBeside,
} from "./manager-page-held.js";
import { type OwnAgentPlace, OwnAgentPlaceProvider, useOwnAgentPlace } from "./own-agent-place.js";
import type { TaskHeadBack } from "./phone-head.js";
import { PhoneBack, PhoneHead, PlaceMore, phoneBar, phoneFindGroups } from "./phone-head.js";
import { SHELL_MARK, useShellMark } from "./shell-marks.js";
import {
  SIDE_PANEL_HOLDER,
  SidePanel,
  showPullRequest,
  taskCards,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";

const AGENT_ROUTE_SURFACES = [
  SURFACE_KIND.CHAT,
  SURFACE_KIND.TRANSCRIPT,
  SURFACE_KIND.TASK,
] as const;

const NOT_READ = "This agent could not be read.";

const PHONE_PLACE = "agent";

const OWN_AGENT_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
  APP_COMMAND.DELETE,
];

const NO_UNREAD: readonly StripTab[] = [];

const NO_OPEN_AGENTS: readonly string[] = [];

const AGENT_THING = "Agent";

function managerViews(open: number): readonly ChoiceItem<ManagerView>[] {
  const count: readonly CountPart[] | undefined = open === 0 ? undefined : [{ text: String(open) }];

  return [
    {
      value: MANAGER_VIEW.MESSAGES,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.MESSAGES],
      icon: <GLYPH.COMMENT />,
    },
    {
      value: MANAGER_VIEW.INBOX,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX],
      count,
      icon: <GLYPH.INBOX />,
    },
    {
      value: MANAGER_VIEW.CHAT_PINS,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS],
      icon: <GLYPH.PIN />,
    },
    {
      value: MANAGER_VIEW.OVERVIEW,
      label: MANAGER_VIEW_WORDS[MANAGER_VIEW.OVERVIEW],
      icon: <GLYPH.STATUS />,
    },
  ];
}

const THREAD_PANE_CHAT_MIN = 400;

const THREAD_PANE_WORDS = {
  RESIZE: "Resize thread",
  CLOSE: "Close thread",
  BACK: "Messages",
  BACK_PLACE: "messages",
} as const;

const MANAGER_VIEWS_LABEL = MANAGER_VIEW_WORDS.LABEL;

const SETTINGS = "Settings";

const MANAGER_SKELETON = {
  FACE: "var(--spacing-manager-face-row)",
  NAME: "144px",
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

function useAgentFound(tasks: TasksControl, agentId: string): AgentFound {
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
  tasks: TasksControl,
  agent: ListedAgent,
  place: OwnAgentPlace,
): AgentsControl {
  const control = tasks.agents;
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

function asksOverDocument(
  document: ReadonlyMap<string, InboxItem> | undefined,
  held: ReadonlyMap<string, InboxItem>,
): ReadonlyMap<string, InboxItem> {
  const asks = new Map(document);

  for (const [messageId, item] of held) {
    const drawn = asks.get(messageId);

    if (drawn === undefined || item.revision >= drawn.revision) asks.set(messageId, item);
  }

  return asks;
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

function OwnAgentHead({
  tasks,
  agents,
  agent,
  label,
  away,
  phoneStart,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  agent: ListedAgent;
  label: string;
  away: TaskHeadBack | undefined;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const { shown } = tasks;
  const titleMenu = useMenu(shown);
  const ownChief = isOwnChiefOfStaff(agent, tasks.me);

  const actions = useAgentActions(agent, agents, {
    label,
    shown,
    terminals: { onOpenTerminal: undefined },
    onDeleted: away?.onPress,
    faceIn: away === undefined ? FACE_IN.EDITOR : FACE_IN.PANEL,
  });

  const editor = useRef<InlineEditHandle | null>(null);

  const { onCopy, deletion } = actions.doors;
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
  const groups = agentMenuGroups({ ...actions.doors, subject: actions.subject });

  const barGroups = agentMenuGroups({
    ...actions.doors,
    onSettings: undefined,
    subject: actions.subject,
  });

  const { rename, face } = actions;
  const editing = rename?.editing === true;

  const titleEdit: ToolbarTitleEdit | undefined = editing
    ? {
        label: "Agent name",
        maxLength: AGENT_BOUNDS.MAX_TITLE_CHARS,
        holding: face?.picking,
        ref: editor,
        onEnd: (end) => rename.end(end.value),
      }
    : undefined;

  const lead =
    editing && face !== undefined ? (
      <RecentManagerFaceWell
        face={agent.face}
        open={face.picking}
        onOpenChange={(open, pressedAway) => {
          face.onPicking(open);

          if (pressedAway) editor.current?.leave();
        }}
        onChange={face.onPick}
        finalFocus={() => editor.current?.field()}
        size={BUTTON_SIZE.COMPACT}
      />
    ) : agent.face === undefined ? undefined : (
      <ManagerGlyph face={agent.face} status={agent.status} />
    );

  const more = (
    <PlaceMore
      thing={AGENT_THING}
      shown={shown}
      groups={() => (away === undefined ? barGroups : [...phoneFindGroups(), ...groups])}
    />
  );

  const settings =
    onSettings === undefined ? null : (
      <Tooltip label={SETTINGS}>
        <IconButton icon={<GLYPH.SETTINGS />} label={SETTINGS} onClick={onSettings} />
      </Tooltip>
    );

  return (
    <>
      {away === undefined ? (
        <Toolbar
          lead={lead}
          title={editing ? (rename.asked ?? label) : label}
          titleMenu={{ contextMenu: titleMenu.contextMenu(), keyMenu: titleMenu.keyMenu }}
          titleEdit={titleEdit}
          actions={
            <>
              {settings}
              {more}
            </>
          }
        />
      ) : (
        <PhoneHead
          place={PHONE_PLACE}
          start={ownChief ? phoneStart : <PhoneBack back={away} />}
          title={editing ? (rename.asked ?? label) : label}
          titleEdit={titleEdit}
          end={more}
          corners={ownChief ? TOOLBAR_CORNERS.FIT : undefined}
        />
      )}
      {titleMenu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(AGENT_THING)}
          menu={titleMenu.drawn}
          groups={barGroups}
          onClose={titleMenu.close}
        />
      )}
      {actions.dialog}
    </>
  );
}

function useOwnAgentHolder(agent: ListedAgent, agents: AgentsControl) {
  const name = agentName(agent, agents.models);
  const { id, model, workspaceId, repository, face } = agent;

  return useMemo(() => {
    const named: InboxHolderAgent = {
      id,
      name,
      model,
      workspaceId,
      repository,
      ...(face === undefined ? undefined : { face }),
    };

    return agentHolder(named);
  }, [id, name, model, workspaceId, repository, face]);
}

function OwnAgentPage({
  tasks,
  agent,
  away,
  staged,
  held,
  phoneStart,
}: {
  tasks: TasksControl;
  agent: ListedAgent;
  away: TaskHeadBack | undefined;
  staged: boolean;
  held: ManagerPageHeld;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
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

  const agents = useOwnAgents(tasks, agent, place);

  const manager = agent.kind === AGENT_KIND.MANAGER;

  const tabbed = manager && away === undefined;
  const chosenView = useSelector(held.view);
  const setView = (next: ManagerView) => held.view.setState(() => next);
  const view = tabbed ? chosenView : MANAGER_VIEW.MESSAGES;
  useChiefAsks(() => setView(MANAGER_VIEW.MESSAGES), manager && isOwnChiefOfStaff(agent, tasks.me));
  const messageAsked = useMessageAsked(agent.id);

  const chosenThread = useSelector(held.inboxThread);
  const setChosenThread = (next: string | undefined) => held.inboxThread.setState(() => next);

  const landInChatThread = (item: Pick<InboxItem, "key">): boolean => {
    const message = managerAskMessage(item, agent.kind);

    if (message !== undefined) {
      tasks.onRevealMessage(
        { kind: LINK_DESTINATION.MESSAGE, agentId: agent.id, messageId: message },
        true,
      );
    }

    return message !== undefined;
  };

  const openThreadHere = (item: InboxItem): boolean => {
    if (landInChatThread(item)) return true;

    if (!tabbed) return false;
    setChosenThread(item.id);
    setView(MANAGER_VIEW.INBOX);

    return true;
  };

  const { inbox, threads } = useOwnAgentThreads(tasks, agents, agent.id, openThreadHere);

  const holder = useOwnAgentHolder(agent, agents);
  const { open: openItems, settled: settledItems } = inbox.board;

  const resolveAsk = useInboxResolver();

  const selectAsks = useMemo(() => selectManagerChatAsks(agent.id), [agent.id]);
  const documentAsks = useAppStateSlice(selectAsks);

  const asks: ManagerAsks = useMemo(
    () => ({
      byMessage: asksOverDocument(
        documentAsks,
        chatAsksByMessage([...openItems, ...settledItems], agent.id),
      ),
      inbox,
      agents,
      readerId: tasks.me,
      workspaceId: agent.workspaceId,
      onResolve: resolveAsk,
    }),
    [
      documentAsks,
      openItems,
      settledItems,
      agent.id,
      inbox,
      agents,
      tasks.me,
      agent.workspaceId,
      resolveAsk,
    ],
  );

  const views = useTabViews();
  const label = agentName(agent, agents.models);
  const pagePlace = useMemo(() => ({ agentId: agent.id }), [agent.id]);
  const cards = taskCards({ agents, held: views.held, chosen: () => false, pages: pagePlace });
  const findSubject = useMemo(() => ({ agent: agent.id }), [agent.id]);
  const drawing = useSidePanelDrawing(sidePanel);
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);

  const optionKeys = useOptionKeysIn(area);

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

  const needsYou = useManagerNeedsYouCount({
    on: manager,
    readerId: tasks.me,
    inbox,
    holder,
    managerId: agent.id,
  });

  const panels = (value: ManagerView) => ({ tab: `${ids}tab-${value}`, panel: `${ids}panel` });
  const chat = manager && view === MANAGER_VIEW.MESSAGES;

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

  const besideThread = useSelector(held.besideThread);
  const reopened = useRef(held.besideThread.state);

  const setBesideThread = useCallback(
    (root: string | undefined) => {
      reopened.current = undefined;
      held.besideThread.setState(() => root);
    },
    [held],
  );

  const threadWidth = useSelector(held.threadWidth);
  const setThreadWidth = (width: number) => held.threadWidth.setState(() => width);

  const threadDoors = useMemo(
    () =>
      tabbed
        ? { open: besideThread, onOpen: ({ root }: OpenedThread) => setBesideThread(root) }
        : { open: shownThread, onOpen: openThread },
    [tabbed, besideThread, setBesideThread, shownThread, openThread],
  );

  const summary =
    agents.agents?.find((each) => each.id === agent.id) ??
    agents.archived?.find((each) => each.id === agent.id);

  const split = useSideSplit({
    open: tabbed && showsThreadBeside(view) && summary !== undefined && besideThread !== undefined,
    width: threadWidth,
    bounds: SIDE_PANEL_WIDTH,
    mainMin: THREAD_PANE_CHAT_MIN,
    label: THREAD_PANE_WORDS.RESIZE,
    onResize: setThreadWidth,
  });

  const viewFind = (page: typeof FIND_PAGE.MANAGER_INBOX | typeof FIND_PAGE.MANAGER_OVERVIEW) => ({
    active: tasks.shown && !sideFocused && !split.sideHeld,
    subject: { page, at: agent.id },
  });

  const closeThread = () => setBesideThread(undefined);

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
    setView(MANAGER_VIEW.MESSAGES);

    if (!asksThread && threadAlone.current) setBesideThread(undefined);
  }, [askedAt]);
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
  useEffect(() => {
    const root = area.current;

    const lost = () => {
      const active = document.activeElement;
      const column = root?.querySelector(".desktop-task-column");

      return active === null || active === document.body || column?.contains(active) === true;
    };

    const pane = root?.querySelector(".manager-thread-pane");

    if (!alone || !tasks.shown || pane === null || pane === undefined || !lost()) return undefined;

    return focusSeek({
      find: () => pane.querySelector<HTMLElement>(".composer-editor"),
      act: (editor) => {
        if (lost()) editor.focus();
      },
    });
  }, [alone, besideThread, tasks.shown]);
  useAppCommand(
    APP_COMMAND.CLOSE_THREAD,
    split.open && tasks.shown && !sideFocused ? closeThread : undefined,
  );

  const threadPane =
    summary === undefined || besideThread === undefined ? null : (
      <FindScope
        className="manager-thread-pane flex min-h-0 min-w-0 flex-1 flex-col"
        data-thread-pane=""
        active={tasks.shown && !sideFocused && split.sideHeld}
        subject={{ task: "", tab: threadTab(besideThread, agent.id) }}
      >
        <PaneBar
          size={PANE_BAR_SIZE.HEAD}
          start={
            <>
              {split.alone ? (
                <BackButton
                  look={BACK_BUTTON_LOOK.GLYPH}
                  label={THREAD_PANE_WORDS.BACK}
                  place={THREAD_PANE_WORDS.BACK_PLACE}
                  command={NO_BACK_KEY}
                  onBack={closeThread}
                />
              ) : undefined}
              <ThreadStanding
                tasks={tasks}
                agents={agents}
                inbox={inbox}
                holder={holder}
                managerId={agent.id}
                workspaceId={agent.workspaceId}
                root={besideThread}
                keys={tasks.shown && !sideFocused && split.sideHeld}
              />
            </>
          }
          title={TAB_WORDS.THREAD}
          titleReplayUnmasked
          detail={<ThreadSlackMark agentId={agent.id} root={besideThread} />}
          end={
            <Tooltip label={THREAD_PANE_WORDS.CLOSE} command={APP_COMMAND.CLOSE_THREAD}>
              <IconButton
                icon={<GLYPH.CLOSE />}
                label={THREAD_PANE_WORDS.CLOSE}
                onClick={closeThread}
              />
            </Tooltip>
          }
        />
        <OptionKeysContext.Provider
          value={tasks.shown && !sideFocused && split.sideHeld ? optionKeys : undefined}
        >
          <ManagerThreadTab
            key={besideThread}
            agent={summary}
            control={agents}
            shown={tasks.shown && !sidePanel.fullScreen}
            root={besideThread}
            onOpenTarget={openTarget}
            cards={cards.agent(agent.id)}
            onGone={() => closeGone(besideThread)}
            place={held.threadPlace(besideThread)}
            takesFocus={besideThread !== reopened.current || split.alone}
          />
        </OptionKeysContext.Provider>
      </FindScope>
    );

  const thread =
    summary === undefined || !manager
      ? undefined
      : (tab: ThreadStripTab) => (
          <OptionKeysContext.Provider value={sideFocused ? optionKeys : undefined}>
            <ManagerThreadTab
              key={tab.thread}
              agent={summary}
              control={agents}
              shown={tasks.shown}
              root={tab.thread}
              onOpenTarget={openTarget}
              cards={cards.agent(agent.id)}
            />
          </OptionKeysContext.Provider>
        );

  return (
    <OwnAgentPlaceProvider place={place} readerId={tasks.me}>
      <ManagerAsksProvider value={manager ? asks : undefined}>
        <OpenAddressesHere value={openHere}>
          <div
            ref={holdArea}
            className="desktop-task relative flex min-h-0 flex-1"
            data-panel-open={String(sidePanel.open)}
          >
            <Fill
              as={FILL_ELEMENT.SECTION}
              className="agent-page"
              aria-label={label}
              data-chat={chat ? "" : undefined}
              hidden={sidePanel.fullScreen}
            >
              <OwnAgentHead
                tasks={tasks}
                agents={agents}
                agent={agent}
                label={label}
                away={away}
                phoneStart={phoneStart}
              />
              {tabbed ? (
                <PaneBar
                  middle={
                    <ChoiceBar
                      label={MANAGER_VIEWS_LABEL}
                      items={managerViews(needsYou)}
                      value={view}
                      look={CHOICE_BAR_LOOK.UNDERLINE}
                      panels={panels}
                      onChange={setView}
                    />
                  }
                />
              ) : null}
              {manager && view === MANAGER_VIEW.OVERVIEW ? (
                <FindScope
                  {...viewFind(FIND_PAGE.MANAGER_OVERVIEW)}
                  id={panels(view).panel}
                  role="tabpanel"
                  aria-labelledby={panels(view).tab}
                >
                  <ManagerOverview
                    tasks={tasks}
                    manager={agent}
                    threads={threads}
                    staged={staged}
                  />
                </FindScope>
              ) : (
                <Fill
                  id={tabbed ? panels(view).panel : undefined}
                  role={tabbed ? "tabpanel" : undefined}
                  aria-labelledby={tabbed ? panels(view).tab : undefined}
                >
                  <ThreadDoorsProvider value={manager ? threadDoors : undefined}>
                    <SideSplit
                      split={split}
                      side={threadPane}
                      main={
                        manager && view === MANAGER_VIEW.CHAT_PINS ? (
                          <ManagerChatPinsTab
                            tasks={tasks}
                            agents={agents}
                            inbox={inbox}
                            holder={holder}
                            managerId={agent.id}
                            workspaceId={agent.workspaceId}
                            shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                          />
                        ) : manager && view === MANAGER_VIEW.INBOX ? (
                          <FindScope {...viewFind(FIND_PAGE.MANAGER_INBOX)}>
                            <ManagerInboxFeed
                              tasks={tasks}
                              agents={agents}
                              inbox={inbox}
                              holder={holder}
                              managerId={agent.id}
                              workspaceId={agent.workspaceId}
                              shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                              focus={chosenThread}
                              keysAside={sideFocused || split.sideHeld}
                              onFeedKeys={() => setFocus(COLUMN.MAIN)}
                            />
                          </FindScope>
                        ) : (
                          <FindScope
                            className="desktop-task-column flex min-h-0 min-w-0 flex-1 flex-col"
                            active={tasks.shown && !sideFocused && !split.sideHeld}
                            subject={findSubject}
                          >
                            <ChatPlaceProvider value={manager ? held.chat : undefined}>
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
                              />
                            </ChatPlaceProvider>
                          </FindScope>
                        )
                      }
                    />
                  </ThreadDoorsProvider>
                </Fill>
              )}
            </Fill>
            {drawing.panel !== undefined || sidePanel.toggleAsked ? (
              <SidePanel
                {...drawing}
                panel={drawing.panel ?? sidePanel}
                unread={NO_UNREAD}
                holder={SIDE_PANEL_HOLDER.INBOX}
                taskId=""
                workspaceId={workspaceId}
                repository={repository}
                pages={pagePlace}
                agents={agents}
                openAgents={NO_OPEN_AGENTS}
                shownAgent={undefined}
                views={views}
                shown={tasks.shown}
                focused={sideFocused}
                onOpenTarget={openTarget}
                phone={away === undefined ? undefined : { back: label, onBack: sidePanel.onToggle }}
                taskOfTab={tasks}
                thread={thread}
              />
            ) : null}
          </div>
        </OpenAddressesHere>
      </ManagerAsksProvider>
    </OwnAgentPlaceProvider>
  );
}

function holdView(): void {}

function ManagerPageSkeleton({ back }: { back: React.ReactNode | undefined }): React.JSX.Element {
  const name = <Skeleton width={MANAGER_SKELETON.NAME} />;
  const more = <MoreButton thing={AGENT_THING} disabled />;

  return (
    <PlaceholderScope surfaces={AGENT_ROUTE_SURFACES}>
      {back === undefined ? (
        <>
          <Toolbar
            lead={<Skeleton kind={SKELETON_KIND.CIRCLE} width={MANAGER_SKELETON.FACE} />}
            title={name}
            actions={
              <>
                <IconButton icon={<GLYPH.SETTINGS />} label={SETTINGS} disabled />
                {more}
              </>
            }
          />
          <PaneBar
            middle={
              <ChoiceBar
                label={MANAGER_VIEWS_LABEL}
                items={managerViews(0)}
                value={MANAGER_VIEW.MESSAGES}
                look={CHOICE_BAR_LOOK.UNDERLINE}
                disabled
                onChange={holdView}
              />
            }
          />
        </>
      ) : (
        <PhoneHead place={PHONE_PLACE} start={back} title={name} end={more} />
      )}
      <Fill className="desktop-task-column">
        <Fill as={FILL_ELEMENT.SECTION} className="desktop-agent">
          <AgentTabSkeleton label={readingWords("the agent")} chat />
        </Fill>
      </Fill>
    </PlaceholderScope>
  );
}

export function ChiefOfStaffHome({
  tasks,
  away,
}: {
  tasks: TasksControl;
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  const { workspace } = tasks;
  const chief = useChiefOfStaff(workspace?.id, tasks.me, tasks.signedIn, tasks.agentsCarried);
  const navigate = useNavigate();
  const step = workspace?.slug ?? workspace?.id;
  const chiefId = chief.agent?.id;

  useEffect(() => {
    if (chiefId === undefined || step === undefined) return;
    void navigate({
      to: "/$workspace/agent/$agentId",
      params: { workspace: step, agentId: chiefId },
      replace: true,
    });
  }, [navigate, chiefId, step]);

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill as={FILL_ELEMENT.SECTION} className="agent-page" aria-label="Agent" data-chat="">
        <ManagerPageSkeleton back={away === undefined ? undefined : null} />
      </Fill>
    </div>
  );
}

export const AgentRoutePage = memo(function AgentRoutePage({
  agentId,
  tasks,
  held,
  away,
  staged = false,
  phoneStart = null,
}: {
  agentId: string;
  tasks: TasksControl;
  held: ManagerPagesHeld;
  away?: TaskHeadBack | undefined;
  staged?: boolean | undefined;
  phoneStart?: React.ReactNode;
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
        phoneStart={phoneStart}
      />
    );

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill
        as={FILL_ELEMENT.SECTION}
        className="agent-page"
        aria-label="Agent"
        data-chat={"failed" in found ? undefined : ""}
      >
        {"failed" in found ? (
          <>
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
          </>
        ) : (
          <ManagerPageSkeleton back={back} />
        )}
      </Fill>
    </div>
  );
});
