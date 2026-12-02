import type { AgentFork } from "@repo/features/agent-fork-model";
import {
  AGENT_BOUNDS,
  AGENT_STATUS,
  type AgentAttachment,
  type AgentStatus,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { LINK_DESTINATION, type NumberedAddress } from "@repo/features/link-grammar";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import { TASK_BOUNDS, type TaskSummary } from "@repo/features/task-wire";
import type { ToolTarget } from "@repo/features/tool-call-model";
import { TRANSCRIPT_COPY } from "@repo/features/transcript-copy";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  DraftMark,
  FILL_ELEMENT,
  Fill,
  IconButton,
  INLINE_EDIT_LOOK,
  InlineEdit,
  PlusIcon,
  TABS_GROUND,
  TABS_MARK,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  Toolbar,
  type ToolbarPlace,
  Tooltip,
  useMenu,
  WORKING_MARK_MOTION,
} from "@repo/ui";
import {
  agentTab,
  draftTab,
  inTaskOrder,
  STRIP_TAB_KIND,
  type StripTab,
  sameTab,
  tabKey,
} from "@repo/ui/tab-strip-model";
import type { InlineRename } from "@repo/ui/use-inline-rename";
import { absurd } from "effect";
import { memo, useEffect, useMemo, useRef } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { useDraftedAgents } from "../composer-drafts.js";
import { useLinkItems } from "../copy-link-item.js";
import { leftMark } from "../draft-mark.js";
import { useMachineAsks } from "../machine-asks.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentName } from "../tasks/agent-model.js";
import { agentCardReading } from "../tasks/agent-ref.js";
import { AgentTab } from "../tasks/agent-tab.js";
import { AgentTabCard } from "../tasks/agent-tab-card.js";
import { AgentTabFrame } from "../tasks/agent-tab-frame.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { DraftAgentTab } from "../tasks/draft-agent-tab.js";
import { useFailedAgents } from "../tasks/failed-lines.js";
import { agentForkDoors, ForkProvider, type SuggestDoor } from "../tasks/fork-action.js";
import { ManagerChatTab } from "../tasks/manager-chat-tab.js";
import { RunActionsButton, runSubmenu, useRunActions } from "../tasks/run-actions-button.js";
import { stripTabTitle, UNREAD_TAB_NAMES } from "../tasks/strip-tab-kinds.js";
import { agentEndMark, TAB_KIND, tabLook } from "../tasks/tab-look.js";
import type { MAIN_TAB } from "../tasks/task-tab-model.js";
import type { AgentThreads } from "../tasks/threads-dock.js";
import {
  type AgentsControl,
  type AgentsSource,
  agentIdsOf,
  useTaskAgent,
  useTaskAgentsFor,
} from "../tasks/use-agents.js";
import type { MainTab, MainTabsControl } from "../tasks/use-main-tabs.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { ActionMenu, type MenuAction, type MenuSubmenu } from "./action-menu.js";
import { type AgentTerminalDoors, type ShownShell, useAgentActions } from "./agent-actions.js";
import { AgentHistory } from "./agent-history.js";
import type { TaskCards } from "./side-panel.js";
import {
  type AddEntry,
  CHOSEN_TAB_KEYS,
  type DocumentMenu,
  DoorsTab,
  type HeldTranscripts,
  type ShownTab,
  type TabDoors,
  type TabLook,
  type TabViews,
} from "./strip-tabs.js";
import { LOOK_STRIP, useStripLooks, useTabLook } from "./switcher-looks.js";
import { tabCard } from "./tab-card.js";
import { TabStrip } from "./tab-strip.js";
import { TASK_MENU_LABEL } from "./task-actions.js";
import { WaitingCount } from "./task-row-parts.js";

/**
 * main-tabs.tsx -- the task's topbar and its column's tabs: the topbar naming the task, its name opening its details, and the task's ⋯, each agent's tab and the draft agent's under it, the "+" that opens one, and what an agent's or the draft's tab shows in the column.
 *
 * A task opens on its agents:
 * the topbar names the task across its page (`TaskTopbar`), and the column's
 * bar holds the agents' tabs (`MainTabBars`). Each part draws what
 * `use-main-tabs.ts` holds and hands every press back to it. The strip is
 * the side panel's in every way: the same pills, the
 * same hover and chosen fills, dragged and stepped along, closed by ×,
 * Delete, ⌘W, or the menu's Close and Close others, each tab's menu on a
 * right-click (`strip-tabs.tsx`). An agent's own actions, its one menu
 * (`agent-actions.tsx`), stand on its tab's right-click after the tab's
 * keeping, with what its transcript hands up while it is shown; no ⋯
 * stands on the bar.
 *
 * The task's details, its Overview (its head and its description, which
 * the task's page draws, `desktop-tasks.tsx`), are no tab among the agents:
 * the task's name in the topbar opens them across the page, in place of the column's
 * bar and the side panel, with the way back to the agents in their own card,
 * so no tab ever stands with none chosen. The task's menu is its name's right-click in the
 * topbar, whatever the column shows.
 *
 * Each agent's tab is named by its title, or its model until it has one,
 * wearing its harness's mark for where the agent stands, a ring while it
 * works and an alert once it failed, and hangs a card naming it whole with when it
 * last moved and its latest step, read from what its tab last drew and
 * never from the service. Its menu offers Pin tab, which puts it in the
 * sidebar, then the agent's menu: Copy link and its transcript's two copies,
 * Rename, which turns the tab into its name's field, Show terminal,
 * which shows the agent's own Terminal tab in the side panel as ⌘J does from
 * the tab, its Archive, and its Permanently delete. Closing it closes only the view:
 * the agent goes on as it was, and the "+" opens it again. A tab an agent
 * ended on while no one was looking at it reads in semibold until shown. The
 * draft's tab, named New agent as the "+" row that opens it is, stands after
 * the agents until its first message starts the agent, and
 * closing it lets the draft go at once, a toast's Undo bringing it back with
 * its words and files where it held any (`use-agents.ts`). A task with no other tab standing shows a
 * draft's (`use-main-tabs.ts`), so a new agent is the developer's to start
 * from its composer. Every tab wears its kind's look (`tab-look.tsx`), and an
 * agent's or the draft's, while its box holds words and another tab is
 * chosen, the Draft pencil at its end (`draft-mark.tsx`).
 *
 * The "+" after the last tab opens a New agent at once, as ⌘T does: a draft
 * agent's tab, or the task's draft where it has one, unavailable with Start's
 * own reason while Start could not run. An archived task starts nothing, so
 * it draws no "+", and its agents are not renamed. The task's agents whose
 * tabs are closed, and those archived, stand behind History at the bar's
 * end (`agent-history.tsx`), which opens them again.
 */

