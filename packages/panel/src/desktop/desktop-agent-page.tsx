/**
 * desktop-agent-page.tsx -- an agent's own address, which opens an agent on a task on its task, draws an agent on no task as its own page, or says it is not found where it cannot be read.
 *
 * An agent on a task is drawn there, so its page draws nothing of it: its
 * address, `/<workspace>/agent/<agentId>`, which an older link, a step of
 * the window's history, a reload, or a door naming an agent the task list
 * does not carry still lands on, opens the agent on its task, as any door
 * naming an agent does (`TasksControl.onShowAgent`). An agent on no task,
 * as a Manager is, has no other place, so its page is its own: a head
 * naming it with its one menu (`agentMenuGroups`), and its conversation
 * with its box, the pane its tab on a task draws (`AgentPane`), no tabs
 * beside it. Over its box stands the line of the threads it posted, as a
 * task's agent's does (`threads-dock.tsx`), read from the account's feed,
 * which alone holds a thread on no task, each opening in the window's
 * Inbox, beside its list. What a task's page reads through the task, its
 * box's skills and mentions, its members, and its links' workspace, the
 * page reads through the agent's own workspace and repository
 * (`own-agent-place.tsx`), and its copy and delete keys act on the agent,
 * as a task's column's do on its chosen tab. ⌘F finds in its conversation,
 * as in a task's column, and a phone's ⋯ offers Find in its place. A
 * Manager's page stands a row of tabs under its head, as a Slack channel's
 * does: Overview, what the Manager is doing (`manager-overview.tsx`);
 * Messages, its chat; and Inbox, the threads it posted as a task's agent's
 * card shows its own (`agent-threads.tsx`), named with how many stand open.
 * There the line over its box, and Overview's rows, open a thread in the
 * Inbox tab rather than in the window's Inbox. A phone's head has no row
 * for views, so a phone's Manager stands on its chat alone, each thread
 * pushed over it as the panel's Thread tab, whose Back returns to the chat.
 * A wider page opens a thread inside Messages instead, in a pane beside
 * the chat parted by an edge it is dragged by, as Slack opens one beside
 * its channel (`SideSplit`), headed by its own bar with its close; where
 * Messages is too narrow for both, the chat hides and the thread fills it
 * under ‹ Messages, which closes it, as its × and Escape do. The page
 * is its route's, so leaving it lets it go; the tab it showed, the thread
 * its Inbox tab showed, and the thread beside its chat with that pane's
 * width are kept by the window instead, per Manager (`manager-page-held.ts`),
 * so the page come back to by any door, Back among them, stands as it was
 * left, a thread since gone shut quietly. While Messages shows, the page marks itself a chat (`data-chat`), so
 * both sides' bubbles stand at one width, and take the column in a phone's
 * room, as desktop.css says. The agent is drawn from the task list's row
 * where it holds one, kept or live, and else read once by its id, once the
 * list is drawn without it.
 * Until then the page stands in a Manager's own shape saying Reading, its
 * head, its views' row, and its chat's last messages over its box, since a
 * Manager is the agent on no task the window opens; an
 * agent the service does not hold for the reader, deleted or of a workspace
 * they are not in, is not found; and a read that did not land says so with
 * Retry. Its step is never one Back or Forward goes to
 * (`places/routed-places.ts`'s `AGENT`), so Back from the task it opened on
 * passes over it.
 */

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
import type { PagePlace } from "@repo/features/page-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { TRANSCRIPT_COPY } from "@repo/features/transcript-copy";
import { readingWords } from "@repo/features/words";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  BUTTON_SIZE,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  type ChoiceItem,
  type CountPart,
  EmptyState,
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
  SideSplit,
  SKELETON_KIND,
  Skeleton,
  Toolbar,
  type ToolbarTitleEdit,
  Tooltip,
  useMenu,
  useSideSplit,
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
import { useNavigate, useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { Predicate } from "effect";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { readFailedShown } from "../failure-report.js";
import { FindScope } from "../find-in-tab.js";
import { focusSeek } from "../focus-seek.js";
import { HERE } from "../places/pressed-address.js";
import { useInboxDoor } from "../places/routed-doors.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentName } from "../tasks/agent-model.js";
import { agentPageFailure, agentPageQueryOptions } from "../tasks/agent-reads.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { useChiefAsks } from "../tasks/chief-composer.js";
import { isOwnChiefOfStaff } from "../tasks/chief-setup.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import { useInboxResolver } from "../tasks/inbox-close.js";
import { ManagerInboxFeed } from "../tasks/inbox-feed.js";
import { type ManagerAsks, ManagerAsksProvider } from "../tasks/manager-chat-ask.js";
import { ManagerThreadTab } from "../tasks/manager-chat-tab.js";
import { ChatPlaceProvider, ThreadDoorsProvider } from "../tasks/manager-chat-threads.js";
import { useManagerNeedsYouCount } from "../tasks/manager-inbox-count.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { useMessageAsked } from "../tasks/message-links.js";
import { ManagerGlyph } from "../tasks/tab-look.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import type { AgentThreads } from "../tasks/threads-dock.js";
import { useListedPullRequest } from "../tasks/use-agent-pull-request.js";
import { type AgentsControl, placeAgents } from "../tasks/use-agents.js";
import { OpenAddressesHere, openPullRequestsHere } from "../tasks/use-open-link.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { type TaskInboxControl, useTaskInbox } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { appStateQuery, selectExperiment } from "../use-app-state.js";
import { ActionMenu } from "./action-menu.js";
import { agentMenuGroups, FACE_IN, useAgentActions } from "./agent-actions.js";
import { AgentThreads as AgentThreadsView } from "./agent-threads.js";
import { AgentPane } from "./main-tabs.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { ManagerOverview } from "./manager-overview.js";
import {
  MANAGER_VIEW,
  type ManagerPageHeld,
  type ManagerPagesHeld,
  type ManagerView,
  THREAD_PANE_OPENS_AT,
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

/** What the page says where the agent could not be read. */
const NOT_READ = "This agent could not be read.";

/** What a phone's bar names the page by. */
const PHONE_PLACE = "agent";

/** The window's keys the page hands its agent, as a task's column hands its chosen agent's tab. */
const OWN_AGENT_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
  APP_COMMAND.DELETE,
];

/** No tab of the panel beside the page holds anything unseen, since only its words open them. */
const NO_UNREAD: readonly StripTab[] = [];

/** No agent's tab stands open beside the page, whose one agent is drawn in its column. */
const NO_OPEN_AGENTS: readonly string[] = [];

/** What the agent's menu is named, as its head's ⋯ names it. */
const AGENT_THING = "Agent";

/** A Manager's page's tabs, in their row's order, each its glyph before its name, its Inbox counting `open` (the cards that need the reader where the feed draws it, else the threads that stand open), none at nothing, as the sidebar's counts leave theirs out. */
function managerViews(open: number): readonly ChoiceItem<ManagerView>[] {
  const count: readonly CountPart[] | undefined = open === 0 ? undefined : [{ text: String(open) }];

  return [
    { value: MANAGER_VIEW.MESSAGES, label: "Messages", icon: <GLYPH.COMMENT /> },
    { value: MANAGER_VIEW.INBOX, label: TAB_WORDS.INBOX, count, icon: <GLYPH.INBOX /> },
    { value: MANAGER_VIEW.OVERVIEW, label: "Overview", icon: <GLYPH.STATUS /> },
  ];
}

/**
 * A thread's pane beside a Manager's chat, in CSS pixels, as Slack's
 * thread pane stands beside a channel: opened at `DEFAULT`, dragged
 * between `MIN` and `MAX`, and never so wide the chat beside it drops under
 * `CHAT_MIN`. Narrower than `CHAT_MIN` and `MIN` together (720), the chat
 * hides and the thread fills the Messages tab under a way back.
 */
const THREAD_PANE = {
  MIN: 320,
  MAX: 720,
  DEFAULT: THREAD_PANE_OPENS_AT,
  CHAT_MIN: 400,
} as const;

/** What a thread's pane calls its edge and its presses, and the place its way back leads to. */
const THREAD_PANE_WORDS = {
  RESIZE: "Resize thread",
  CLOSE: "Close thread",
  BACK: "Messages",
  BACK_PLACE: "messages",
} as const;

/** What a Manager's page's tab row is called to a reader. */
const MANAGER_VIEWS_LABEL = "Manager views";

/** What a Manager's Settings button is named and hinted by. */
const SETTINGS = "Settings";

/** How a Manager's head stands while it is read: its face as wide as a row's face, as its head draws it (`ManagerGlyph`), and its name's block. */
const MANAGER_SKELETON = {
  FACE: "var(--spacing-manager-face-row)",
  NAME: "144px",
} as const;

/** Where the agent of the page's address stands: on a task, on none, nowhere the reader may open, not read yet, or not read at all. */
type AgentFound =
  | { readonly taskId: string }
  | { readonly agent: ListedAgent }
  | { readonly missing: true }
  | { readonly reading: true }
  | {
      readonly failed: true;
      /** What failed beneath the read, as the host named it, which its report carries. */
      readonly beneath: FailureFacts | undefined;
      readonly onRetry: () => void;
    };

/** The agent found on its task, or on none, where its page draws it. */
function placeFound(agent: ListedAgent): AgentFound {
  return agent.taskId === null ? { agent } : { taskId: agent.taskId };
}

/**
 * The agent of `agentId` as the task list holds it, kept from a launch
 * before or followed live, else as its one read by its id answered. Note
 * that the row draws the page whatever the list says of itself, so a
 * Manager the device kept draws in the page's first frame; and that the
 * agent's own read is asked only once the list is drawn without it, or its
 * read failed, so it never races the list's own rows landing.
 */
function useAgentFound(tasks: TasksControl, agentId: string): AgentFound {
  // Note that the agent is read by its id alone, so a step of any other agent's turn draws the page nothing.
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);
  const unlisted = listed === undefined && (tasks.agentsCarried || tasks.listFailed);
  const read = useQuery({ ...agentPageQueryOptions(agentId), enabled: unlisted });

  if (listed !== undefined) return placeFound(listed);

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

/**
 * The window's agents control with the page's agent its only one, among
 * the archived where it is archived, as a task's lists its own, so its
 * pane, its box, and its menu read and write it as its tab on a task does;
 * its skills and dictation words are its own place's (`own-agent-place.tsx`).
 */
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
      // Note that the window's control reads these through the open task, which is none of the agent's.
      readSkills: skills,
      keywords,
    };
  }, [control, agent, pullRequest, skills, keywords]);
}

