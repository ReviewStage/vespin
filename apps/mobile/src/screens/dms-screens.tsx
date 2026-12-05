import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { IOS_TAB, iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { OTHER_AGENTS_FOLD, SIDEBAR_AGENT_HEAD } from "@repo/features/sidebar-agents-model";
import type { TaskSection } from "@repo/features/task-section-wire";
import { NEW_SECTION, SECTION_ICON_ACT } from "@repo/features/task-sections-model";
import { MANAGER_SORT, MANAGER_SORT_WORDS } from "@repo/features/workspace-managers-model";
import {
  AgentTree,
  type AgentTreeGroup,
  type AgentTreeTop,
  askForName,
  askForWords,
  type BarMenu,
  EmptyState,
  GLYPH,
  glyphSymbol,
  LIST_LOOK,
  ListColumn,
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
  useSideRail,
  WORDS_KIND,
} from "@repo/ui-native";
import { Stack, usePathname, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { AgentListContext, type DmsShown, useAgentListRead, useDms } from "../agents/use-dms.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { SettingsBarButton, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { TabColumns, useListOverEmptyPage } from "../split-columns.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { OwnTabContext, useOnOwnTab } from "../tab-route.js";
import {
  type SectionIconAsk,
  SectionIconAsking,
  useSectionIconAsk,
} from "../tasks/section-icon-ask.js";
import { type TaskPlacing, useTaskPlacing } from "../tasks/use-tasks.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import {
  COMPOSE_FLOATS,
  NewTaskFloats,
  useComposeAction,
  useDetailColumnBar,
  useSplitBuild,
} from "./app-sidebar.js";
import { type AgentAsking, AgentListRow, useAgentRowAsk } from "./task-screens.js";

const AGENTS_WORDS = {
  TITLE: IOS_PLACE_WORDS.DMS,
  MORE: "More",
  ADD: "Add",
  NEW_MANAGER: "New Manager",
  VIEW_OPTIONS: "View options",
  SORT_BY: "Sort by",
  RENAME: "Rename",
  RENAME_SECTION: "Rename section",
  DELETE_SECTION: "Delete section",
  CREATE_SECTION: "Create section",
  NONE: "No agents yet",
  NONE_HINT: "Managers and the agents you start stand here.",
  NO_SELECTION: "No agent selected",
} as const;

const NEW_MANAGER_ROUTE = "/new-manager";

const GROUP_KEY = { CHIEF: "chief-of-staff", PINNED: "pinned", MANAGERS: "managers" } as const;

const NO_AGENTS: readonly ListedAgent[] = [];

type HeadActs = {
  readonly newManager: RowAction;
  readonly newSection: RowAction | undefined;
  readonly sortBy: RowSubmenu;
};

function newSectionAct(placing: TaskPlacing): RowAction | undefined {
  const { newSection } = placing;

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

function useAgentListActs(dms: DmsShown, placing: TaskPlacing): HeadActs {
  const router = useRouter();
  const { sort, onSort } = dms.sorting;

  return {
    newManager: {
      label: AGENTS_WORDS.NEW_MANAGER,
      symbol: GLYPH.ADD,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => router.push(NEW_MANAGER_ROUTE),
    },
    newSection: newSectionAct(placing),
    sortBy: {
      label: AGENTS_WORDS.SORT_BY,
      symbol: GLYPH.OPTIONS,
      choices: Object.values(MANAGER_SORT).map((each) => ({
        label: MANAGER_SORT_WORDS[each],
        on: sort === each,
        onPress: () => onSort(each),
      })),
    },
  };
}

function barMenuOf(acts: HeadActs): BarMenu {
  return {
    label: AGENTS_WORDS.MORE,
    symbol: GLYPH.MORE,
    choices: [],
    actions: [acts.newManager, ...(acts.newSection === undefined ? [] : [acts.newSection])],
    submenus: [
      {
        label: acts.sortBy.label,
        symbol: acts.sortBy.symbol,
        choices: acts.sortBy.choices,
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

function topOf(agent: ListedAgent, dms: DmsShown): AgentTreeTop<ListedAgent> {
  const { folds } = dms;

  return {
    agent,
    nested: dms.list.byManager.get(agent.id) ?? NO_AGENTS,
    open: !folds.group(agent.id),
    onOpenChange: (open) => folds.onGroup(agent.id, !open),
  };
}

function agentGroups(
  dms: DmsShown,
  placing: TaskPlacing,
  askIcon: SectionIconAsk | undefined,
  acts: HeadActs,
): readonly AgentTreeGroup<ListedAgent>[] {
  const { list, folds } = dms;
  const tops = (agents: readonly ListedAgent[]) => agents.map((agent) => topOf(agent, dms));
  const headActs = [acts.newManager, ...(acts.newSection === undefined ? [] : [acts.newSection])];

  const chief: readonly AgentTreeGroup<ListedAgent>[] =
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

  const managers: AgentTreeGroup<ListedAgent> = {
    key: GROUP_KEY.MANAGERS,
    title: SIDEBAR_AGENT_HEAD.MANAGERS,
    glyph: GLYPH.MANAGER,
    folded: folds.managers,
    onFold: folds.onManagers,
    add: {
      label: AGENTS_WORDS.ADD,
      acts: headActs.map(({ label, symbol, onPress }) => ({
        label,
        symbol: symbol ?? GLYPH.ADD,
        onPress,
      })),
    },
    menu: [
      headActs,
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
  };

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

  return [...chief, ...pinned, ...sections, managers, ...other];
}

function badgedOf(dms: DmsShown): ReadonlySet<string> {
  return new Set([
    ...dms.list.pinned.map((agent) => agent.id),
    ...dms.list.sections.flatMap(({ agents }) => agents.map((agent) => agent.id)),
  ]);
}

function AgentListSections({
  placing,
  acts,
}: {
  readonly placing: TaskPlacing;
  readonly acts: HeadActs;
}) {
  const dms = useDms();
  const asking: AgentAsking = useAgentRowAsk();
  const askIcon = useSectionIconAsk();
  const badged = badgedOf(dms);

  return (
    <AgentTree
      groups={agentGroups(dms, placing, askIcon, acts)}
      keyOf={(agent) => agent.id}
      row={(agent, fold) => (
        <AgentListRow
          line={{
            agent,
            unread: dms.unread(agent),
            needsYou: dms.needsYou(agent.id),
            badged: badged.has(agent.id),
            fold,
          }}
          asking={asking}
        />
      )}
    />
  );
}

function DmsRows({
  placing,
  acts,
  open,
}: {
  readonly placing: TaskPlacing;
  readonly acts: HeadActs;
  readonly open?: string | undefined;
}) {
  const dms = useDms();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { refreshTasks } = useInboxActs();
  const { drawn, read } = dms;
  const empty = drawn.length === 0;
  useTabDrawnCount(PRODUCT_SURFACE.DMS, !empty);

  return (
    <RowList
      look={LIST_LOOK.PLAIN}
      selected={open}
      onSelect={(id) => {
        if (drawn.some((agent) => agent.id === id && isPendingManager(agent))) return;
        router.push(onOwnTab(iosAgentRoute(id)));
      }}
      onRefresh={refreshTasks}
      empty={
        empty && read ? (
          <EmptyState
            title={AGENTS_WORDS.NONE}
            symbol={GLYPH.DMS}
            description={AGENTS_WORDS.NONE_HINT}
          />
        ) : undefined
      }
    >
      {read || !empty ? <AgentListSections placing={placing} acts={acts} /> : null}
    </RowList>
  );
}

function DmsStackScreen() {
  const dms = useDms();
  const placing = useTaskPlacing(dms.workspaceId);
  const acts = useAgentListActs(dms, placing);
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const compose = useComposeAction();
  const rail = useSideRail();

  return (
    <FaceAsking>
      <SectionIconAsking>
        <Stack.Screen options={{ title: AGENTS_WORDS.TITLE }} />
        <SettingsBarButton switcher={switcher} />
        <Stack.Toolbar placement="right">
          {railSwitcher}
          {stackBarMenu(barMenuOf(acts), rail)}
          {COMPOSE_FLOATS ? null : (
            <Stack.Toolbar.Button
              icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
              accessibilityLabel={compose.label}
              onPress={compose.onPress}
            >
              {compose.label}
            </Stack.Toolbar.Button>
          )}
        </Stack.Toolbar>
        <NewTaskFloats>
          <Screen>
            <DmsRows placing={placing} acts={acts} />
          </Screen>
        </NewTaskFloats>
      </SectionIconAsking>
    </FaceAsking>
  );
}

function DmsPageScreen() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();

  useListOverEmptyPage(true);

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={<NoSelection title={AGENTS_WORDS.NO_SELECTION} />}
      detailBar={detailBar}
    />
  );
}

export function DmsListColumn() {
  const open = iosRouteAgent(usePathname());
  const dms = useDms();
  const placing = useTaskPlacing(dms.workspaceId);
  const acts = useAgentListActs(dms, placing);

  return (
    <ListColumn
      view={
        <OwnTabContext value={IOS_TAB.DMS}>
          <DmsRows placing={placing} acts={acts} open={open} />
        </OwnTabContext>
      }
      bar={{ title: AGENTS_WORDS.TITLE, menu: barMenuOf(acts) }}
    />
  );
}

export function DmsListScreen() {
  return APP_SIDEBAR ? <DmsPageScreen /> : <DmsStackScreen />;
}

export function AgentListProvider({ children }: { readonly children: ReactNode }) {
  const dms = useAgentListRead(iosRouteAgent(usePathname()));

  return <AgentListContext value={dms}>{children}</AgentListContext>;
}