/** What the row that opens a draft says while a Start is out. */
const NEW_AGENT_STARTING = "Starting…";

/** The row that opens the task's Inbox, which no agent's id spells. */
const INBOX_ROW = "inbox";

/**
 * A tab whose name may be edited where it stands: an agent's.
 * While the edit is open the tab is its name's field, and a key that ends
 * the edit hands focus back to the tab.
 */
function RenamableTab({
  look,
  doors,
  rename,
  field,
  onShown,
}: {
  look: TabLook;
  doors: TabDoors;
  /** The rename the tab's menu opens; none where nothing is renamed, as on an archived task. */
  rename: InlineRename | undefined;
  /** What the field is called for a reader and how long a name it takes; a task's where absent. */
  field?: { label: string; maxLength: number } | undefined;
  /** Hears the tab while it is the one shown, for a phone's header (`DoorsTab`). */
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
}): React.JSX.Element {
  const tab = useRef<HTMLButtonElement | null>(null);
  const editing = rename?.editing === true;
  const endedByKey = useRefocusAfterEdit(editing, tab);

  const editor =
    rename?.editing === true ? (
      <InlineEdit
        value={rename.asked ?? look.label}
        label={field?.label ?? "Task name"}
        maxLength={field?.maxLength ?? TASK_BOUNDS.MAX_NAME_CHARS}
        look={INLINE_EDIT_LOOK.WELL}
        editing
        onEnd={(edit) => {
          endedByKey(edit.byKey);
          rename.end(edit.value);
        }}
      />
    ) : undefined;

  return (
    <DoorsTab
      look={look}
      doors={rename === undefined ? doors : { ...doors, onRename: rename.begin }}
      editor={editor}
      tabRef={tab}
      onShown={onShown}
    />
  );
}

/**
 * An agent's tab, whose menu offers the agent's own actions
 * (`agent-actions.tsx`), renamed in place while its task is not archived:
 * the task's column's, and the side panel's beside the Inbox; while it is
 * the tab shown, a phone's header is handed it, whole doors and all, to
 * offer what its ⋯ would (`DoorsTab`'s `onShown`).
 */
export function AgentMenuTab({
  agent,
  agents,
  look,
  doors,
  shown,
  keys,
  terminals,
  onOpenBrowser,
  onShown,
  run,
}: {
  agent: AgentSummary;
  agents: AgentsControl;
  look: TabLook;
  doors: TabDoors;
  shown: boolean;
  /** Whether the strip drawing the tab offers its keys, which the chosen agent's copies and delete answer while it does. */
  keys: boolean;
  terminals: Pick<AgentTerminalDoors, "onOpenTerminal" | "onOpenLocal">;
  /** Opens a new tab of the agent's cloud browser in the side panel, by the agent; a phone's alone (`useAgentActions`). */
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  /** Hears the tab while it is the one shown, for a phone's header (`DoorsTab`). */
  onShown: ((shown: ShownTab | undefined) => void) | undefined;
  /** Run ›, the agent's run actions, in a phone's ⋯, which has no room for the row's Run button; none elsewhere. */
  run?: MenuSubmenu | undefined;
}): React.JSX.Element {
  const actions = useAgentActions(agent, agents, {
    label: look.label,
    shown,
    terminals,
    onOpenBrowser,
    run,
    onDeleted: doors.onClose,
  });

  // The chosen agent's ⌥⌘C, ⇧⌥⌘C, and ⌘⌫ while the column has the keys, over the open task's description and its delete.
  const { onCopy, deletion } = actions.doors;
  const focused = keys && doors.chosen;
  useAppCommand(
    APP_COMMAND.COPY_CONTENT,
    focused && onCopy !== undefined ? () => onCopy(TRANSCRIPT_COPY.CONCISE) : undefined,
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.COPY_FULL_TRANSCRIPT,
    focused && onCopy !== undefined ? () => onCopy(TRANSCRIPT_COPY.FULL) : undefined,
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.DELETE,
    focused && deletion !== undefined && deletion.disabled !== true ? deletion.onSelect : undefined,
    FOCUSED_OFFER,
  );
  const whole: TabDoors = { ...doors, ...actions.doors };

  return (
    <>
      <RenamableTab
        look={look}
        doors={whole}
        rename={actions.rename}
        field={{ label: "Agent name", maxLength: AGENT_BOUNDS.MAX_TITLE_CHARS }}
        onShown={onShown}
      />
      {actions.dialog}
    </>
  );
}

