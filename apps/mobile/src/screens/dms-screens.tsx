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
  sidebarAgentListUnread,
  sidebarAgentsDrawn,
  sidebarExpandState,
  withRevealsHeld,
} from "@repo/features/sidebar-agents-model";
import type { TaskSection } from "@repo/features/task-section-wire";
import { NEW_SECTION, SECTION_ICON_ACT } from "@repo/features/task-sections-model";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  isChiefOfStaff,
  MANAGER_SORT,
  MANAGER_SORT_WORDS,
} from "@repo/features/workspace-managers-model";
import { HELD_STANDING, taskListStanding } from "@repo/host/held-read";
import {
  AgentTree,
  type AgentTreeGroup,
  type AgentTreeTop,
  askForName,
  askForWords,
  type BarMenu,
  BUTTON_LOOK,
  CallAccessory,
  EmptyState,
  GLYPH,
  glyphIcon,
  HomeTiles,
  LIST_LOOK,
  type LongPressGroup,
  NoSelection,
  ROW_ACTION_TONE,
  type RowAction,
  RowList,
  type RowSubmenu,
  Screen,
  sectionEmoji,
  sectionGlyph,
  sectionGlyphColor,
  TRY_AGAIN_WORDS,
  WORDS_KIND,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, usePathname, useRouter } from "expo-router";
import {
  memo,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FaceAsking } from "../agents/face-ask.js";
