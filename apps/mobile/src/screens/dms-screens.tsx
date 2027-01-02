import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_LANDING, PRODUCT_SURFACE } from "@repo/features/analytics";
import { iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LIST_SHOWS, type ListShows, listShows } from "@repo/features/list-read-model";
import { isPendingManager } from "@repo/features/pending-managers-model";
import {
  managerDrawnOpen,
  OTHER_AGENTS_FOLD,
  type RevealsHeld,
  SIDEBAR_AGENT_HEAD,
  type SidebarAgentList,
  sidebarExpandState,
  withRevealsHeld,
} from "@repo/features/sidebar-agents-model";
import type { TaskSection } from "@repo/features/task-section-wire";
import { NEW_SECTION, SECTION_ICON_ACT } from "@repo/features/task-sections-model";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { MANAGER_SORT, MANAGER_SORT_WORDS } from "@repo/features/workspace-managers-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, taskListStanding } from "@repo/host/held-read";
import {
  AgentTree,
  type AgentTreeGroup,
  type AgentTreeNest,
  type AgentTreeTop,
  agentTreeSections,
  askForName,
  askForWords,
  type BarMenu,
  BUTTON_LOOK,
  EmptyState,
  FabricRowList,
  GLYPH,
  glyphIcon,
  HomeTiles,
  HomeUsageStrip,
  LIST_LOOK,
  type LongPressGroup,
  NoSelection,
  ROW_ACTION_TONE,
  type RowAction,
  type RowSubmenu,
  type SectionOptions,
  sectionEmoji,
  sectionGlyph,
  sectionGlyphColor,
  TRY_AGAIN_WORDS,
  WORDS_KIND,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams, usePathname, useRouter } from "expo-router";