/** One tab the strip draws: the tab, how it looks, how it closes, and the agent it is, for an agent's. */
interface DrawnTab {
  tab: MainTab;
  /** How it looks, for a tab the strip draws whole; none for an agent's, whose tab draws itself from its agent (`StripAgentTab`). */
  look: TabLook | undefined;
  /** Closes the tab, as its × does; none for a Start's still making its agent, which only its answer closes. */
  close: (() => void) | undefined;
  /** The agent it is, by id, for an agent's. */
  agentId?: string | undefined;
}

/**
 * The agents' tabs and the draft's, in the order started, each closing
 * through `main`. An agent's tab stands by its id alone, and draws itself
 * from its agent (`StripAgentTab`), so a step of one agent's turn draws its
 * tab and no other. The draft's tab wears the Draft pencil at its end while
 * its box holds words and another tab is chosen (`draft-mark.tsx`).
 */
function agentTabs(input: {
  main: MainTabsControl;
  agents: AgentsSource;
  unread: readonly StripTab[];
}): DrawnTab[] {
  const { main, agents, unread } = input;
  const chosen = (tab: MainTab) => main.tab !== undefined && sameTab(tab, main.tab);

  const look = (tab: MainTab, drawn: Omit<TabLook, "selected" | "onSelect">) => ({
    ...drawn,
    unread: unread.some((each) => sameTab(each, tab)),
    selected: chosen(tab),
    onSelect: () => main.onChoose(tab),
  });

  // An archived agent's tab stands once opened, drawn as a live one's is.
  const { standing, archived } = agentIdsOf(agents);

  const open = [...(standing ?? []), ...(archived ?? [])].filter((agentId) =>
    main.openAgents?.includes(agentId),
  );

  const own = open.map((agentId) => {
    const tab = agentTab(agentId);

    return { tab, agentId, look: undefined, close: () => main.onClose(tab) };
  });

  // A Start still making its agent stands as that agent's tab under the press's key, which nothing closes but its answer.
  const pending = agents.start.pending;
  const startingTab = pending === undefined ? undefined : agentTab(pending.key);

  const starting =
    startingTab === undefined || main.openAgents?.includes(startingTab.agent) !== true
      ? []
      : [
          {
            tab: startingTab,
            look: look(startingTab, {
              ...tabLook({
                kind: TAB_KIND.AGENT,
                name: undefined,
                agent: { model: pending?.model ?? "", status: AGENT_STATUS.STARTING },
              }),
              labelReplayUnmasked: true,
            }),
            close: undefined,
          },
        ];

  const draft = agents.draft?.id;

  const draftHolds =
    agents.draft !== undefined &&
    (agents.draft.prompt !== "" || agents.draft.attachments.length > 0);

  const drafts =
    draft === undefined
      ? []
      : [
          {
            tab: draftTab(draft),
            look: look(draftTab(draft), {
              ...tabLook({ kind: TAB_KIND.DRAFT }),
              // Note that the draft's tab draws no "+", because the strip's own "+" stands right beside it; its switcher card keeps it.
              glyphless: true,
              labelReplayUnmasked: true,
              endMark: draftHolds && !chosen(draftTab(draft)) ? <DraftMark /> : undefined,
            }),
            close: () => {
              main.onClose(draftTab(draft));
              agents.onDiscardDraft(draft);
            },
          },
        ];

  return [...own, ...starting, ...drafts];
}

/** What an agent's tab in the column's strip is handed besides the control, all of it steady across draws that change nothing it reads (`useSteadyDoors`). */
interface StripAgentTabProps {
  agentId: string;
  /** The task the column is, whose strip's looks the switcher keeps. */
  taskId: string;
  /** What the tabs hold, which its card previews its latest step from (`heldLatest`). */
  held: HeldTranscripts;
  /** Whether it is the column's chosen tab. */
  chosen: boolean;
  /** Whether its agent ended while no one was looking, in semibold until shown. */
  unread: boolean;
  /** How many of its threads, and of the developer's machines' asks, wait on the developer. */
  waits: number;
  /** Whether a message sent to it was not delivered (`useFailedAgents`). */
  failed: boolean;
  /** Whether its box holds a draft (`useDraftedAgents`). */
  drafted: boolean;
  /** Whether the reader pinned its agent on the account. */
  pinned: boolean;
  /** Whether another tab of the strip closes, which Close others offers. */
  others: boolean;
  shown: boolean;
  keys: boolean;
  /** Whether the strip stands on a phone, whose tab's ⋯ offers Run › while chosen, having no room for the row's Run button. */
  phone: boolean;
  onChoose: (tab: MainTab) => void;
  onCloseTab: (tab: MainTab) => void;
  onCloseOthers: (tab: MainTab) => void;
  onPin: (agentId: string, pinned: boolean) => void;
  onOpenTerminal?: ((agentId: string) => void) | undefined;
  onOpenLocal?: ((agentId: string) => void) | undefined;
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
}

/** A phone's agent tab, whose ⋯ offers its agent's run actions while it is the one chosen (`runSubmenu`). */
function PhoneAgentMenuTab({
  onShowShell,
  ...tab
}: Omit<Parameters<typeof AgentMenuTab>[0], "run"> & {
  onShowShell: StripAgentTabProps["onShowShell"];
}): React.JSX.Element {
  const { agent } = tab;
  const runAgent = tab.doors.chosen && agent.archivedAt === undefined ? agent : undefined;

  const run = useRunActions(
    runAgent,
    tab.shown,
    runAgent === undefined || onShowShell === undefined
      ? undefined
      : (terminal) => onShowShell(runAgent.id, terminal),
  );

  return <AgentMenuTab {...tab} run={tab.doors.chosen ? runSubmenu(run) : undefined} />;
}