/** The read an agent on no task's threads stand on, and those threads as the line over its box draws them; none while it posted none. */
interface OwnAgentThreads {
  readonly inbox: TaskInboxControl;
  readonly threads: AgentThreads | undefined;
}

/**
 * The threads an agent on no task posted, as the line over its box draws
 * them (`ThreadsDock`): read from the account's feed through the held read
 * an Inbox thread on no task answers on (`useHeldTaskInbox`'s `agentId`),
 * with its cards' drafts, each opening where `onOpen` takes it, else in
 * the window's Inbox.
 */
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

/**
 * The head of an agent on no task: a Manager's face leading it, as a
 * task's status leads a task's (`ManagerGlyph`), then its name, a right-click on which opens
 * its one menu and whose Rename turns it into the name's field, the face
 * before it then the well its face is picked in, which a Manager's Change
 * face opens with its picker standing (`FACE_IN.EDITOR`), a pick changing
 * the face at once and handing the focus back to the name, a Manager's
 * Settings as a button of its own, which opens its card, and ⋯ holding the
 * same menu, Settings left out of both menus there since its button stands
 * beside them; on a phone, its way back before them, Settings back in the
 * ⋯, since a phone's bar holds one control a corner, and Change face's
 * picker in the menu's panel, since no face stands beside its name.
 */