import {
  memo,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AgentListContext,
  type DmsShown,
  useAgentListHeld,
  useDms,
  useDmsNow,
  useDmsOf,
  useHoldShownBeside,
  useShownBeside,
} from "../agents/use-dms.js";
import { AppReadyCount } from "../app-ready.js";
import { useAppState } from "../host/use-app-state.js";
import { NEW_MANAGER_ROUTE } from "../inbox/proposal-edit-route.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useKeptWorkspaceName } from "../kept-workspace-name.js";
import { SwitcherBarLead, useAccountBarItem, useRailSwitcher } from "../settings-button.js";
import { useAppSidebar } from "../sidebar-shown.js";
import { TabColumns, useListOverEmptyPage } from "../split-columns.js";
import {
  SPLIT_TAB,
  type UseSplitSelectionResult,
  useShownAgent,
  useSplitSelection,
} from "../split-route.js";
import { StackBarLead } from "../stack-column-bar.js";
import { LANDING_PARAM } from "../stack-router.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { useOnOwnTab, useOwnTab } from "../tab-route.js";
import { type SectionIconAsk, useSectionIconAsk } from "../tasks/section-icon-ask.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useHomeRail } from "../tasks/use-home-rail.js";
import { type TaskPlacing, useTaskPlacing } from "../tasks/use-tasks.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { AgentConversationPage } from "./agent-screens.js";
import { useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { type AgentAsking, AgentListRow, useAgentRowAsk } from "./task-screens.js";

const AGENTS_WORDS = {
  TITLE: IOS_PLACE_WORDS.HOME,
  NEW_MANAGER: "New manager",
  VIEW_OPTIONS: "View options",
  SORT_BY: "Sort by",
  EXPAND_ALL: "Expand all",
  COLLAPSE_ALL: "Collapse all",
  RENAME: "Rename",
  RENAME_SECTION: "Rename section",
  DELETE_SECTION: "Delete section",
  CREATE_SECTION: "Create section",
  NONE: "No conversations yet",
  NONE_HINT: "Your Chief of Staff, your Managers, and the agents working for you stand here.",
  READING: loadingWords("your conversations"),
  UNREAD: readFailedWords("your conversations"),
  NO_SELECTION: "No agent selected",
} as const;

function homeTitle(workspaceName: string | undefined): string {
  const name = workspaceName?.trim();

  return name !== undefined && name.length > 0 ? name : AGENTS_WORDS.TITLE;
}

const GROUP_KEY = {
  CHIEF: "chief-of-staff",
  PINNED: "pinned",
  MANAGERS: "managers",
} as const;

const NO_AGENTS: readonly ListedAgent[] = [];

type HeadActs = {
  readonly newManager: RowAction;
  readonly newSection: RowAction | undefined;
  readonly sortBy: RowSubmenu;
};

function newSectionAct({ newSection }: Pick<TaskPlacing, "newSection">): RowAction | undefined {
  if (newSection === undefined) return undefined;

  return {
    label: NEW_SECTION,
    symbol: GLYPH.ADD_SECTION,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: () =>
      askForWords({
        title: NEW_SECTION,
        kind: WORDS_KIND.NAME,
        acts: [{ label: AGENTS_WORDS.CREATE_SECTION, onWords: (title) => newSection(title) }],
      }),
  };
}

function useNewManagerAct(): RowAction {
  const router = useRouter();

  return useMemo(
    () => ({
      label: AGENTS_WORDS.NEW_MANAGER,
      symbol: GLYPH.ADD,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => router.push(NEW_MANAGER_ROUTE),
    }),
    [router],
  );
}

function useAgentListActs(dms: DmsShown, placing: TaskPlacing): HeadActs {
  const newManager = useNewManagerAct();
  const { sort, onSort } = dms.sorting;
  const { newSection } = placing;

  return useMemo(
    () => ({
      newManager,
      newSection: newSectionAct({ newSection }),
      sortBy: {
        label: AGENTS_WORDS.SORT_BY,
        symbol: GLYPH.OPTIONS,
        choices: Object.values(MANAGER_SORT).map((each) => ({
          label: MANAGER_SORT_WORDS[each],
          on: sort === each,
          onPress: () => onSort(each),
        })),
      },
    }),
    [newManager, newSection, sort, onSort],
  );
}

function sectionMenu(
  section: TaskSection,
  placing: TaskPlacing,
  askIcon: SectionIconAsk | undefined,
): readonly LongPressGroup[] {
  return [
    [
      {
        label: AGENTS_WORDS.RENAME,
        symbol: GLYPH.RENAME,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () =>
          askForName({
            title: AGENTS_WORDS.RENAME_SECTION,
            act: AGENTS_WORDS.RENAME,
            name: section.title,
            onName: (title) => placing.renameSection(section, title),
          }),
      },
      ...(askIcon === undefined
        ? []
        : [
            {
              label: section.icon === undefined ? SECTION_ICON_ACT.ADD : SECTION_ICON_ACT.CHANGE,
              symbol: GLYPH.CHANGE_ICON,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => askIcon(section.icon, (icon) => placing.setSectionIcon(section, icon)),
            },
          ]),
    ],
    [
      {
        label: AGENTS_WORDS.DELETE_SECTION,
        symbol: GLYPH.DELETE,
        tone: ROW_ACTION_TONE.DESTRUCTIVE,
        onPress: () => placing.deleteSection(section),
      },
    ],
  ];
}

type RevealHold = {
  readonly shown: string | undefined;
  readonly held: RevealsHeld | undefined;
  readonly onHold: (managerIds: readonly string[]) => void;
};

function drawnOpen(managerId: string, list: SidebarAgentList, dms: DmsShown, reveal: RevealHold) {
  return managerDrawnOpen({
    managerId,
    stored: dms.folds.managerOpen(managerId),
    nested: list.byManager.get(managerId) ?? NO_AGENTS,
    shown: reveal.shown,
    held: reveal.held,
  });
}

function foldAllActs(
  dms: DmsShown,
  list: SidebarAgentList,
  reveal: RevealHold,
): readonly RowAction[] {
  const { folds } = dms;

  const { holding, everyOpen, noneOpen } = sidebarExpandState(list.byManager, (managerId) =>
    drawnOpen(managerId, list, dms, reveal),
  );

  return [
    {
      label: AGENTS_WORDS.EXPAND_ALL,
      symbol: GLYPH.EXPAND,
      tone: ROW_ACTION_TONE.NEUTRAL,
      disabled: everyOpen,
      onPress: () => folds.onOpenManagers(holding, true),
    },
    {
      label: AGENTS_WORDS.COLLAPSE_ALL,
      symbol: GLYPH.COLLAPSE,
      tone: ROW_ACTION_TONE.NEUTRAL,
      disabled: noneOpen,
      onPress: () => {
        folds.onOpenManagers(holding, false);
        reveal.onHold(holding);
      },
    },
  ];
}

type ViewOptionsOf<Options> = (
  dms: DmsShown,
  list: SidebarAgentList,
  acts: HeadActs,
  reveal: RevealHold,
) => Options;

function sidebarViewOptions(
  dms: DmsShown,
  list: SidebarAgentList,
  acts: HeadActs,
  reveal: RevealHold,
): BarMenu {
  const { label, symbol, choices } = acts.sortBy;
  const { newSection } = acts;

  return {
    label: AGENTS_WORDS.VIEW_OPTIONS,
    symbol: GLYPH.OPTIONS,
    choices: [],
    actions: [],
    submenus: [{ label, symbol, choices, actions: [] }],
    groups: [
      { items: foldAllActs(dms, list, reveal) },
      ...(newSection === undefined ? [] : [{ items: [newSection] }]),
    ],
  };
}

function listViewOptions(
  dms: DmsShown,
  list: SidebarAgentList,
  acts: HeadActs,
  reveal: RevealHold,
): SectionOptions {
  return {
    label: AGENTS_WORDS.VIEW_OPTIONS,
    symbol: GLYPH.OPTIONS,
    groups: [
      [acts.sortBy],
      foldAllActs(dms, list, reveal),
      ...(acts.newSection === undefined ? [] : [[acts.newSection]]),
    ],
  };
}

function topOf(
  agent: ListedAgent,
  list: SidebarAgentList,
  dms: DmsShown,
  reveal: RevealHold,
): AgentTreeTop<ListedAgent> {
  const { folds } = dms;
  const nested = list.byManager.get(agent.id) ?? NO_AGENTS;

  return {
    agent,
    nested: nested.map((each) => topOf(each, list, dms, reveal)),
    open: drawnOpen(agent.id, list, dms, reveal),
    onOpenChange: (open) => {
      folds.onManagerOpen(agent.id, open);

      if (!open) reveal.onHold([agent.id]);
    },
  };
}

function agentGroups<Options>(
  dms: DmsShown,
  list: SidebarAgentList,
  placing: TaskPlacing,
  askIcon: SectionIconAsk | undefined,
  acts: HeadActs,
  reveal: RevealHold,
  viewOptions: ViewOptionsOf<Options>,
): readonly AgentTreeGroup<ListedAgent, Options>[] {
  const { folds } = dms;
  const { label, onPress } = acts.newManager;
  const act = { label, symbol: GLYPH.ADD, onPress };

  const tops = (agents: readonly ListedAgent[]) =>
    agents.map((agent) => topOf(agent, list, dms, reveal));

  const pinned: readonly AgentTreeGroup<ListedAgent, Options>[] =
    list.pinned.length === 0
      ? []
      : [
          {
            key: GROUP_KEY.PINNED,
            title: SIDEBAR_AGENT_HEAD.PINNED,
            glyph: GLYPH.PIN,
            folded: folds.pinned,
            onFold: folds.onPinned,
            tops: tops(list.pinned),
          },
        ];

  const chief: readonly AgentTreeGroup<ListedAgent, Options>[] =
    list.chief === undefined
      ? []
      : [
          {
            key: GROUP_KEY.CHIEF,
            folded: false,
            onFold: () => undefined,
            tops: tops([list.chief]),
          },
        ];

  const sections = list.sections.map(
    ({ section, agents }): AgentTreeGroup<ListedAgent, Options> => ({
      key: section.id,
      title: section.title,
      glyph: sectionGlyph(section.icon),
      glyphColor: sectionGlyphColor(section.icon),
      emoji: sectionEmoji(section.icon),
      folded: folds.section(section.id),
      onFold: (folded) => folds.onSection(section.id, folded),
      menu: sectionMenu(section, placing, askIcon),
      tops: tops(agents),
    }),
  );

  const managers: AgentTreeGroup<ListedAgent, Options> = {
    key: GROUP_KEY.MANAGERS,
    title: SIDEBAR_AGENT_HEAD.MANAGERS,
    glyph: GLYPH.MANAGER,
    folded: folds.managers,
    onFold: folds.onManagers,
    options: viewOptions(dms, list, acts, reveal),
    add: { label, acts: [act] },
    menu: [
      [acts.newManager],
      [
        {
          label: AGENTS_WORDS.VIEW_OPTIONS,
          symbol: GLYPH.OPTIONS,
          choices: [],
          submenus: [acts.sortBy],
          actions: acts.newSection === undefined ? [] : [acts.newSection],
        },
      ],
    ],
    tops: tops(list.managers),
    act,
  };

  const other: readonly AgentTreeGroup<ListedAgent, Options>[] =
    list.other.length === 0
      ? []
      : [
          {
            key: OTHER_AGENTS_FOLD,
            title: SIDEBAR_AGENT_HEAD.OTHER_AGENTS,
            glyph: GLYPH.AGENT,
            folded: folds.group(OTHER_AGENTS_FOLD),
            onFold: (folded) => folds.onGroup(OTHER_AGENTS_FOLD, folded),
            tops: tops(list.other),
          },
        ];

  return [...pinned, ...chief, managers, ...sections, ...other];
}

function useAgentTree<Options>(viewOptions: ViewOptionsOf<Options>) {
  const dms = useDms();
  const placing = useTaskPlacing(dms.workspaceId);
  const acts = useAgentListActs(dms, placing);
  const asking: AgentAsking = useAgentRowAsk();
  const askIcon = useSectionIconAsk();
  const { list } = dms;
  const shown = useShownBeside();
  const unread = useMemo(() => dms.unreadBeside(shown), [dms, shown]);
  const [held, setHeld] = useState<RevealsHeld | undefined>(undefined);

  useEffect(() => {
    if (held !== undefined && held.shown !== shown) setHeld(undefined);
  }, [held, shown]);

  const reveal: RevealHold = {
    shown,
    held,
    onHold: (managerIds) => setHeld((was) => withRevealsHeld(was, shown, managerIds)),
  };

  return {
    groups: agentGroups(dms, list, placing, askIcon, acts, reveal, viewOptions),
    keyOf: (agent: ListedAgent) => agent.id,
    row: (agent: ListedAgent, nest: AgentTreeNest) => (
      <AgentListRow
        nest={nest}
        line={{
          agent,
          unread: unread(agent),
          needsYou: dms.needsYou(agent.id),
        }}
        asking={asking}
      />
    ),
  };
}

export const AgentListSections = memo(function AgentListSections() {
  return <AgentTree {...useAgentTree(sidebarViewOptions)} />;
});

function agentsEmpty(
  shows: ListShows,
  newManager: RowAction,
  onRefresh: () => Promise<void>,
): ReactElement | undefined {
  if (shows === LIST_SHOWS.ROWS) return undefined;

  if (shows === LIST_SHOWS.READING)
    return <EmptyState title={AGENTS_WORDS.READING} symbol={GLYPH.DMS} loading />;

  if (shows === LIST_SHOWS.FAILED)
    return (
      <EmptyState
        title={AGENTS_WORDS.UNREAD}
        symbol={GLYPH.DMS}
        readFailed
        action={{
          label: TRY_AGAIN_WORDS,
          onPress: () => {
            void onRefresh();
          },
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );

  return (
    <EmptyState
      title={AGENTS_WORDS.NONE}
      symbol={GLYPH.DMS}
      description={AGENTS_WORDS.NONE_HINT}
      action={{
        label: newManager.label,
        onPress: newManager.onPress,
        look: BUTTON_LOOK.BORDERED,
      }}
    />
  );
}

const selectListKept = (state: AppStateSnapshot) =>
  state.tasks.listKept === true || taskListStanding(state.tasks) === HELD_STANDING.KEPT;

function AgentsListReady({ shows }: { readonly shows: ListShows }) {
  const kept = useAppState(selectListKept) ?? false;

  return (
    <AppReadyCount
      shown={shows === LIST_SHOWS.ROWS || shows === LIST_SHOWS.EMPTY}
      landing={PRODUCT_LANDING.HOME}
      rowsKept={kept}
      failed={shows === LIST_SHOWS.FAILED}
    />
  );
}

const HomeLead = memo(function HomeLead() {
  const workspaceId = useTasksWorkspace()?.id;
  const { tiles, usage } = useHomeRail(workspaceId);

  return (
    <>
      {usage === undefined ? null : <HomeUsageStrip {...usage} />}
      <HomeTiles tiles={tiles} />
    </>
  );
});

function DmsRows() {
  const shows = useDmsOf((dms) => listShows(dms.drawn.length > 0, dms.read));
  const newManager = useNewManagerAct();
  const dmsNow = useDmsNow();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const sections = agentTreeSections(useAgentTree(listViewOptions));
  const { refreshTasks } = useInboxActs();
  useTabDrawnCount(PRODUCT_SURFACE.HOME, shows === LIST_SHOWS.ROWS);

  return (
    <>
      <AgentsListReady shows={shows} />
      <FabricRowList
        look={LIST_LOOK.PLAIN}
        lead={<HomeLead />}
        onSelect={(id) => {
          if (dmsNow().drawn.some((agent) => agent.id === id && isPendingManager(agent))) return;
          router.push(onOwnTab(iosAgentRoute(id)));
        }}
        onRefresh={refreshTasks}
        empty={agentsEmpty(shows, newManager, refreshTasks)}
      >
        {shows === LIST_SHOWS.ROWS ? sections : null}
      </FabricRowList>
    </>
  );
}

const HomeBar = memo(function HomeBar() {
  const router = useRouter();
  const own = useOwnTab();
  const account = useAccountBarItem();
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const title = homeTitle(useKeptWorkspaceName(switcher?.chosen.name));
  const barOptions = useMemo(() => ({ title, headerTitle: "" }), [title]);

  const trailing = useMemo(
    () => [
      railSwitcher,
      <Stack.Toolbar.Button
        key={IOS_PLACE_WORDS.SEARCH}
        accessibilityLabel={IOS_PLACE_WORDS.SEARCH}
        onPress={() => router.push(own === undefined ? "/search" : `/(${own})/search`)}
      >
        <Stack.Toolbar.Label>{IOS_PLACE_WORDS.SEARCH}</Stack.Toolbar.Label>
        <Stack.Toolbar.Icon {...glyphIcon(GLYPH.SEARCH)} />
      </Stack.Toolbar.Button>,
      account,
    ],
    [railSwitcher, router, own, account],
  );

  return (
    <>
      <Stack.Screen options={barOptions} />
      <SwitcherBarLead switcher={switcher} />
      <Stack.Toolbar placement="right">{trailing}</Stack.Toolbar>
    </>
  );
});

function DmsStackScreen() {
  return (
    <>
      <HomeBar />
      <DmsRows />
    </>
  );
}

function DmsPageScreen({ selection }: { readonly selection: UseSplitSelectionResult }) {
  const { selected, unselect } = selection;

  const {
    id,
    message,
    [LANDING_PARAM]: landing,
  } = useLocalSearchParams<{ id?: string; message?: string; [LANDING_PARAM]?: string }>();

  return selected === undefined ? (
    <NoAgentPage />
  ) : (
    <PickedAgentPage
      key={selected}
      id={selected}
      message={id === selected ? message : undefined}
      landing={landing}
      onLeaveRoot={() => unselect(selected)}
    />
  );
}

function useLeaveOnArchive(id: string, onLeave: () => void): void {
  const agent = useAgentRow(id);
  const archived = agent !== undefined && agent.archivedAt !== undefined;
  const standing = agent !== undefined && agent.archivedAt === undefined;
  const stood = useRef(standing);

  useEffect(() => {
    if (archived && stood.current) onLeave();
    stood.current = standing;
  }, [archived, standing, onLeave]);
}

function PickedAgentPage({
  id,
  message,
  landing,
  onLeaveRoot,
}: {
  readonly id: string;
  readonly message: string | undefined;
  readonly landing: string | undefined;
  readonly onLeaveRoot: () => void;
}) {
  const lead = useDetailColumnBar(undefined).lead ?? [];
  useLeaveOnArchive(id, onLeaveRoot);

  return (
    <>
      <StackBarLead lead={lead} />
      <AgentConversationPage
        id={id}
        message={message}
        landing={landing}
        onLeaveRoot={onLeaveRoot}
      />
    </>
  );
}

function NoAgentPage() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();

  useListOverEmptyPage(iosRouteAgent(usePathname()) === undefined);

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={<NoSelection title={AGENTS_WORDS.NO_SELECTION} />}
      detailBar={detailBar}
    />
  );
}

export function DmsListScreen() {
  const selection = useSplitSelection(SPLIT_TAB.AGENTS);

  return useAppSidebar() ? <DmsPageScreen selection={selection} /> : <DmsStackScreen />;
}

function ShownBesideKeeper() {
  const shown = useShownAgent();
  useHoldShownBeside(useAppSidebar() ? shown : undefined);

  return null;
}

export function AgentListProvider({ children }: { readonly children: ReactNode }) {
  const held = useAgentListHeld();

  return (
    <AgentListContext value={held}>
      <ShownBesideKeeper />
      {children}
    </AgentListContext>
  );
}