/**
 * One agent's tab in the column's strip, drawn from its agent, which it
 * reads itself (`useTaskAgentsFor`): named by its title, or its model until
 * it has one, wearing its harness's mark for where it stands, a count of
 * what waits on the developer, its failure, or the failed or Draft mark at
 * its end, and hanging its card, which previews its latest step from what
 * its tab last held (`heldLatest`); an agent's failure says more, so it
 * keeps its failed mark in the pencil's place. Note that it holds while
 * what it is handed does (`memo`), so a step of one agent's turn draws only
 * that agent's tab, and hands the switcher its look itself (`useTabLook`).
 */
const HeldStripAgentTab = memo(function HeldStripAgentTab({
  agents: source,
  agentId,
  taskId,
  held,
  chosen,
  unread,
  waits,
  failed,
  drafted,
  pinned,
  others,
  shown,
  keys,
  phone,
  onChoose,
  onCloseTab,
  onCloseOthers,
  onPin,
  onOpenTerminal,
  onOpenLocal,
  onOpenBrowser,
  onShowShell,
  onShown,
}: StripAgentTabProps & { agents: AgentsSource }): React.JSX.Element | null {
  const agents = useTaskAgentsFor(source, agentId);
  const linkItemsOf = useLinkItems();
  const tab = useMemo(() => agentTab(agentId), [agentId]);

  const agent =
    agents.agents?.find((each) => each.id === agentId) ??
    agents.archived?.find((each) => each.id === agentId);

  const label = agent === undefined ? undefined : agentName(agent, agents.models);

  const look: TabLook | undefined =
    agent === undefined || label === undefined
      ? undefined
      : {
          ...tabLook({ kind: TAB_KIND.AGENT, name: label, agent }),
          // A count of threads waiting on the developer leads, as the task's Inbox row counts them.
          endMark:
            (waits === 0 ? undefined : <WaitingCount count={waits} />) ??
            agentEndMark(agent, false) ??
            // A message to it that did not go wears the failed mark in the pencil's place.
            (chosen ? undefined : (leftMark(failed, drafted) ?? undefined)),
          card: (
            <AgentTabCard
              name={label}
              models={agents.models ?? []}
              read={agentCardReading(agent, label, held, chosen, agents)}
            />
          ),
          unread,
          selected: chosen,
          onSelect: () => onChoose(tab),
        };

  // Note that the switcher is handed the still look, because a copy of the lap drawn on its card would take the window's one lap from the tab it names.
  useTabLook(LOOK_STRIP.COLUMN, taskId, tab, look);

  if (agent === undefined || look === undefined) return null;

  // The shown page's chosen tab asks for the window's one lap, as the page's head; every other mark stands still.
  const lapping =
    chosen && shown
      ? {
          ...look,
          icon: tabLook({
            kind: TAB_KIND.AGENT,
            name: label,
            agent,
            motion: WORKING_MARK_MOTION.LAP,
          }).icon,
        }
      : look;

  const doors: TabDoors = {
    chosen,
    subject: shortcutSubject(SHORTCUT_SUBJECT.TAB, tabKey(tab)),
    onClose: () => onCloseTab(tab),
    onCloseOthers: others ? () => onCloseOthers(tab) : undefined,
    // Note that an agent is pinned as itself, on the account, wherever it stands, so its tab's Pin is the agent's; an archived one offers none, as its sidebar row does none.
    pin:
      agent.archivedAt !== undefined
        ? undefined
        : { pinned, onToggle: () => onPin(agentId, !pinned), agent: true },
    // An agent's link is its own action (`agent-actions.tsx`).
    links: linkItemsOf({ kind: LINK_DESTINATION.AGENT, agentId }),
  };

  const drawn = {
    agent,
    agents,
    look: lapping,
    doors,
    shown,
    keys,
    terminals: { onOpenTerminal, onOpenLocal },
    onOpenBrowser,
    onShown,
  };

  return phone ? (
    <PhoneAgentMenuTab {...drawn} onShowShell={onShowShell} />
  ) : (
    <AgentMenuTab {...drawn} />
  );
});

/** One agent's tab in the column's strip, handed on steady, so the tab holds while its strip draws again for another (`HeldStripAgentTab`). */
function StripAgentTab({
  agents,
  ...rest
}: StripAgentTabProps & { agents: AgentsSource }): React.JSX.Element {
  return <HeldStripAgentTab {...useSteadyDoors(rest)} agents={agents} />;
}

/** The chosen agent's Run button, where its repository has run actions (`run-actions-button.tsx`), reading the agent itself so a step of its turn draws the button and not the strip. */
function ChosenRunActions({
  agents,
  agentId,
  shown,
  onShowShell,
}: {
  agents: AgentsSource;
  agentId: string;
  shown: boolean;
  onShowShell: StripAgentTabProps["onShowShell"];
}): React.JSX.Element | null {
  const agent = useTaskAgent(agents, agentId);
  const runAgent = agent?.archivedAt === undefined ? agent : undefined;

  const run = useRunActions(
    runAgent,
    shown,
    runAgent === undefined || onShowShell === undefined
      ? undefined
      : (terminal) => onShowShell(runAgent.id, terminal),
  );

  if (run === undefined || agent === undefined) return null;

  return <RunActionsButton offer={run} agentName={agentName(agent, agents.models)} />;
}