function OwnAgentHead({
  tasks,
  agents,
  agent,
  label,
  away,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  agent: ListedAgent;
  label: string;
  away: TaskHeadBack | undefined;
}): React.JSX.Element {
  const { shown } = tasks;
  const titleMenu = useMenu(shown);

  const actions = useAgentActions(agent, agents, {
    label,
    shown,
    // Note that no side panel stands beside the page, so it opens no terminal.
    terminals: { onOpenTerminal: undefined },
    onDeleted: away?.onPress,
    // Note that a phone's head draws no face beside the name, so its Change face picks one in the menu's panel.
    faceIn: away === undefined ? FACE_IN.EDITOR : FACE_IN.PANEL,
  });

  const editor = useRef<InlineEditHandle | null>(null);

  // The agent's ⌥⌘C, ⇧⌥⌘C, and ⌘⌫ while its page stands, as its tab's on a task, so its menu prints them.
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

  // Note that the window's bar stands Settings as a button beside the ⋯, so its menus there leave it out.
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

  // Note that while the name is edited, a Manager's face before it is the well its Change face picks it in, its picker open from the start there.
  const lead =
    editing && face !== undefined ? (
      <RecentManagerFaceWell
        face={agent.face}
        open={face.picking}
        onOpenChange={(open, pressedAway) => {
          face.onPicking(open);

          // Note that a press away from the picker took the focus before it put the picker away, so it ends the edit here.
          if (pressedAway) editor.current?.leave();
        }}
        onChange={face.onPick}
        finalFocus={() => editor.current?.field()}
        size={BUTTON_SIZE.COMPACT}
      />
    ) : agent.face === undefined ? undefined : (
      <ManagerGlyph face={agent.face} status={agent.status} />
    );

  // A phone's ⋯ also stands in for ⌘F, which it has no keyboard for.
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
          // Note that the reader's own Chief of Staff is a phone's first place, under its places bar (`mobile-bar.tsx`), so it has no way back.
          start={isOwnChiefOfStaff(agent, tasks.me) ? null : <PhoneBack back={away} />}
          title={editing ? (rename.asked ?? label) : label}
          titleEdit={titleEdit}
          end={more}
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

/** The agent as the holder of its threads, as the window's Inbox names an agent on no task (`use-taskless-inbox-groups.ts`). */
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

/**
 * An agent on no task as its own page draws it: its head, and under it its
 * conversation and box, the pane its tab on a task draws, a row naming a
 * task opening that task, and one naming anything else opening nothing. Beside them stands the window's side
 * panel, as beside a task's page (`use-tasks-tab.ts` holds it at the
 * agent's own stop, standing for no task): a link its words write opens
 * there as one on a task's page does (`openPullRequestsHere`), a page of
 * any task read on that task and a pull request read through the agent's
 * workspace, and a file its words name opens there read through the
 * agent's workspace and repository; anything else is the window's, a task
 * or an agent opening its task as from a task's page.
 */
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
  /** What the page holds across its visits (`manager-page-held.ts`). */
  held: ManagerPageHeld;
}): React.JSX.Element {
  useShellMark(SHELL_MARK.TASK_PAGE);
  const { sidePanel } = tasks;
  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.onTabKeysTaken);
  // The page's own box, which the thread beside its chat is found in.
  const area = useRef<HTMLDivElement | null>(null);

  const holdArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      onArea(element);
    },
    [onArea],
  );

  const { workspaceId, repository } = agent;

  // What the page's words name opens through the window's one door for a press, the panel taking the keys, so ⌘W closes the tab it opened (`tab-press.ts`).
  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus }, pressed);

  const openPanelTab = (tab: SidePanelTab, at?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab, place: at });

  // A file its words name is read through the agent's own workspace and repository, which a panel standing for no task names on each tab.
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

  // Note that the Inbox tab draws the Inbox feed narrowed to the Manager where the reader has it on.
  const feedOn =
    useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.INBOX_FEED) }).data === true;

  // Note that a phone's head has no row for views, so a phone's Manager stands on its chat alone, its threads pushed over it as the panel's Thread tab.
  const tabbed = manager && away === undefined;
  // Note that a Manager's page opens on its chat, what it is doing a tab away, and comes back to the tab it was left on.
  const chosenView = useSelector(held.view);
  const setView = (next: ManagerView) => held.view.setState(() => next);
  // Note that a page narrowed to a phone's room while another view stood goes back to the chat, which no row leads away from there.
  const view = tabbed ? chosenView : MANAGER_VIEW.MESSAGES;
  // Note that ⌘N on the reader's own Chief of Staff's page goes back to its chat, whose box it hands the caret (`chief-composer.ts`).
  useChiefAsks(() => setView(MANAGER_VIEW.MESSAGES), manager && isOwnChiefOfStaff(agent, tasks.me));
  // A link to one of the Manager's messages goes back to its chat, where the message is landed on.
  const messageAsked = useMessageAsked(agent.id);

  // The thread the Inbox tab shows beside its list; none while the list stands alone. An item since deleted is chosen in vain, its list standing alone.
  const chosenThread = useSelector(held.inboxThread);
  const setChosenThread = (next: string | undefined) => held.inboxThread.setState(() => next);

  // Note that a row of an ask standing on one of the chat's messages lands in that message's thread beside the chat, where the ask is answered, rather than in the Inbox tab.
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

  // A thread the dock opens: an ask in its chat's thread, else in the Inbox tab where the page has one, else in the window's Inbox.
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

  // The Manager's asks by the chat message each stands on, which its chat and threads draw, answer, and resolve.
  const asks: ManagerAsks = useMemo(
    () => ({
      byMessage: chatAsksByMessage([...openItems, ...settledItems], agent.id),
      inbox,
      agents,
      readerId: tasks.me,
      workspaceId: agent.workspaceId,
      onResolve: resolveAsk,
    }),
    [openItems, settledItems, agent.id, inbox, agents, tasks.me, agent.workspaceId, resolveAsk],
  );

  const views = useTabViews();
  const label = agentName(agent, agents.models);
  const cards = taskCards({ agents, held: views.held, chosen: () => false, pages: undefined });
  const findSubject = useMemo(() => ({ agent: agent.id }), [agent.id]);
  const drawing = useSidePanelDrawing(sidePanel);
  // The panel holds the keys while the focus went into it last, or while it fills the window over the page.
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);
  // Note that the number keys pick an open ask's options in the place that holds the keys alone: a thread in the panel, or the thread beside the chat while the reader is in it.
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

  // A link its words write opens what a task's page opens beside it, standing for no task (`openPullRequestsHere`).
  const openHere = useMemo(
    () =>
      openPullRequestsHere(
        {
          kind: HERE.TASK,
          taskId: undefined,
          workspaceId,
          repository,
          agentIds: agents.agentIds,
          heldIds: agents.heldIds,
        },
        openPullRequest,
        openPageBeside,
      ),
    [workspaceId, repository, agents.agentIds, agents.heldIds, openPullRequest, openPageBeside],
  );

  const ids = useId();

  // Note that the feed's tab counts the cards it lists under Needs you, as the sidebar's Inbox counts them, and the classic list's the threads that stand open.
  const needsYou = useManagerNeedsYouCount({
    on: manager && feedOn,
    readerId: tasks.me,
    inbox,
    holder,
    managerId: agent.id,
  });

  const openThreads = feedOn
    ? needsYou
    : inbox.board.open.filter((item) => item.agentId === agent.id).length;

  const panels = (value: ManagerView) => ({ tab: `${ids}tab-${value}`, panel: `${ids}panel` });
  const chat = manager && view === MANAGER_VIEW.MESSAGES;

  const openTarget = (target: ToolTarget) => {
    if (target.kind !== TOOL_TARGET.TASK) return;

    if (target.agent === undefined) tasks.onShowTask(target.task);
    else tasks.onShowAgent(target.task, target.agent);
  };

  // Note that a phone's chat pushes each thread over it as a tab of the panel, as the panel opens anything beside a page.
  const shownThread =
    sidePanel.open &&
    sidePanel.tab !== undefined &&
    !Predicate.isString(sidePanel.tab) &&
    sidePanel.tab.kind === STRIP_TAB_KIND.THREAD
      ? sidePanel.tab.thread
      : undefined;

  const openThread = useSteadyDoor((root: string) => openPanelTab(threadTab(root, agent.id)));

  // The thread open beside a wider page's chat, by the message it stands on, and the width its pane was last dragged to, as the page was left.
  const besideThread = useSelector(held.besideThread);
  // The thread that stood beside the chat as the page opened, until another is opened or it is closed, whose box leaves the caret to the chat's, as a task's page opens on its box.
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
        ? { open: besideThread, onOpen: setBesideThread }
        : { open: shownThread, onOpen: openThread },
    [tabbed, besideThread, setBesideThread, shownThread, openThread],
  );

  const summary =
    agents.agents?.find((each) => each.id === agent.id) ??
    agents.archived?.find((each) => each.id === agent.id);

  const split = useSideSplit({
    open: chat && tabbed && summary !== undefined && besideThread !== undefined,
    width: threadWidth,
    bounds: THREAD_PANE,
    mainMin: THREAD_PANE.CHAT_MIN,
    label: THREAD_PANE_WORDS.RESIZE,
    onResize: setThreadWidth,
  });

  const closeThread = () => setBesideThread(undefined);

  // Shuts the thread of `root` while it is still the one open beside the chat.
  const closeGone = (root: string) =>
    held.besideThread.setState((open) => (open === root ? undefined : open));

  // Whether the thread stands alone over the chat, as last drawn, which a link's ask reads without waiting on it.
  const threadAlone = useRef(false);
  useLayoutEffect(() => {
    threadAlone.current = split.alone;
  });

  // Note that a link to one of the Manager's messages goes back to its chat, closing a thread that stands alone over it, so the chat, shown again, lands on the message itself: in its own rows, or in the thread a reply stands in, which it opens.
  // Note that a row of an ask asks for its message's thread too, which the chat opens as it lands on the message, so a thread standing alone stays.
  const askedAt = messageAsked?.ask;
  const asksThread = messageAsked?.thread === true;
  useEffect(() => {
    if (askedAt === undefined) return;
    setView(MANAGER_VIEW.MESSAGES);

    if (!asksThread && threadAlone.current) setBesideThread(undefined);
  }, [askedAt]);
  // Note that the reader putting the caret into a thread that stood again makes it theirs, so a box it mounts later, as the reply box replacing an answered ask, takes the caret as one they opened would.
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
  // Note that a thread standing alone over its chat, as a narrow Messages stands it, takes the caret into its box where none the reader can see holds it, since the chat's box it was left to is hidden.
  // A box mounting while it stands alone takes it as it mounts (`takesFocus`); this is for one mounted before how wide Messages is landed, read again as the box shows, so a caret the reader put elsewhere meanwhile, as in Find, stays.
  const alone = split.alone;
  useEffect(() => {
    const root = area.current;

    /** Whether nothing the reader can see holds the caret: nothing does, or the hidden chat does. */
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
  // Note that Escape closes the thread while it stands, the page shown and its keys not the panel's, as the window's Escape closes the nearest thing open.
  useAppCommand(
    APP_COMMAND.CLOSE_THREAD,
    split.open && tasks.shown && !sideFocused ? closeThread : undefined,
  );

  const threadPane =
    summary === undefined || besideThread === undefined ? null : (
      // Note that the thread finds in its own words, apart from the chat's, while the reader is in it.
      <FindScope
        className="manager-thread-pane flex min-h-0 min-w-0 flex-1 flex-col"
        active={tasks.shown && !sideFocused && split.sideHeld}
        subject={{ task: "", tab: threadTab(besideThread, agent.id) }}
      >
        <PaneBar
          size={PANE_BAR_SIZE.HEAD}
          start={
            split.alone ? (
              <BackButton
                look={BACK_BUTTON_LOOK.GLYPH}
                label={THREAD_PANE_WORDS.BACK}
                place={THREAD_PANE_WORDS.BACK_PLACE}
                command={NO_BACK_KEY}
                onBack={closeThread}
              />
            ) : undefined
          }
          title={TAB_WORDS.THREAD}
          titleReplayUnmasked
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
            // Note that a panel filling the window covers the thread, so the thread is not shown beneath it.
            shown={tasks.shown && !sidePanel.fullScreen}
            root={besideThread}
            onOpenTarget={openTarget}
            cards={cards.agent(agent.id)}
            // Note that a thread whose root is gone, as a rewind or a delete while the page was away leaves it, shuts quietly, the chat standing alone, unless another was opened over it since, as a link to a reply opens its own.
            onGone={() => closeGone(besideThread)}
            // Note that the thread opens where it was left scrolled, as the chat beside it does.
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
              <OwnAgentHead tasks={tasks} agents={agents} agent={agent} label={label} away={away} />
              {/* Note that the views stand on a tab's bar at the card's top, as a pull request's do, so their words start under the head's. */}
              {tabbed ? (
                <PaneBar
                  middle={
                    <ChoiceBar
                      label={MANAGER_VIEWS_LABEL}
                      items={managerViews(openThreads)}
                      value={view}
                      look={CHOICE_BAR_LOOK.UNDERLINE}
                      panels={panels}
                      onChange={setView}
                    />
                  }
                />
              ) : null}
              {manager && view === MANAGER_VIEW.OVERVIEW ? (
                <Fill id={panels(view).panel} role="tabpanel" aria-labelledby={panels(view).tab}>
                  <ManagerOverview
                    tasks={tasks}
                    manager={agent}
                    threads={threads}
                    staged={staged}
                  />
                </Fill>
              ) : manager && view === MANAGER_VIEW.INBOX ? (
                <Fill id={panels(view).panel} role="tabpanel" aria-labelledby={panels(view).tab}>
                  {feedOn ? (
                    <ManagerInboxFeed
                      tasks={tasks}
                      agents={agents}
                      inbox={inbox}
                      holder={holder}
                      managerId={agent.id}
                      workspaceId={agent.workspaceId}
                      shown={tasks.shown && !sidePanel.fullScreen}
                      focus={chosenThread}
                      keysAside={sideFocused}
                      onFeedKeys={() => setFocus(COLUMN.MAIN)}
                    />
                  ) : (
                    <AgentThreadsView
                      agentId={agent.id}
                      holder={holder}
                      tasks={tasks}
                      agentsOf={agents}
                      inbox={inbox}
                      chosen={chosenThread}
                      shown={tasks.shown && !sidePanel.fullScreen}
                      active={tasks.shown && !sideFocused}
                      onChoose={setChosenThread}
                      onOpenElsewhere={landInChatThread}
                      onBack={() => setView(MANAGER_VIEW.MESSAGES)}
                      tabbed
                    />
                  )}
                </Fill>
              ) : (
                // Note that the chat and the thread beside it are the panel of the tab shown on a Manager's page, each finding in its own words.
                <Fill
                  id={tabbed ? panels(view).panel : undefined}
                  role={tabbed ? "tabpanel" : undefined}
                  aria-labelledby={tabbed ? panels(view).tab : undefined}
                >
                  <SideSplit
                    split={split}
                    side={threadPane}
                    main={
                      // Note that the scope stands as the column's own box, as its fill did.
                      <FindScope
                        className="desktop-task-column flex min-h-0 min-w-0 flex-1 flex-col"
                        active={tasks.shown && !sideFocused && !split.sideHeld}
                        subject={findSubject}
                      >
                        <ThreadDoorsProvider value={manager ? threadDoors : undefined}>
                          <ChatPlaceProvider value={manager ? held.chat : undefined}>
                            <AgentPane
                              label={label}
                              tabbed={false}
                              tab={agentTab(agent.id)}
                              agents={agents}
                              // Note that a chat hidden under its thread is not shown, so nothing lands in it unseen.
                              shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                              views={views}
                              // Note that a worker's tab stands on a task's strip alone, so its row only follows its standing.
                              onOpenDelegation={(_agent, callId, _task, status) =>
                                views.onWorkerStatus(callId, status)
                              }
                              onOpenPullRequest={openPullRequest}
                              onOpenTarget={openTarget}
                              cards={cards}
                              threads={threads}
                              chat={chat}
                            />
                          </ChatPlaceProvider>
                        </ThreadDoorsProvider>
                      </FindScope>
                    }
                  />
                </Fill>
              )}
            </Fill>
            {/* Note that the panel stands while its toggle asks for its "+" with nothing to show, drawing the menu alone. */}
            {drawing.panel !== undefined || sidePanel.toggleAsked ? (
              <SidePanel
                {...drawing}
                panel={drawing.panel ?? sidePanel}
                unread={NO_UNREAD}
                holder={SIDE_PANEL_HOLDER.INBOX}
                taskId=""
                workspaceId={workspaceId}
                repository={repository}
                pages={undefined}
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

/** Takes no press: the views a Manager's page stands while it is read are held. */
function holdView(): void {}

/**
 * A Manager's page while its agent is read, which `back`, a phone's way
 * back, leads out of: its head with blocks where its face and its name
 * stand, its Settings and its ⋯ held where they land, and under it its
 * views' row, held on Messages, which the page opens on, then its chat's
 * skeleton over its box (`AgentTabSkeleton`'s `chat`); a phone's head names
 * it by a block between its way back and its ⋯, with no row of views, as a
 * phone's Manager stands on its chat alone. Note that it stands in a
 * Manager's shape before the agent says it is one, because a Manager is
 * the agent on no task the window opens: every agent the window starts
 * stands on a task.
 */
function ManagerPageSkeleton({ back }: { back: React.ReactNode | undefined }): React.JSX.Element {
  const name = <Skeleton width={MANAGER_SKELETON.NAME} />;
  const more = <MoreButton thing={AGENT_THING} disabled />;

  return (
    <>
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
    </>
  );
}

/** What the workspace's root says where the live list carries no Chief of Staff of the reader's. */
const CHIEF_OF_STAFF_MISSING = {
  TITLE: "Your Chief of Staff isn't here yet",
  DETAIL: "It's set up as you join a workspace. Check back in a moment.",
} as const;

/**
 * What the workspace's root draws, the address a window opens on, a
 * workspace is switched to on, and an old Home link names: the reader's
 * Chief of Staff's page, which it opens in the root's own place, so Back
 * goes where the window stood before and never to the root again. Until the
 * live list carries the Chief of Staff it stands as a Manager's page being
 * read (`ManagerPageSkeleton`), and where the read carries none, as before
 * the member's was made, it says so in that page's place.
 */
export function ChiefOfStaffHome({
  tasks,
  away,
}: {
  tasks: TasksControl;
  /** A phone's way back out of the page, the window's Back; none elsewhere. */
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

  // Note that the root is a phone's first place, so its phone head holds no way back, only the room one would stand in.
  const back = away === undefined ? undefined : null;
  const missing = chief.read && chief.agent === undefined;

  return (
    <div className="desktop-task relative flex min-h-0 flex-1" data-panel-open="false">
      <Fill as={FILL_ELEMENT.SECTION} className="agent-page" aria-label="Agent" data-chat="">
        {missing ? (
          <>
            {back === undefined ? (
              <Toolbar />
            ) : (
              <PhoneHead place={PHONE_PLACE} start={back} title={null} end={null} />
            )}
            <EmptyState
              icon={<GLYPH.MANAGER />}
              title={CHIEF_OF_STAFF_MISSING.TITLE}
              replayUnmasked
            >
              {CHIEF_OF_STAFF_MISSING.DETAIL}
            </EmptyState>
          </>
        ) : (
          <ManagerPageSkeleton back={back} />
        )}
      </Fill>
    </div>
  );
}

/** The page the agent of the address stands on: its own where it is on no task, else what stands while it is read, or the words saying why it is not opened. */
export function AgentRoutePage({
  tasks,
  held,
  away,
  staged = false,
}: {
  tasks: TasksControl;
  /** What each Manager's page holds across its visits in the window (`manager-page-held.ts`). */
  held: ManagerPagesHeld;
  /** A phone's way back out of the page, the window's Back; none elsewhere. */
  away?: TaskHeadBack | undefined;
  /** Whether a fixture stages the window, whose tasks' looks are its own rather than kept (`useUnreadTasks`). */
  staged?: boolean | undefined;
}): React.JSX.Element {
  const { agentId } = useParams({ from: "/places/$workspace/agent/$agentId" });
  const found = useAgentFound(tasks, agentId);
  const taskId = "taskId" in found ? found.taskId : undefined;
  const { onShowAgent } = tasks;
  useEffect(() => {
    if (taskId !== undefined) onShowAgent(taskId, agentId);
  }, [onShowAgent, taskId, agentId]);
  const back = away === undefined ? undefined : <PhoneBack back={away} />;
  // Note that an agent found draws its own page, which holds the mark itself, and one missing draws no page.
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

  // In the page's own frame, so its head, its views, and its chat stand where the Manager's page will.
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
}
