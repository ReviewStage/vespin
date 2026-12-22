import type { AgentFork } from "@repo/features/agent-fork-model";
import {
  AGENT_BOUNDS,
  AGENT_STATUS,
  type AgentStatus,
  type AgentSummary,
  type MessageAttachment,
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
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  Toolbar,
  type ToolbarPlace,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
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
import { useSelector } from "@tanstack/react-store";
import { absurd } from "effect";
import { memo, useEffect, useMemo, useRef } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { useDraftedAgents } from "../composer-drafts.js";
import { useLinkItems } from "../copy-link-item.js";
import { leftMark } from "../draft-mark.js";
import { useShownWhileKept } from "../kept-pool.js";
import { useMachineAsks } from "../machine-asks.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentName } from "../tasks/agent-model.js";
import { agentCardReading } from "../tasks/agent-ref.js";
import { AgentTabCard } from "../tasks/agent-tab-card.js";
import { AgentTabFrame } from "../tasks/agent-tab-frame.js";
import { AgentTabSkeleton } from "../tasks/agent-tab-skeleton.js";
import { AgentCallButton, ListedAgentCallButton } from "../tasks/agent-talk.js";
import { ComposerPoolProvider } from "../tasks/composer-field.js";
import { DraftAgentTab } from "../tasks/draft-agent-tab.js";
import { useFailedAgents } from "../tasks/failed-lines.js";
import { agentForkDoors, ForkProvider } from "../tasks/fork-action.js";
import { RunActionsButton, runSubmenu, useRunActions } from "../tasks/run-actions-button.js";
import { stripTabTitle, UNREAD_TAB_NAMES } from "../tasks/strip-tab-kinds.js";
import { agentEndMark, TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { isOverviewTab, type MAIN_TAB } from "../tasks/task-tab-model.js";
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
import {
  AGENT_TAB,
  agentTabLoaded,
  MANAGER_CHAT_TAB,
  managerChatLoaded,
} from "./pages-on-demand.js";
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

const NEW_AGENT_STARTING = "Starting…";

const INBOX_ROW = "inbox";

function RenamableTab({
  look,
  doors,
  rename,
  field,
  onShown,
}: {
  look: TabLook;
  doors: TabDoors;
  rename: InlineRename | undefined;
  field?: { label: string; maxLength: number } | undefined;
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

export function AgentMenuTab({
  agent,
  agents,
  look,
  doors,
  surfaceOpen,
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
  surfaceOpen: boolean;
  keys: boolean;
  terminals: Pick<AgentTerminalDoors, "onOpenLocal">;
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  onShown: ((shown: ShownTab | undefined) => void) | undefined;
  run?: MenuSubmenu | undefined;
}): React.JSX.Element {
  const actions = useAgentActions(agent, agents, {
    label: look.label,
    shown: surfaceOpen,
    terminals,
    onOpenBrowser,
    run,
    onDeleted: doors.onClose,
  });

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

interface DrawnTab {
  tab: MainTab;
  look: TabLook | undefined;
  close: (() => void) | undefined;
  agentId?: string | undefined;
}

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

  const { standing, archived } = agentIdsOf(agents);

  const open = [...(standing ?? []), ...(archived ?? [])].filter((agentId) =>
    main.openAgents?.includes(agentId),
  );

  const own = open.map((agentId) => {
    const tab = agentTab(agentId);

    return { tab, agentId, look: undefined, close: () => main.onClose(tab) };
  });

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

interface StripAgentTabProps {
  agentId: string;
  taskId: string;
  held: HeldTranscripts;
  chosen: boolean;
  unread: boolean;
  waits: number;
  failed: boolean;
  drafted: boolean;
  pinned: boolean;
  others: boolean;
  surfaceOpen: boolean;
  keys: boolean;
  phone: boolean;
  onChoose: (tab: MainTab) => void;
  onCloseTab: (tab: MainTab) => void;
  onCloseOthers: (tab: MainTab) => void;
  onPin: (agentId: string, pinned: boolean) => void;
  onOpenLocal?: ((agentId: string) => void) | undefined;
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
}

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
    tab.surfaceOpen,
    runAgent === undefined || onShowShell === undefined
      ? undefined
      : (terminal) => onShowShell(runAgent.id, terminal),
  );

  return <AgentMenuTab {...tab} run={tab.doors.chosen ? runSubmenu(run) : undefined} />;
}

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
  surfaceOpen,
  keys,
  phone,
  onChoose,
  onCloseTab,
  onCloseOthers,
  onPin,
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
          endMark:
            (waits === 0 ? undefined : <WaitingCount count={waits} />) ??
            agentEndMark(agent, false) ??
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

  useTabLook(LOOK_STRIP.COLUMN, taskId, tab, look);

  if (agent === undefined || look === undefined) return null;

  const doors: TabDoors = {
    chosen,
    subject: shortcutSubject(SHORTCUT_SUBJECT.TAB, tabKey(tab)),
    onClose: () => onCloseTab(tab),
    onCloseOthers: others ? () => onCloseOthers(tab) : undefined,
    pin:
      agent.archivedAt !== undefined
        ? undefined
        : { pinned, onToggle: () => onPin(agentId, !pinned), agent: true },
    links: linkItemsOf({ kind: LINK_DESTINATION.AGENT, agentId }),
  };

  const drawn = {
    agent,
    agents,
    look,
    doors,
    surfaceOpen,
    keys,
    terminals: { onOpenLocal },
    onOpenBrowser,
    onShown,
  };

  return phone ? (
    <PhoneAgentMenuTab {...drawn} onShowShell={onShowShell} />
  ) : (
    <AgentMenuTab {...drawn} />
  );
});

function StripAgentTab({
  agents,
  ...rest
}: StripAgentTabProps & { agents: AgentsSource }): React.JSX.Element {
  return <HeldStripAgentTab {...useSteadyDoors(rest)} agents={agents} />;
}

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

export function TabCallButton({
  tab,
  agents: agentsSource,
  views,
}: {
  tab: MainTab | undefined;
  agents: AgentsSource;
  views: TabViews;
}): React.JSX.Element | null {
  const standing = tab === undefined || isOverviewTab(tab) ? undefined : tab;
  const agentId = standing?.kind === STRIP_TAB_KIND.AGENT ? standing.agent : undefined;
  const agents = useTaskAgentsFor(agentsSource, agentId);
  const agent = useTaskAgent(agentsSource, agentId);
  const draftTalk = useSelector(views.draftTalk);

  if (standing?.kind === STRIP_TAB_KIND.DRAFT) {
    return draftTalk === undefined ? null : <AgentCallButton into={draftTalk} />;
  }

  return agent === undefined ? null : <ListedAgentCallButton agent={agent} control={agents} />;
}

function inboxEntry(waiting: number, onPick: () => void): AddEntry {
  return {
    row: { id: INBOX_ROW, ...tabLook({ kind: TAB_KIND.INBOX }) },
    endMark: waiting === 0 ? undefined : <WaitingCount count={waiting} />,
    onPick,
  };
}

export function inboxEntries(
  agents: AgentsControl,
  waiting: number,
  onPick: () => void,
): AddEntry[] {
  if ((agents.heldIds?.length ?? 0) === 0 && waiting === 0) return [];

  return [inboxEntry(waiting, onPick)];
}

export function newAgentStarts(
  main: MainTabsControl,
  agents: Pick<AgentsControl, "start" | "onNewDraft">,
): MenuAction[] {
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

export function showAgentsColumn(
  main: MainTabsControl,
  agents: Pick<AgentsControl, "start" | "onNewDraft">,
  onChoose: (tab: MainTab) => void,
): void {
  if (main.returnTab !== undefined) {
    onChoose(main.returnTab);

    return;
  }

  const [start] = newAgentStarts(main, agents);

  if (start !== undefined && start.disabled !== true) start.onSelect();
}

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
    <Tooltip label={start.detail ?? start.label} command={APP_COMMAND.NEW_TAB} fixedCopy>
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

function MainTabsRow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="main-tabs @container flex items-center gap-list-gap">{children}</div>;
}

const DETAILS_WORDS = { HINT: "Task details" } as const;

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
  trail?: readonly ToolbarPlace[] | undefined;
  detail?: React.ReactNode;
  tag?: React.ReactNode;
  task: Pick<TaskSummary, "id" | "name" | "status"> | undefined;
  details: { readonly shown: boolean; readonly onToggle: () => void } | undefined;
  descriptionMenu: DocumentMenu | undefined;
  rename?: Pick<InlineRename, "editing" | "asked" | "end"> | undefined;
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
        lead={details === undefined ? look?.icon : undefined}
        title={renaming ? (rename.asked ?? task.name) : <ReplayPrivate>{task?.name}</ReplayPrivate>}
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

export function MainTabBars({
  task,
  main,
  agents,
  unread,
  views,
  pins,
  keys,
  shown,
  onOpenLocal,
  onOpenBrowser,
  onShowShell,
  onShown,
  onOpenAgent,
  waiting,
}: {
  task: Pick<TaskSummary, "id">;
  main: MainTabsControl;
  agents: AgentsSource;
  unread: readonly StripTab[];
  views: TabViews;
  pins: {
    pinned: (agentId: string) => boolean;
    onPin: (agentId: string, pinned: boolean) => void;
  };
  keys: boolean;
  shown: boolean;
  onOpenLocal?: ((agentId: string) => void) | undefined;
  onOpenBrowser?: ((agentId: string) => void) | undefined;
  onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
  onOpenAgent: (agentId: string) => void;
  waiting?: ReadonlyMap<string, readonly unknown[]> | undefined;
}): React.JSX.Element {
  const drafted = useDraftedAgents();
  const failed = useFailedAgents();

  const asked = machineAsksByAgent(useMachineAsks());

  const strip = inTaskOrder(agentTabs({ main, agents, unread }), main.tabs, (entry) => entry.tab);

  useStripLooks(LOOK_STRIP.COLUMN, task.id, strip);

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
  useShortcutTarget(chosen === undefined ? undefined : tabSubject(chosen), CHOSEN_TAB_KEYS);
  const answering = keys && shown;
  const surfaceOpen = useShownWhileKept(shown);
  useAppCommand(APP_COMMAND.CLOSE_TAB, answering ? chosen?.close : undefined);
  useAppCommand(
    APP_COMMAND.CLOSE_OTHER_TABS,
    answering && chosen !== undefined ? closeOthersOf(chosen) : undefined,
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
                  surfaceOpen={surfaceOpen}
                  keys={keys && surfaceOpen}
                  phone={phone}
                  onChoose={main.onChoose}
                  onCloseTab={(tab) => entryOf(tab)?.close?.()}
                  onCloseOthers={(tab) => {
                    const at = entryOf(tab);

                    if (at !== undefined) closeOthersOf(at)?.();
                  }}
                  onPin={pins.onPin}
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
            answers={answering}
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
          {phone ? null : <TabCallButton tab={main.tab} agents={agents} views={views} />}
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

export function mainTabLabel(tab: MainTab, named: string | undefined): string | undefined {
  return stripTabTitle(tab, { ...UNREAD_TAB_NAMES, agent: () => named });
}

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
  threads,
  chat = false,
  readOnly = false,
}: {
  tab: Exclude<MainTab, typeof MAIN_TAB.OVERVIEW>;
  agents: AgentsSource;
  shown: boolean;
  views: TabViews;
  onOpenDelegation: (agentId: string, callId: string, task: string, status: AgentStatus) => void;
  onOpenPullRequest?: ((pullRequest: NumberedAddress) => void) | undefined;
  onOpenTarget: (target: ToolTarget) => void;
  cards: TaskCards;
  onFork?: ((fork: AgentFork) => void) | undefined;
  onContinue?:
    | ((agentId: string, words: string, attachments: readonly MessageAttachment[]) => void)
    | undefined;
  threads?: AgentThreads | undefined;
  chat?: boolean | undefined;
  readOnly?: boolean | undefined;
}): React.JSX.Element {
  const agents = useTaskAgentsFor(
    agentsSource,
    tab.kind === STRIP_TAB_KIND.AGENT ? tab.agent : undefined,
  );

  const taskId = "rows" in agentsSource ? agentsSource.rows.taskId : undefined;
  const workspaceId = useTaskListRow(useTaskListCollections().tasks, taskId)?.workspaceId;

  switch (tab.kind) {
    case STRIP_TAB_KIND.DRAFT:
      return agents.draft?.id === tab.draft ? (
        <DraftAgentTab
          key={tab.draft}
          draft={agents.draft}
          control={agents}
          cards={cards.call}
          workspaceId={workspaceId}
          talkDoor={views.draftTalk}
        />
      ) : (
        <AgentTabFrame>{null}</AgentTabFrame>
      );
    case STRIP_TAB_KIND.AGENT: {
      const agentId = tab.agent;

      if (agents.start.pending?.key === agentId) {
        return <AgentTabSkeleton key={agentId} />;
      }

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
                  cards: cards.agent(agentId),
                  onOpenTarget,
                })
          }
        >
          <LazyBoundary
            fallback={<AgentTabSkeleton chat={chat && agent !== undefined} reading />}
            loaded={chat && agent !== undefined ? managerChatLoaded : agentTabLoaded}
            landedFailure={LANDED_FAILURE.PASSED_UP}
          >
            {chat && agent !== undefined ? (
              <MANAGER_CHAT_TAB
                agent={agent}
                control={agents}
                shown={shown}
                onOpenTarget={onOpenTarget}
                cards={cards.agent(agentId)}
                threads={threads}
              />
            ) : (
              <AGENT_TAB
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
                readOnly={readOnly}
              />
            )}
          </LazyBoundary>
        </ForkProvider>
      );
    }

    default:
      return absurd(tab);
  }
}

export const AgentPane = memo(function AgentPane({
  label,
  tabbed,
  hidden = false,
  ...content
}: Omit<Parameters<typeof MainTabContent>[0], "tab"> & {
  tab: Exclude<MainTab, typeof MAIN_TAB.OVERVIEW>;
  label: string | undefined;
  tabbed: boolean;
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
      <ComposerPoolProvider>
        <MainTabContent {...content} />
      </ComposerPoolProvider>
    </Fill>
  );
});