/** The task's Inbox as a row, its tray and its name, which picking opens through `onPick`. */
function inboxEntry(waiting: number, onPick: () => void): AddEntry {
  return {
    row: { id: INBOX_ROW, ...tabLook({ kind: TAB_KIND.INBOX }) },
    endMark: waiting === 0 ? undefined : <WaitingCount count={waiting} />,
    onPick,
  };
}

/**
 * The task's Inbox as ⌘K offers it, by itself rather than among the task's
 * agents, though only they post to it; none on a task with no agent and
 * nothing main says waits on it (`waiting`, how many), which holds the Inbox
 * while its agents are unread and is counted at its end as the task's Inbox
 * row counts it. Picking it opens the window's Inbox narrowed to the task,
 * through `onPick`.
 */
export function inboxEntries(
  agents: AgentsControl,
  waiting: number,
  onPick: () => void,
): AddEntry[] {
  // An archived agent's items still stand, so the row stands while the task holds any agent.
  if ((agents.heldIds?.length ?? 0) === 0 && waiting === 0) return [];

  return [inboxEntry(waiting, onPick)];
}

/**
 * New agent, the one start the "+" and the plan's agents offer alike:
 * a draft opened in the column, unavailable while a Start is out, and left
 * out on an archived task.
 */
export function newAgentStarts(
  main: MainTabsControl,
  agents: Pick<AgentsControl, "onUnarchive" | "start" | "onNewDraft">,
): MenuAction[] {
  if (agents.onUnarchive !== undefined) return [];
  const reason = agents.start.busy ? NEW_AGENT_STARTING : undefined;

  return [
    {
      label: tabLook({ kind: TAB_KIND.DRAFT }).label,
      detail: reason,
      disabled: reason !== undefined,
      onSelect: () => main.onChoose(draftTab(agents.onNewDraft())),
    },
  ];
}

/**
 * The "+" after the column's last tab: New agent (`newAgentStarts`) on a
 * press, unavailable with Start's reason while a Start is out, and nothing
 * on a task that starts no agent of its own. ⌘T's ask starts it as a press
 * does, once the column is on screen to take it (`answers`), and is let go
 * once answered, since the "+" stands again each time its column is shown.
 */
function NewAgentButton({
  start,
  asked,
  answers,
  onAnswered,
}: {
  start: MenuAction | undefined;
  asked: boolean;
  answers: boolean;
  onAnswered: () => void;
}): React.JSX.Element | null {
  const onStart = start === undefined || start.disabled === true ? undefined : start.onSelect;
  useEffect(() => {
    if (!asked || !answers) return;
    onAnswered();
    onStart?.();
  }, [asked, answers, onAnswered, onStart]);

  if (start === undefined) return null;

  return (
    <Tooltip label={start.detail ?? start.label} command={APP_COMMAND.NEW_TAB}>
      <IconButton
        icon={<PlusIcon />}
        label={start.label}
        disabled={start.disabled}
        focusableWhenDisabled
        onClick={start.onSelect}
      />
    </Tooltip>
  );
}

/**
 * The row the column's tabs stand in, which is its toolbar's title: the strip, what follows it, and the "+" last.
 * It is the room the toolbar leaves its tabs once its actions take theirs, which an underlined strip measures its
 * pinned tab against (`@repo/ui`'s `TABS_MARK.UNDERLINE`), so it is a container of its own width.
 */
function MainTabsRow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="main-tabs @container flex items-center gap-list-gap">{children}</div>;
}

/** What the task's name in its topbar opens, and the place the details' way back leads to. */
export const DETAILS_WORDS = { HINT: "Task details", PLACE: "agents" } as const;

/**
 * The task's topbar, across the task's page over its column and its side
 * panel: the task's status mark and name, the two one press, hanging the
 * task's card, that opens the
 * task's details across the page and, pressed again, goes back to the agents
 * (`details`), as a channel's name opens its details, and whose right-click
 * is the task's own menu (`descriptionMenu`), whichever the page shows,
 * renamed where it stands while `rename` is editing, and led on a run's task
 * by the path to the automation whose run made it (`trail`) and followed by what fired that run (`tag` or `detail`); then `actions`. No ⋯ stands on the bar, as none stands on the tab rows under
 * it: every menu there is a right-click.
 */