import {
  AgentListContext,
  type DmsShown,
  useAgentListHeld,
  useDms,
  useDmsNow,
  useDmsOf,
} from "../agents/use-dms.js";
import { AppReadyCount } from "../app-ready.js";
import { HomeTurnWatch } from "../home-turn.js";
import { appStateQuery } from "../host/app-state-query.js";
import { NEW_MANAGER_ROUTE } from "../inbox/proposal-edit-route.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useKeptWorkspaceName } from "../kept-workspace-name.js";
import { TitledBarLead, useRailSwitcher } from "../settings-button.js";
import { useAppSidebar } from "../sidebar-shown.js";
import { TabColumns, useListOverEmptyPage } from "../split-columns.js";
import {
  SPLIT_TAB,
  type UseSplitSelectionResult,
  useShownAgent,
  useSplitSelection,
} from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { StackBarLead } from "../stack-column-bar.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { useOnOwnTab, useOwnTab } from "../tab-route.js";
import { type SectionIconAsk, useSectionIconAsk } from "../tasks/section-icon-ask.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { useHomeTiles } from "../tasks/use-home-tiles.js";
import { type TaskPlacing, useTaskPlacing } from "../tasks/use-tasks.js";
import { useStandingCallCard } from "../voice-call.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { AgentConversationPage } from "./agent-screens.js";
import { useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { type AgentAsking, AgentListRow, useAgentRowAsk } from "./task-screens.js";

const AGENTS_WORDS = {
  TITLE: IOS_PLACE_WORDS.HOME,
  MORE: "More",
  ADD: "Add",
  NEW_MANAGER: "New Manager",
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
  NO_UNREAD: "No unread conversations",
  SHOW: "Show",
  SHOW_ALL: "All",
  SHOW_UNREAD: "Unread only",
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

const DMS_SHOW = { ALL: "all", UNREAD: "unread" } as const;

type DmsShow = (typeof DMS_SHOW)[keyof typeof DMS_SHOW];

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

function dmsBarMenu(
  newManager: RowAction,
  show: DmsShow,
  onShow: (next: DmsShow) => void,
): BarMenu {
  return {
    label: AGENTS_WORDS.MORE,
    symbol: GLYPH.MORE,
    choices: [],
    actions: [newManager],
    submenus: [
      {
        label: AGENTS_WORDS.SHOW,
        symbol: GLYPH.FILTER,
        choices: [
          {
            label: AGENTS_WORDS.SHOW_ALL,
            on: show === DMS_SHOW.ALL,
            onPress: () => onShow(DMS_SHOW.ALL),
          },
          {
            label: AGENTS_WORDS.SHOW_UNREAD,
            on: show === DMS_SHOW.UNREAD,
            onPress: () => onShow(DMS_SHOW.UNREAD),
          },
        ],
        actions: [],
      },
    ],
  };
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
  readonly held: RevealsHeld | undefined;
  readonly onHold: (managerIds: readonly string[]) => void;
};

function drawnOpen(managerId: string, list: SidebarAgentList, dms: DmsShown, reveal: RevealHold) {
  return managerDrawnOpen({
    managerId,
    stored: dms.folds.managerOpen(managerId),
    nested: list.byManager.get(managerId) ?? NO_AGENTS,
    shown: dms.shown,
    held: reveal.held,
  });
}

function foldAllActs(
  dms: DmsShown,
  list: SidebarAgentList,
  reveal: RevealHold,
): readonly RowAction[] {
  const { folds } = dms;

  const { holding, everyOpen, noneOpen } = sidebarExpandState(
    new Map([...list.byManager].filter(([managerId]) => managerId !== list.chief?.id)),
    (managerId) => drawnOpen(managerId, list, dms, reveal),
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

function managerViewOptions(
  dms: DmsShown,
  list: SidebarAgentList,
  acts: HeadActs,
  reveal: RevealHold,
): BarMenu {
  const { label, symbol, choices } = acts.sortBy;

  return {
    label: AGENTS_WORDS.VIEW_OPTIONS,
    symbol: GLYPH.OPTIONS,
    choices: [],
    actions: [],
    submenus: [{ label, symbol, choices, actions: [] }],
    groups: [{ items: foldAllActs(dms, list, reveal) }],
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

function chiefTop(
  chief: ListedAgent,
  list: SidebarAgentList,
  dms: DmsShown,
  reveal: RevealHold,
): AgentTreeTop<ListedAgent> {
  const { folds } = dms;
  const nested = [...list.managers, ...(list.byManager.get(chief.id) ?? NO_AGENTS)];

  return {
    agent: chief,
    nested: nested.map((agent) => topOf(agent, list, dms, reveal)),
    open: managerDrawnOpen({
      managerId: chief.id,
      stored: !folds.managers,
      nested: nested.flatMap((agent) => [agent, ...(list.byManager.get(agent.id) ?? NO_AGENTS)]),
      shown: dms.shown,
      held: reveal.held,
    }),
    onOpenChange: (open) => {
      folds.onManagers(!open);

      if (!open) reveal.onHold([chief.id]);
    },
  };
}

function headActs({ newManager, newSection }: HeadActs): readonly RowAction[] {
  return [newManager, ...(newSection === undefined ? [] : [newSection])];
}

function agentGroups(
  dms: DmsShown,
  list: SidebarAgentList,
  unreadOnly: boolean,
  placing: TaskPlacing,
  askIcon: SectionIconAsk | undefined,
  acts: HeadActs,
  reveal: RevealHold,
): readonly AgentTreeGroup<ListedAgent>[] {
  const { folds } = dms;

  const tops = (agents: readonly ListedAgent[]) =>
    agents.map((agent) => topOf(agent, list, dms, reveal));

  const pinned: readonly AgentTreeGroup<ListedAgent>[] =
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

  const chief: readonly AgentTreeGroup<ListedAgent>[] =
    list.chief === undefined
      ? []
      : [
          {
            key: GROUP_KEY.CHIEF,
            folded: false,
            onFold: () => undefined,
            tops: [chiefTop(list.chief, list, dms, reveal)],
          },
        ];

  const sections = list.sections.map(
    ({ section, agents }): AgentTreeGroup<ListedAgent> => ({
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

  const managers: readonly AgentTreeGroup<ListedAgent>[] =
    list.chief !== undefined || (unreadOnly && list.managers.length === 0)
      ? []
      : [
          {
            key: GROUP_KEY.MANAGERS,
            title: SIDEBAR_AGENT_HEAD.MANAGERS,
            glyph: GLYPH.MANAGER,
            folded: folds.managers,
            onFold: folds.onManagers,
            options: managerViewOptions(dms, list, acts, reveal),
            add: {
              label: AGENTS_WORDS.ADD,
              acts: headActs(acts).map(({ label, symbol, onPress }) => ({
                label,
                symbol: symbol ?? GLYPH.ADD,
                onPress,
              })),
            },
            menu: [
              headActs(acts),
              [
                {
                  label: AGENTS_WORDS.VIEW_OPTIONS,
                  symbol: GLYPH.OPTIONS,
                  choices: [],
                  submenus: [acts.sortBy],
                },
              ],
            ],
            tops: tops(list.managers),
          },
        ];

  const other: readonly AgentTreeGroup<ListedAgent>[] =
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

  return [...pinned, ...chief, ...sections, ...managers, ...other];
}

export const AgentListSections = memo(function AgentListSections({
  unreadOnly = false,
}: {
  readonly unreadOnly?: boolean;
}) {
  const dms = useDms();
  const placing = useTaskPlacing(dms.workspaceId);
  const acts = useAgentListActs(dms, placing);
  const asking: AgentAsking = useAgentRowAsk();
  const askIcon = useSectionIconAsk();
  const list = unreadOnly ? sidebarAgentListUnread(dms.list, dms.unread) : dms.list;
  const [held, setHeld] = useState<RevealsHeld | undefined>(undefined);

  useEffect(() => {
    if (held !== undefined && held.shown !== dms.shown) setHeld(undefined);
  }, [held, dms.shown]);

  const reveal: RevealHold = {
    held,
    onHold: (managerIds) => setHeld((was) => withRevealsHeld(was, dms.shown, managerIds)),
  };

  const chiefWork: LongPressGroup = [
    ...headActs(acts),
    acts.sortBy,
    ...foldAllActs(dms, list, reveal),
  ];

  return (
    <AgentTree
      groups={agentGroups(dms, list, unreadOnly, placing, askIcon, acts, reveal)}
      keyOf={(agent) => agent.id}
      row={(agent, nest) => (
        <AgentListRow
          nest={nest}
          work={isChiefOfStaff(agent) ? chiefWork : undefined}
          line={{
            agent,
            unread: dms.unread(agent),
            needsYou: dms.needsYou(agent.id),
          }}
          asking={asking}
        />
      )}
    />
  );
});

function agentsEmpty(
  shows: ListShows,
  show: DmsShow,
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

  if (show === DMS_SHOW.UNREAD)
    return <EmptyState title={AGENTS_WORDS.NO_UNREAD} symbol={GLYPH.DMS} />;

  return (
    <EmptyState title={AGENTS_WORDS.NONE} symbol={GLYPH.DMS} description={AGENTS_WORDS.NONE_HINT} />
  );
}

function AgentsListReady({ shows }: { readonly shows: ListShows }) {
  const { data: kept = false } = useQuery({
    ...appStateQuery,
    select: (state) =>
      state.tasks.listKept === true || taskListStanding(state.tasks) === HELD_STANDING.KEPT,
  });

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
  const tiles = useHomeTiles(workspaceId);

  return <HomeTiles tiles={tiles} />;
});

function dmsShows(dms: DmsShown, unreadOnly: boolean): ListShows {
  const drawn = unreadOnly
    ? sidebarAgentsDrawn(sidebarAgentListUnread(dms.list, dms.unread))
    : dms.drawn;

  return listShows(drawn.length > 0, dms.read);
}

function DmsRows({ show }: { readonly show: DmsShow }) {
  const unreadOnly = show === DMS_SHOW.UNREAD;
  const shows = useDmsOf((dms) => dmsShows(dms, unreadOnly));
  const dmsNow = useDmsNow();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { refreshTasks } = useInboxActs();
  useTabDrawnCount(PRODUCT_SURFACE.HOME, shows === LIST_SHOWS.ROWS);

  return (
    <>
      <AgentsListReady shows={shows} />
      <RowList
        look={LIST_LOOK.PLAIN}
        barStands
        lead={<HomeLead />}
        onSelect={(id) => {
          if (dmsNow().drawn.some((agent) => agent.id === id && isPendingManager(agent))) return;
          router.push(onOwnTab(iosAgentRoute(id)));
        }}
        onRefresh={refreshTasks}
        empty={agentsEmpty(shows, show, refreshTasks)}
      >
        {shows === LIST_SHOWS.ROWS ? <AgentListSections unreadOnly={unreadOnly} /> : null}
      </RowList>
    </>
  );
}

const HomeBar = memo(function HomeBar({
  show,
  onShow,
}: {
  readonly show: DmsShow;
  readonly onShow: (next: DmsShow) => void;
}) {
  const router = useRouter();
  const own = useOwnTab();
  const newManager = useNewManagerAct();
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
      stackBarMenu(dmsBarMenu(newManager, show, onShow)),
    ],
    [railSwitcher, router, own, newManager, show, onShow],
  );

  return (
    <>
      <Stack.Screen options={barOptions} />
      <TitledBarLead title={title} switcher={switcher} />
      <Stack.Toolbar placement="right">{trailing}</Stack.Toolbar>
    </>
  );
});

function DmsStackScreen() {
  const [show, setShow] = useState<DmsShow>(DMS_SHOW.ALL);
  const standingCall = useStandingCallCard();

  return (
    <FaceAsking>
      <HomeBar show={show} onShow={setShow} />
      {standingCall === undefined ? null : (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.View>
            <CallAccessory call={standingCall.card} inline={false} onOpen={standingCall.open} />
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      )}
      <Screen>
        <DmsRows show={show} />
      </Screen>
      <HomeTurnWatch />
    </FaceAsking>
  );
}

function DmsPageScreen({ selection }: { readonly selection: UseSplitSelectionResult }) {
  const { selected, unselect } = selection;

  return selected === undefined ? (
    <NoAgentPage />
  ) : (
    <PickedAgentPage key={selected} id={selected} onLeaveRoot={() => unselect(selected)} />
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
  onLeaveRoot,
}: {
  readonly id: string;
  readonly onLeaveRoot: () => void;
}) {
  const lead = useDetailColumnBar(undefined).lead ?? [];
  useLeaveOnArchive(id, onLeaveRoot);

  return (
    <>
      <StackBarLead lead={lead} />
      <AgentConversationPage id={id} onLeaveRoot={onLeaveRoot} />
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

export function AgentListProvider({ children }: { readonly children: ReactNode }) {
  const held = useAgentListHeld(useShownAgent());

  return <AgentListContext value={held}>{children}</AgentListContext>;
}