export function TaskTopbar({
  task,
  details,
  descriptionMenu,
  rename,
  shown,
  trail,
  detail,
  tag,
  actions,
}: {
  /** The places above the task, a run's task's alone: Automations and the automation whose run made it (`automation-agent-run.tsx`). */
  trail?: readonly ToolbarPlace[] | undefined;
  /** Quiet words after the task's name, a run's task's alone: what fired the run, when, and where its agent stands (`automation-agent-run.tsx`). */
  detail?: React.ReactNode;
  /** A capsule after the task's name that keeps its width while the name is cut, a run's task's alone: the chip of the pull request that fired the run (`automation-agent-run.tsx`). */
  tag?: React.ReactNode;
  /** The task as the list names it now, its name and status first there. */
  task: Pick<TaskSummary, "id" | "name" | "status"> | undefined;
  /** Whether the task's details stand in the column, and the press that opens or leaves them. */
  details: { readonly shown: boolean; readonly onToggle: () => void } | undefined;
  /** The task's own menu, which its ⋯ draws. */
  descriptionMenu: DocumentMenu | undefined;
  /** The task's name renamed in place over the title (`useInlineRename`'s), opened over the name a refusal left standing. */
  rename?: Pick<InlineRename, "editing" | "asked" | "end"> | undefined;
  /** Whether the task's page is on screen, for the menu not to outlive it. */
  shown: boolean;
  actions?: React.ReactNode;
}): React.JSX.Element {
  const menu = useMenu(shown);

  const look =
    task === undefined
      ? undefined
      : tabLook({ kind: TAB_KIND.PLAN, status: task.status, name: task.name });

  const renaming = task !== undefined && rename?.editing === true;

  return (
    <>
      <Toolbar
        // Note that the status mark stands inside the name's press, as a task's chip wears it, where the name opens the details.
        lead={details === undefined ? look?.icon : undefined}
        title={renaming ? (rename.asked ?? task.name) : task?.name}
        titleEdit={
          renaming
            ? {
                label: "Task name",
                maxLength: TASK_BOUNDS.MAX_NAME_CHARS,
                onEnd: (end) => rename.end(end.value),
              }
            : undefined
        }
        trail={trail}
        detail={detail}
        tag={tag}
        titleMenu={
          task === undefined || descriptionMenu === undefined
            ? undefined
            : { contextMenu: menu.contextMenu(), keyMenu: menu.keyMenu }
        }
        titlePress={
          details === undefined || task === undefined
            ? undefined
            : {
                open: details.shown,
                label: DETAILS_WORDS.HINT,
                icon: look?.icon,
                // The task's card, as its sidebar row and its chips hang it.
                card: tabCard({
                  kind: TAB_KIND.PLAN,
                  taskId: task.id,
                  name: task.name,
                  status: task.status,
                }),
                onPress: details.onToggle,
              }
        }
        measure
        actions={actions}
      />
      {menu.drawn === undefined || descriptionMenu === undefined ? null : (
        <ActionMenu
          label={TASK_MENU_LABEL}
          menu={menu.drawn}
          subject={descriptionMenu.subject}
          footer={descriptionMenu.footer}
          groups={descriptionMenu.groups()}
          onClose={menu.close}
        />
      )}
    </>
  );
}

/**
 * The column's bar: the agents' tabs and the draft's, then the "+", which
 * stands apart from the strip so it is never dragged nor dropped before,
 * then, at the row's end, the chosen agent's Run button, where its repository
 * has run actions (`run-actions-button.tsx`), which a phone offers in the
 * chosen tab's ⋯ instead. The task's details stand in place
 * of the bar and the side panel alike, so no tab ever stands with none
 * chosen. ⌘W closes the chosen tab while the column holds the window's
 * focus (`keys`).
 */
export function MainTabBars({
  task,
  main,
  agents,
  unread,
  views,
  pins,
  keys,
  shown,
  onOpenTerminal,
  onOpenLocal,
  onOpenBrowser,
  onShowShell,
  onShown,
  onOpenAgent,
  waiting,
}: {
  /** The task the column is, whose strip's looks the switcher keeps. */
  task: Pick<TaskSummary, "id">;
  main: MainTabsControl;
  agents: AgentsSource;
  /** The agents that ended while no one was looking, each in semibold until shown. */
  unread: readonly StripTab[];
  views: TabViews;
  /** Whether the reader pinned an agent on the account, which pins it among the sidebar's pins, and its press. */
  pins: {
    pinned: (agentId: string) => boolean;
    onPin: (agentId: string, pinned: boolean) => void;
  };
  /** Whether the column offers its keys: on screen, and holding the window's focus. */
  keys: boolean;
  /** Whether the task's page is on screen, which a tab's Archive asks its question on. */
  shown: boolean;
  /** Opens an agent's own Terminal tab in the side panel, adding no shell, by the agent; none where the platform runs no terminals. */
  onOpenTerminal?: ((agentId: string) => void) | undefined;
  /** Opens a cloud agent's own Local tab in the side panel, adding no shell, by the agent; none where the platform mirrors no agent's files. */
  onOpenLocal?: ((agentId: string) => void) | undefined;
  /** Opens a new tab of an agent's cloud browser in the side panel, by the agent; a phone's alone, whose ⋯ offers it beside Show terminal. */
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  /** Shows a shell the service started for an agent, a run action's, in the side panel's Terminal tab, by the agent; none where the platform runs no terminals. */
  onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
  /** Hears the tab the column shows, for a phone's header, whose ⋯ offers what the tab's right-click would (`task-pane-switcher.tsx`); none wider than a phone. */
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
  /** Opens an agent from History: a closed one's tab in the column, an archived one's own page. */
  onOpenAgent: (agentId: string) => void;
  /** The threads waiting on the developer, by the agent that posted them (`waitingByAgent`), which each agent's tab counts. */
  waiting?: ReadonlyMap<string, readonly unknown[]> | undefined;
}): React.JSX.Element {
  // Note that the strip lays its tabs out by the agents' ids, and each agent's tab reads its own agent, so a step of a turn draws that agent's tab and nothing around it.
  const drafted = useDraftedAgents();
  const failed = useFailedAgents();

  // The asks the developer's machines hold for each agent, which its tab counts beside its threads.
  const asked = machineAsksByAgent(useMachineAsks());

  // The agents' and the draft's tabs in the column's order, which the
  // developer's moves and their opening set (`use-main-tabs.ts`).
  const strip = inTaskOrder(agentTabs({ main, agents, unread }), main.tabs, (entry) => entry.tab);

  useStripLooks(LOOK_STRIP.COLUMN, task.id, strip);

  // Close others closes every tab but `entry` that closes, then shows it; none where no other tab closes.
  const closeOthersOf = (entry: DrawnTab): (() => void) | undefined => {
    const others = strip.flatMap((other) =>
      other === entry || other.close === undefined ? [] : [other.close],
    );

    if (others.length === 0) return undefined;

    return () => {
      for (const close of others) close();
      main.onChoose(entry.tab);
    };
  };

  const isChosen = (entry: DrawnTab) => main.tab !== undefined && sameTab(entry.tab, main.tab);
  const chosen = strip.find(isChosen);
  const phone = onShown !== undefined;
  const tabSubject = (entry: DrawnTab) => shortcutSubject(SHORTCUT_SUBJECT.TAB, tabKey(entry.tab));
  // The chosen tab is what the strip's keys act on, so its menu prints them.
  useShortcutTarget(chosen === undefined ? undefined : tabSubject(chosen), CHOSEN_TAB_KEYS);
  useAppCommand(APP_COMMAND.CLOSE_TAB, keys ? chosen?.close : undefined);
  useAppCommand(
    APP_COMMAND.CLOSE_OTHER_TABS,
    keys && chosen !== undefined ? closeOthersOf(chosen) : undefined,
  );

  const doorsOf = (entry: DrawnTab): TabDoors => ({
    chosen: isChosen(entry),
    subject: tabSubject(entry),
    onClose: entry.close,
    onCloseOthers: closeOthersOf(entry),
    pin: undefined,
    links: undefined,
  });

  const entryOf = (tab: MainTab) => strip.find((entry) => sameTab(entry.tab, tab));

  return (
    <Toolbar
      start={TOOLBAR_INSET.COLUMN}
      look={TOOLBAR_LOOK.TABS}
      measure
      title={
        <MainTabsRow>
          <TabStrip
            label="Agents"
            ground={TABS_GROUND.GROUND}
            mark={TABS_MARK.UNDERLINE}
            onMove={(from, to) => {
              const entry = strip[from];

              if (entry !== undefined) main.onMove(entry.tab, to);
            }}
          >
            {strip.map((entry) =>
              entry.look !== undefined ? (
                <DoorsTab
                  key={tabKey(entry.tab)}
                  look={entry.look}
                  doors={doorsOf(entry)}
                  onShown={onShown}
                />
              ) : entry.agentId === undefined ? null : (
                <StripAgentTab
                  key={tabKey(entry.tab)}
                  agents={agents}
                  agentId={entry.agentId}
                  taskId={task.id}
                  held={views.held}
                  chosen={isChosen(entry)}
                  unread={unread.some((each) => sameTab(each, entry.tab))}
                  waits={
                    (waiting?.get(entry.agentId)?.length ?? 0) + (asked.get(entry.agentId) ?? 0)
                  }
                  failed={failed.includes(entry.agentId)}
                  drafted={drafted.includes(entry.agentId)}
                  pinned={pins.pinned(entry.agentId)}
                  others={closeOthersOf(entry) !== undefined}
                  shown={shown}
                  keys={keys}
                  phone={phone}
                  onChoose={main.onChoose}
                  onCloseTab={(tab) => entryOf(tab)?.close?.()}
                  onCloseOthers={(tab) => {
                    const at = entryOf(tab);

                    if (at !== undefined) closeOthersOf(at)?.();
                  }}
                  onPin={pins.onPin}
                  onOpenTerminal={onOpenTerminal}
                  onOpenLocal={onOpenLocal}
                  onOpenBrowser={onOpenBrowser}
                  onShowShell={onShowShell}
                  onShown={onShown}
                />
              ),
            )}
          </TabStrip>
          <NewAgentButton
            start={newAgentStarts(main, agents)[0]}
            asked={main.newTabAsked}
            answers={keys}
            onAnswered={main.onNewTabAnswered}
          />
        </MainTabsRow>
      }
      actions={
        <>
          {phone || chosen?.agentId === undefined ? null : (
            <ChosenRunActions
              agents={agents}
              agentId={chosen.agentId}
              shown={shown}
              onShowShell={onShowShell}
            />
          )}
          <AgentHistory
            main={main}
            agents={agents}
            held={views.held}
            shown={shown}
            onOpenAgent={onOpenAgent}
          />
        </>
      }
    />
  );
}

/** What a tab of the column is called to a reader of it, its agent by `named`, the name of the agent it shows, where it shows one the task lists (`useTaskAgentName`). */
export function mainTabLabel(tab: MainTab, named: string | undefined): string | undefined {
  return stripTabTitle(tab, { ...UNREAD_TAB_NAMES, agent: () => named });
}

/**
 * What an agent's or the draft's tab shows in the column: the agent's
 * transcript and composer, or the draft's composer. A delegation's row in an
 * agent's transcript opens its worker in the side panel, through
 * `onOpenDelegation`, its pull request's chip the pull request,
 * through `onOpenPullRequest`, and a call about something drawn in a tab of its
 * own that tab, through `onOpenTarget`, each such row hanging that tab's
 * card (`cards`).
 */
export function MainTabContent({
  tab,
  agents: agentsSource,
  shown,
  views,
  onOpenDelegation,
  onOpenPullRequest,
  onOpenTarget,
  cards,
  onFork,
  onContinue,
  onSuggest,
  threads,
  chat = false,
}: {
  tab: Exclude<MainTab, typeof MAIN_TAB.OVERVIEW>;
  agents: AgentsSource;
  /** Whether the column is on screen, so an agent's tab knows to follow its transcript. */
  shown: boolean;
  views: TabViews;
  onOpenDelegation: (agentId: string, callId: string, task: string, status: AgentStatus) => void;
  /** Opens a pull request an agent opened in the side panel, by its repository and number; none where no side panel stands to show it. */
  onOpenPullRequest?: ((pullRequest: NumberedAddress) => void) | undefined;
  /** Opens what a call in the agent's transcript is about in the tab that draws it. */
  onOpenTarget: (target: ToolTarget) => void;
  /** The cards the transcript's rows that open a tab hang, as those tabs hang them. */
  cards: TaskCards;
  /** Opens the task's draft as a fork of one of an agent's messages; none where no draft opens, as on an agent no task holds. */
  onFork?: ((fork: AgentFork) => void) | undefined;
  /** Opens the task's draft as a continue of an agent with the words and files its closed box held; none where no draft opens, as on an agent no task holds. */
  onContinue?:
    | ((agentId: string, words: string, attachments: readonly AgentAttachment[]) => void)
    | undefined;
  /** Opens the task's draft from a suggestion in an agent's reply; none where no draft opens. */
  onSuggest?: SuggestDoor | undefined;
  /** The threads the agent posted that wait on the developer, docked over its box; none where nothing waits. */
  threads?: AgentThreads | undefined;
  /** Whether the agent's chat is drawn (`ManagerChatTab`) rather than its transcript, as a Manager's page's Messages tab asks; every other tab draws the transcript. */
  chat?: boolean | undefined;
}): React.JSX.Element {
  // Note that the tab's own agent's row is followed here, the others read as they stand, so a step of another agent's turn draws none of the tab.
  const agents = useTaskAgentsFor(
    agentsSource,
    tab.kind === STRIP_TAB_KIND.AGENT ? tab.agent : undefined,
  );

  // The task's workspace, which a draft's models are offered by.
  const taskId = "rows" in agentsSource ? agentsSource.rows.taskId : undefined;
  const workspaceId = useTaskListRow(useTaskListCollections().tasks, taskId)?.workspaceId;

  switch (tab.kind) {
    case STRIP_TAB_KIND.DRAFT:
      // The tab stands for a draft the task no longer holds only until the
      // column moves back to the task, a render away, so it draws nothing meanwhile.
      return agents.draft?.id === tab.draft ? (
        <DraftAgentTab
          key={tab.draft}
          draft={agents.draft}
          control={agents}
          cards={cards.call}
          workspaceId={workspaceId}
        />
      ) : (
        <AgentTabFrame>{null}</AgentTabFrame>
      );
    case STRIP_TAB_KIND.AGENT: {
      const agentId = tab.agent;

      // A Start still making its agent stands in the tab's placeholder, its log saying it starts, its key being no agent's to read.
      if (agents.start.pending?.key === agentId) {
        return <AgentTabSkeleton key={agentId} />;
      }

      // The tab follows its agent's transcript by the id alone, so a task opened
      // on an agent reads it beside the task's list of agents rather than after
      // it; what needs the agent itself waits for the list in the tab's shape.
      // Note that the tab stands for an agent the list no longer holds only until
      // the column moves back to the task, a render away; an archived agent's
      // stands while it is opened.
      const agent =
        agents.agents?.find((each) => each.id === agentId) ??
        agents.archived?.find((each) => each.id === agentId);

      return (
        <ForkProvider
          key={agentId}
          value={
            agent === undefined
              ? undefined
              : agentForkDoors({
                  agent,
                  control: agents,
                  onFork,
                  onContinue,
                  onSuggest,
                  cards: cards.agent(agentId),
                  onOpenTarget,
                })
          }
        >
          {chat && agent !== undefined ? (
            // Note that the caller asks for the chat, never the agent's kind, so a Manager's page's Agent tab draws its transcript as any agent's tab does.
            <ManagerChatTab
              agent={agent}
              control={agents}
              shown={shown}
              onOpenTarget={onOpenTarget}
              cards={cards.agent(agentId)}
              threads={threads}
            />
          ) : (
            <AgentTab
              agentId={agentId}
              agent={agent}
              control={agents}
              shown={shown}
              onOpenSubagent={(callId, task, status) =>
                onOpenDelegation(agentId, callId, task, status)
              }
              onOpenPullRequest={onOpenPullRequest}
              onOpenTarget={onOpenTarget}
              cards={cards.agent(agentId)}
              onHeld={views.onAgentHeld}
              threads={threads}
            />
          )}
        </ForkProvider>
      );
    }

    default:
      return absurd(tab);
  }
}

/**
 * One agent's pane: what an agent's or the draft's tab shows
 * (`MainTabContent`), at the document's reading width (`.desktop-agent`).
 * The task column draws it for the tab it shows, as the panel of that tab.
 *
 * A memo boundary: the task's page drawn again over the same agent and the
 * same doors, as its column's focus and its side panel's width draw it,
 * leaves the agent's transcript as it was.
 */
export const AgentPane = memo(function AgentPane({
  label,
  tabbed,
  hidden = false,
  ...content
}: Omit<Parameters<typeof MainTabContent>[0], "tab"> & {
  /** The agent's or the draft's tab whose pane it is; Overview's is the task's page's own. */
  tab: Exclude<MainTab, typeof MAIN_TAB.OVERVIEW>;
  /** What the pane is called to a reader: the agent's tab's name. */
  label: string | undefined;
  /** Whether the pane is the panel of a tab in a strip, as the task column's is. */
  tabbed: boolean;
  /** Whether the agent's threads stand in its place (`agent-threads.tsx`), which keeps it drawn beneath, hidden, so going back finds the transcript where it was. */
  hidden?: boolean | undefined;
}): React.JSX.Element {
  return (
    <Fill
      as={FILL_ELEMENT.SECTION}
      className="desktop-agent"
      role={tabbed ? "tabpanel" : undefined}
      aria-label={label}
      hidden={hidden}
      data-popover-room=""
    >
      <MainTabContent {...content} />
    </Fill>
  );
});
