// automation-screens.tsx -- the Automations tab's root, under the system's segmented control moving between its automations and every run of them, as the desktop's Automations page stands its two tabs; the automations listed as the desktop lists them: the workspace's and then the reader's own, each under its owner's picture and folding with its count, each in the order View options chose, the one-time automations that ran folded under Finished, the latest first, each saying what its run started, each row opening its page, with Run now and its switch behind a swipe and a long press, then Copy link, Take over, and Delete.

import type { ListedAgent } from "@repo/features/agent-wire";
import { CREATE_WITH_AGENT_WORDS } from "@repo/features/automation-agent-brief";
import { firingMark } from "@repo/features/automation-firing-mark";
import {
  AUTOMATION_RUN_STANDING,
  AUTOMATIONS_ORDER,
  AUTOMATIONS_ORDER_WORDS,
  AUTOMATIONS_TAB,
  AUTOMATIONS_TAB_WORDS,
  AUTOMATIONS_TABS_HEARD,
  type AutomationsOrder,
  type AutomationsTab,
  automationFoldsWith,
  automationGroups,
  automationManager,
  automationRunStanding,
  automationTriggerText,
  DEFAULT_AUTOMATIONS_ORDER,
  finishedAutomations,
  latestAutomation,
  RUNS_SHOWN,
  shownRuns,
} from "@repo/features/automation-list-model";
import { automationPreset } from "@repo/features/automation-presets";
import {
  AUTOMATION_LIST_GROUP,
  AUTOMATION_SCOPE,
  type AutomationListGroup,
  type AutomationScope,
  type AutomationSummary,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_DELETE_WORDS,
  AUTOMATION_FINISHED,
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_SUGGESTION_WORDS,
  AUTOMATION_TAKE_OVER_WORDS,
  automationDeleteTitle,
  automationLastRunWords,
  automationOwnerName,
  automationPhoneLine,
  READING_AUTOMATIONS,
} from "@repo/features/automation-words";
import { IOS_TAB, iosAgentRoute } from "@repo/features/ios-app-links";
import { agentName } from "@repo/features/model-label";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { TASKS_VIEW_WORDS } from "@repo/features/tasks-page-model";
import { sinceText } from "@repo/features/time-format";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaceExperiment, selectWorkspaces } from "@repo/host/app-state-reads";
import {
  AUTOMATION_ROW_LOOK,
  AutomationRow,
  type BarMenu,
  ConfirmAsk,
  EmptyState,
  firingLook,
  GLYPH,
  glyphSymbol,
  LEAD_COLUMN,
  LIST_LOOK,
  ListColumn,
  type ListScopes,
  ListSection,
  NoSelection,
  ROW_ACTION_TONE,
  RowForEach,
  RowList,
  Screen,
  StackBarMenu,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type NativeStackNavigationProp, Stack, useNavigation, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { newAutomationRoute } from "../automations/automation-editor-route.js";
import {
  AUTOMATIONS_ROUTE,
  automationRoute,
  CREATE_WITH_AGENT_ROUTE,
} from "../automations/automation-routes.js";
import {
  AUTOMATION_SUGGESTIONS,
  type AutomationSuggestion,
  takenPresets,
} from "../automations/automation-suggestions.js";
import { useAutomationsOrder } from "../automations/automations-order.js";
import {
  type AutomationActs,
  automationRowActs,
  copyAutomationLink,
  takesOver,
  useAutomationActs,
  useAutomationDeleting,
  useAutomationMaker,
  useWorkspaceAutomations,
  useWorkspaceIntegrations,
  useWorkspaceRuns,
} from "../automations/use-automations.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { deviceFold, useDeviceFold } from "../device-folds.js";
import { appStateQuery } from "../host/app-state-query.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SettingsBarButton } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { showPickedPage, TabColumns } from "../split-columns.js";
import { OwnTabContext, useOnOwnTab } from "../tab-route.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useComposeAction, useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { AutomationColumnPage, WorkspaceRunsList } from "./automation-page-screens.js";

/** What the list's field says before anything is typed. */
const SEARCH_AUTOMATIONS = "Search automations";

/** Where this phone keeps which of the list's groups stand folded. */
const KEPT_FOLDS = deviceFold(VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED, "automationsFolded");

/** Which of the list's groups stand folded until the reader folds or opens one: Finished alone, as the desktop's list folds it. */
const FOLDED_AT_FIRST: readonly AutomationListGroup[] = [AUTOMATION_LIST_GROUP.FINISHED];

/** What a row's long press says before its Manager's name, opening the Manager's page. */
const OPEN_MANAGER = "Open";

/** What the list says where a search keeps none. */
const NO_MATCH = "No automations match.";

/** What the bar's + is called, as the desktop's page names its act. */
const NEW_AUTOMATION = "New automation";

/** What an iPad's page column says before an automation is opened beside the list. */
const NO_AUTOMATION_SELECTED = "No automation selected";

/** What View options is called, on its button and to VoiceOver. */
const VIEW_OPTIONS = "View options";

/** Each order's glyph on Order by, the Tasks tab's own where it orders alike. */
const ORDER_GLYPH = {
  [AUTOMATIONS_ORDER.CREATED]: GLYPH.SCHEDULE_ADD,
  [AUTOMATIONS_ORDER.UPDATED]: GLYPH.TIME,
  [AUTOMATIONS_ORDER.NAME]: GLYPH.LIST,
  [AUTOMATIONS_ORDER.LAST_RUN]: GLYPH.HISTORY,
  [AUTOMATIONS_ORDER.NEXT_RUN]: GLYPH.SCHEDULES,
} as const;

/** When an automation's newest run fired, at its row's end; none while it is at work, whose mark says so, or for one that never ran. */
function lastRunWhen(automation: AutomationSummary, now: number): string | undefined {
  const run = automation.lastRun;

  if (run === null || automationRunStanding(run) === AUTOMATION_RUN_STANDING.WORKING) {
    return undefined;
  }

  return sinceText(run.firedAt, now);
}

/** View options: Order by, its choice checked, then Reset view while the order is not the one the list starts in. */
function viewMenu(order: AutomationsOrder, setOrder: (next: AutomationsOrder) => void): BarMenu {
  const changed = order !== DEFAULT_AUTOMATIONS_ORDER;

  return {
    label: VIEW_OPTIONS,
    symbol: GLYPH.FILTER,
    choices: [],
    actions: [],
    groups: [
      {
        items: [
          {
            label: TASKS_VIEW_WORDS.ORDER_BY,
            symbol: GLYPH.TIME,
            choices: Object.values(AUTOMATIONS_ORDER).map((each) => ({
              label: AUTOMATIONS_ORDER_WORDS[each],
              symbol: ORDER_GLYPH[each],
              on: order === each,
              onPress: () => setOrder(each),
            })),
            actions: [],
          },
        ],
      },
      {
        items: [
          {
            label: TASKS_VIEW_WORDS.RESET_VIEW,
            symbol: GLYPH.RESTORE,
            disabled: !changed,
            onPress: () => setOrder(DEFAULT_AUTOMATIONS_ORDER),
          },
        ],
      },
    ],
  };
}

/** Whether an automation stands among what the search's words find: its name, or what fires it. */
function found(automation: AutomationSummary, tokens: readonly string[]): boolean {
  return matchesTokens(
    [automation.name, automationTriggerText(automation.trigger, automation.repositories ?? [])],
    tokens,
  );
}

/** The tabs' scopes over either tab's list: Automations, then Runs, counting the runs still at work, as the desktop's bar counts them. */
function automationsTabs(
  tab: AutomationsTab,
  working: number | undefined,
  setTab: (next: AutomationsTab) => void,
): ListScopes {
  return {
    label: AUTOMATIONS_TABS_HEARD.TABS,
    scopes: Object.values(AUTOMATIONS_TAB).map((each) => ({
      label: AUTOMATIONS_TAB_WORDS[each],
      count: each === AUTOMATIONS_TAB.RUNS ? working : undefined,
      selected: tab === each,
      onPress: () => setTab(each),
    })),
  };
}

/**
 * The Automations tab's root: the workspace the app works in, under the
 * system's segmented control moving between its automations, listed under
 * who owns them, and every run of them, as the desktop's page stands its
 * Automations and Runs tabs at its top; its switcher leading the bar, View
 * options on the automations alone, as the desktop offers it on its List
 * tab, and search beside it. Note that it is drawn anew for each workspace,
 * so nothing of one workspace's list stands over another's.
 */
export function AutomationsScreen() {
  return APP_SIDEBAR ? <AutomationsPageScreen /> : <AutomationsStackScreen />;
}

/** Which automation an iPad's Automations root stands on, in which workspace. */
type OpenedAutomation = {
  readonly workspaceId: string | undefined;
  /** The automation the root stands on, kept while the workspace's list holds it or its Delete is on its way. */
  readonly opened: string | undefined;
};

/** What the root holds in a workspace before it has opened on anything. */
function nothingOpened(workspaceId: string | undefined): OpenedAutomation {
  return { workspaceId, opened: undefined };
}

/** The automation of the list with this id, while the list holds it. */
function listedAutomation(
  rows: readonly AutomationSummary[] | undefined,
  id: string | undefined,
): AutomationSummary | undefined {
  return id === undefined ? undefined : rows?.find((each) => each.id === id);
}

/**
 * The automation an iPad's Automations root stands on, in the workspace the
 * app works in: the one it opened on while that workspace's list holds it,
 * so a change made elsewhere, such as another automation renamed from the
 * desktop and so changed later, never swaps the page, or a question asked
 * on it, from under the reader; that one as it last stood while its Delete
 * is on its way (`useAutomationDeleting`), since the host takes it out of
 * the list as the Delete goes and puts it back, before the Delete's answer
 * lands, if it is refused, so no other automation's page, or a question
 * asked on it, stands in until the answer is known; and, as the root first
 * opens in a workspace or once the one it stood on is gone, the one changed
 * latest (`latestAutomation`), which it then stands on in its place, held as
 * that one was; and how to stand it on another, as a pick in the list column
 * does (`useRootPick`). Note that what it holds belongs to one workspace, so a
 * switch to another, even one with no automations, opens anew on the
 * switch back.
 */
function useOpenedAutomation(
  workspaceId: string | undefined,
  rows: readonly AutomationSummary[] | undefined,
) {
  const [held, hold] = useState<OpenedAutomation>(() => nothingOpened(workspaceId));
  const [lastDrawn, keepLastDrawn] = useState<AutomationSummary | undefined>(undefined);
  const own = held.workspaceId === workspaceId ? held : nothingOpened(workspaceId);
  const opened = listedAutomation(rows, own.opened);
  const deletingOpened = useAutomationDeleting(own.opened);
  const holding = deletingOpened && lastDrawn?.id === own.opened ? lastDrawn : undefined;

  const shown = opened ?? holding ?? (rows === undefined ? undefined : latestAutomation(rows));

  // Note that whatever the root shows becomes what it stands on, so the one shown once the one before it is gone is held as that one was; and that it keeps what it stood on while its workspace's list is still read.
  const standsOn = shown?.id ?? own.opened;

  useEffect(() => {
    hold({ workspaceId, opened: standsOn });
  }, [workspaceId, standsOn]);

  useEffect(() => {
    if (opened !== undefined) keepLastDrawn(opened);
  }, [opened]);

  const open = (id: string) => hold({ workspaceId, opened: id });

  return { shown, open };
}

/** The Automations root's own navigation, whose stack tells when its transition in ends. */
type RootNavigation = NativeStackNavigationProp<Record<string, undefined>>;

/** An iPad's Automations root while its effects run (`useRootPick`): its navigation and how to stand it on another automation. */
type AutomationsRoot = {
  readonly navigation: RootNavigation;
  readonly open: (id: string) => void;
};

/**
 * The Automations root while its effects run; none while it stands nowhere,
 * or rests under two pages pushed over it, since React's Activity then holds
 * its effects (`TabStack`'s `activityEnabled`).
 */
let automationsRoot: AutomationsRoot | null = null;

/** The automation last picked in the list while the root comes back in front, which it opens once its transition in ends; none while no pick waits. */
let waitingPick: string | null = null;

/** The root's navigation a waiting pick waits on, and how to stop waiting; none while none waits. */
let waiting: { readonly navigation: RootNavigation; readonly stop: () => void } | null = null;

/**
 * Opens the waiting pick (`waitingPick`) once the root's transition back
 * in has ended, waiting once however many picks land while it runs, so the
 * last one picked is the one that opens. Note that a wait on a root that is
 * gone, as when the stack stands anew, is let go first, since its listener
 * went with it and would never open the pick.
 */
function openOnceIn(navigation: RootNavigation): void {
  if (waiting !== null && waiting.navigation === navigation) return;

  waiting?.stop();

  const stop = navigation.addListener("transitionEnd", (event) => {
    if (event.data.closing) return;

    stop();
    waiting = null;
    const id = waitingPick;
    waitingPick = null;

    if (id !== null) automationsRoot?.open(id);
  });

  waiting = { navigation, stop };
}

/**
 * Hands an automation picked in an iPad's list column to the Automations
 * root, which stands it as its page, as Mail's message list replaces the
 * message, so it stands with no Back to the one before: at once where the
 * root stands in front and no pop runs; or, where a page stands pushed over
 * it, such as a run's agent, once the root's transition back in has ended,
 * as a split view's pick under a page is (`useSplitSelection`), because a
 * page swapped while the pop still covered it crashed inside SwiftUI's own
 * List as the pop drew it again. Note that a pick made while that pop runs
 * takes the waiting one's place, since the root stands focused before the
 * pop has drawn; and that a root resting under two pages, its effects held,
 * takes the waiting pick as they run again (`useRootPick`). The page is
 * brought forward where an upright window stands the list over it.
 */
function pickOnRoot(router: ReturnType<typeof useRouter>, id: string): void {
  const root = automationsRoot;

  // Note that a wait on a root that is gone, as when the stack stood anew after a turn, is let go, so a root standing idle in front opens the pick at once.
  if (root !== null && waiting !== null && waiting.navigation !== root.navigation) {
    waiting.stop();
    waiting = null;
  }

  waitingPick = id;

  if (root !== null && waiting === null && root.navigation.isFocused()) {
    waitingPick = null;
    root.open(id);
  } else {
    if (root !== null) openOnceIn(root.navigation);

    if (root === null || !root.navigation.isFocused()) router.dismissTo(AUTOMATIONS_ROUTE);
  }

  showPickedPage();
}

/**
 * Keeps the Automations root for its list column's picks while its effects
 * run (`pickOnRoot`), its latest kept after each draw and let go as they
 * stop, and takes up a pick that waited while the root rested, which it
 * opens once its transition back in has ended.
 */
function useRootPick(open: (id: string) => void): void {
  const navigation = useNavigation<RootNavigation>();

  useEffect(() => {
    const root = { navigation, open };

    automationsRoot = root;

    if (waitingPick !== null) openOnceIn(navigation);

    return () => {
      if (automationsRoot === root) automationsRoot = null;
    };
  });
}

/**
 * The Automations tab's root on an iPad: the automation it opened on, at
 * first the one changed latest (`useOpenedAutomation`), as Mail and Notes
 * open on their newest, so an upright iPad's page, standing alone at its
 * full width, never stands empty; an automation picked in the list standing
 * in its place (`useRootPick`), with no Back to the one before, as Mail's
 * message list replaces the message; and none while the workspace holds none,
 * or before its automations are read, the column's lead (Show Sidebar and
 * New task where no list stands beside it) leading its bar. The list stands
 * in the middle column (`AutomationsListColumn`).
 */
function AutomationsPageScreen() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const read = useWorkspaceAutomations(chosen?.id);
  const { shown: latest, open } = useOpenedAutomation(chosen?.id, read.rows);

  useRootPick(open);

  if (chosen !== undefined && latest !== undefined) {
    // Note that the page is drawn anew for each workspace, as the list is, and for each build of the column after a turn (`useSplitBuild`).
    return (
      <Fragment key={chosen.id}>
        <AutomationColumnPage
          key={build}
          automation={latest}
          workspace={chosen}
          lead={detailBar.lead ?? []}
        />
      </Fragment>
    );
  }

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={<NoSelection title={NO_AUTOMATION_SELECTED} />}
      detailBar={detailBar}
    />
  );
}

/** The automations' search, held above an iPad's split view for its list column, so it outlives a turn to another place and back. */
const AutomationsSearchContext = createContext<
  { readonly search: string; readonly setSearch: (search: string) => void } | undefined
>(undefined);

/** What an iPad's Automations holds above the system's split view: its list's search. */
export function AutomationsSearchProvider({ children }: { readonly children: ReactNode }) {
  const [search, setSearch] = useState("");
  const held = useMemo(() => ({ search, setSearch }), [search]);

  return <AutomationsSearchContext value={held}>{children}</AutomationsSearchContext>;
}

/**
 * The automations in an iPad's middle column, beside the sidebar, under the
 * system's segmented control moving between them and every run of them, as
 * the iPhone's list stands them: the workspace's automations under who owns
 * them, or its runs, under the column's title, search, View options (on the
 * automations alone, as the desktop offers it on its List tab), and New
 * automation. Note that the sidebar holds the workspace switcher, so the
 * list's bar stands none.
 */
export function AutomationsListColumn() {
  const held = useContext(AutomationsSearchContext);
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const { order, setOrder } = useAutomationsOrder();
  const [tab, setTab] = useState<AutomationsTab>(AUTOMATIONS_TAB.LIST);
  const router = useRouter();
  const runs = useWorkspaceRuns(chosen?.id);

  if (held === undefined)
    throw new Error("An iPad's automations stand under AutomationsSearchProvider.");

  const { search, setSearch } = held;

  const tabs = automationsTabs(
    tab,
    runs.rows === undefined ? undefined : shownRuns(runs.rows, RUNS_SHOWN.RUNNING).length,
    setTab,
  );

  // Note that the column names Automations its own tab, as a tab's stack names its screens, because it stands outside every stack: a run's agent then opens on the Automations stack over the column, and Back finds Runs and its narrowing as they stood, rather than the agent's own Tasks tab taking the column away.
  return (
    <ListColumn
      view={
        chosen === undefined ? null : (
          <OwnTabContext value={IOS_TAB.AUTOMATIONS}>
            {tab === AUTOMATIONS_TAB.RUNS ? (
              <WorkspaceRunsList key={chosen.id} read={runs} tabs={tabs} search={search} />
            ) : (
              <AutomationsList
                key={chosen.id}
                workspace={chosen}
                order={order}
                search={search}
                tabs={tabs}
                beside
              />
            )}
          </OwnTabContext>
        )
      }
      bar={{
        title: AUTOMATION_PHONE_WORDS.TITLE,
        menu: tab === AUTOMATIONS_TAB.LIST ? viewMenu(order, setOrder) : undefined,
        acts: [
          {
            label: NEW_AUTOMATION,
            symbol: GLYPH.ADD,
            onPress: () => router.push(newAutomationRoute()),
          },
        ],
        search: { placeholder: SEARCH_AUTOMATIONS, text: search, onChange: setSearch },
      }}
    />
  );
}

/** The Automations tab's root under the Stack's bar, on an iPhone. */
function AutomationsStackScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const switcher = useWorkspaceSwitcher();
  const { order, setOrder } = useAutomationsOrder();
  const [tab, setTab] = useState<AutomationsTab>(AUTOMATIONS_TAB.LIST);
  const [search, setSearch] = useState("");
  const { field, placement } = useListSearchField(search, setSearch);
  const menu = viewMenu(order, setOrder);
  const router = useRouter();
  const compose = useComposeAction();
  const runs = useWorkspaceRuns(chosen?.id);

  const tabs = automationsTabs(
    tab,
    runs.rows === undefined ? undefined : shownRuns(runs.rows, RUNS_SHOWN.RUNNING).length,
    setTab,
  );

  return (
    <>
      <Stack.Screen options={{ title: AUTOMATION_PHONE_WORDS.TITLE }}>
        <Stack.SearchBar
          ref={field}
          placeholder={SEARCH_AUTOMATIONS}
          placement={placement}
          {...TAB_ROOT_SEARCH}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {tab === AUTOMATIONS_TAB.LIST ? (
          <Stack.Toolbar.View>
            <StackBarMenu menu={menu} />
          </Stack.Toolbar.View>
        ) : null}
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.ADD)}
          accessibilityLabel={NEW_AUTOMATION}
          onPress={() => router.push(newAutomationRoute())}
        >
          {NEW_AUTOMATION}
        </Stack.Toolbar.Button>
        {/* Note that New task's compose ends the bar, as every tab root's does. */}
        <Stack.Toolbar.Button
          icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
          accessibilityLabel={compose.label}
          onPress={compose.onPress}
        >
          {compose.label}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>
        {chosen === undefined ? null : tab === AUTOMATIONS_TAB.RUNS ? (
          <WorkspaceRunsList key={chosen.id} read={runs} tabs={tabs} search={search} />
        ) : (
          <AutomationsList
            key={chosen.id}
            workspace={chosen}
            order={order}
            search={search}
            tabs={tabs}
          />
        )}
      </Screen>
    </>
  );
}

function AutomationsList({
  workspace,
  order,
  search,
  tabs,
  beside = false,
}: {
  readonly workspace: Workspace;
  readonly order: AutomationsOrder;
  readonly search: string;
  /** The tabs' scopes, standing as the list's first row. */
  readonly tabs: ListScopes;
  /** Whether a pick opens beside the list, as an iPad's list column stands it, the root standing the automation as its page, rather than pushed over the list. */
  readonly beside?: boolean;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const read = useWorkspaceAutomations(workspace.id);
  const acts = useAutomationActs();
  const managers = useWorkspaceManagers(workspace.id);
  const [asking, setAsking] = useState<AutomationSummary | undefined>(undefined);
  const switcher = useWorkspaceSwitcher();
  // Note that the folds are this phone's, as the desktop's list keeps its own, and Finished stands folded until one is chosen, since a one-time automation that ran is done with.
  const [folded, changeFolds] = useDeviceFold(KEPT_FOLDS, FOLDED_AT_FIRST);

  const fold = (group: AutomationListGroup) => ({
    foldable: true,
    folded: folded.includes(group),
    onFold: (next: boolean) =>
      changeFolds((standing) => automationFoldsWith(standing, group, next)),
  });

  const tokens = searchTokens(search);
  const automations = read.rows?.filter((automation) => found(automation, tokens));
  const groups = automations === undefined ? [] : automationGroups(automations, order);
  const finished = automations === undefined ? [] : finishedAutomations(automations);

  // Note that a Delete asked about one deleted elsewhere since withdraws its question.
  const asked =
    asking !== undefined && read.rows?.some((each) => each.id === asking.id) === true
      ? asking
      : undefined;

  const open = (automation: AutomationSummary) => {
    if (beside) pickOnRoot(router, automation.id);
    else router.push(onOwnTab(automationRoute(automation.id)));
  };

  const row = (automation: AutomationSummary) => (
    <AutomationListRow
      beside={beside}
      automation={automation}
      workspace={workspace}
      managers={managers}
      acts={acts}
      now={now}
      onOpen={() => open(automation)}
      onAskDelete={() => setAsking(automation)}
    />
  );

  // Note that the suggestions stand only once the list is read and no search narrows it, so a preset already made is never offered.
  const suggested = read.rows !== undefined && tokens.length === 0;

  const empty =
    automations === undefined ? (
      read.failed ? (
        <EmptyState
          title={AUTOMATION_PHONE_WORDS.FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={read.retry}
        />
      ) : (
        <EmptyState title={READING_AUTOMATIONS} symbol={GLYPH.AUTOMATION} loading />
      )
    ) : automations.length === 0 ? (
      tokens.length > 0 ? (
        <EmptyState title={NO_MATCH} symbol={GLYPH.SEARCH} />
      ) : (
        <EmptyState title={AUTOMATION_PHONE_WORDS.EMPTY} symbol={GLYPH.AUTOMATION} />
      )
    ) : undefined;

  // Note that with nothing listed, the suggestions stand in the empty state's place, Create with an agent first, as the desktop's list offers them under its line saying there are none.
  const offering = suggested;

  return (
    <>
      <RowList
        look={LIST_LOOK.PLAIN}
        scopes={tabs}
        searched={search}
        empty={offering && automations?.length === 0 ? undefined : empty}
      >
        {groups.map((group) => (
          <ListSection
            key={group.owner}
            title={automationOwnerName(group.owner, workspace.name, true)}
            count={group.automations.length}
            owner={sectionOwner(group.owner, switcher)}
            leadColumn={LEAD_COLUMN.FORM}
            {...fold(group.owner)}
          >
            <RowForEach data={group.automations} keyOf={automationKey}>
              {row}
            </RowForEach>
          </ListSection>
        ))}
        {finished.length === 0 ? null : (
          <ListSection
            title={AUTOMATION_FINISHED}
            count={finished.length}
            glyph={GLYPH.HISTORY}
            leadColumn={LEAD_COLUMN.FORM}
            {...fold(AUTOMATION_LIST_GROUP.FINISHED)}
          >
            <RowForEach data={finished} keyOf={automationKey}>
              {row}
            </RowForEach>
          </ListSection>
        )}
        {suggested ? <SuggestedAutomations listed={read.rows ?? []} workspace={workspace} /> : null}
      </RowList>
      <ConfirmAsk
        title={automationDeleteTitle(asked?.name)}
        message={AUTOMATION_DELETE_WORDS.BODY}
        act={AUTOMATION_DELETE_WORDS.VERB}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsking(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          setAsking(undefined);
          acts.remove(asked);
        }}
      />
    </>
  );
}

/** The suggestions the workspace's experiments allow that no listed automation already stands for. */
function useOfferedSuggestions(
  listed: readonly AutomationSummary[],
  workspaceId: string,
): readonly AutomationSuggestion[] {
  const select = useMemo(
    () => (state: AppStateSnapshot) =>
      AUTOMATION_SUGGESTIONS.filter(
        (each) =>
          each.experiment === undefined ||
          selectWorkspaceExperiment(workspaceId, each.experiment)(state),
      ),
    [workspaceId],
  );

  const allowed = useQuery({ ...appStateQuery, select }).data ?? NO_SUGGESTIONS;
  const taken = takenPresets(listed);

  return allowed.filter((each) => !taken.has(each.preset));
}

/** No suggestions, as before the document is read. */
const NO_SUGGESTIONS: readonly AutomationSuggestion[] = [];

/**
 * The automations the list suggests under its own, as the desktop's list
 * does: Create with an agent first, which opens New task's sheet for an
 * agent that makes one from the member's words, then each preset a row
 * whose press opens New automation filled in from it, to look over and
 * Create. One fired by Sentry while the workspace
 * has none says so under its words: an owner or an admin is told to connect
 * it, which the editor's Sentry section does; a member is told whom to ask,
 * and the row takes no press. One fired by Sentry on a deployment that holds
 * no Sentry integration, or while the read is out, is not offered.
 */
function SuggestedAutomations({
  listed,
  workspace,
}: {
  readonly listed: readonly AutomationSummary[];
  readonly workspace: Workspace;
}) {
  const router = useRouter();
  const offered = useOfferedSuggestions(listed, workspace.id);
  const { sentry } = useWorkspaceIntegrations(workspace.id);
  const manages = managesWorkspace(workspace);

  const rows = offered.flatMap((suggestion) => {
    if (suggestion.sentry === true && (sentry === undefined || !sentry.configured)) return [];

    const needs = suggestion.sentry === true && sentry?.installations.length === 0;
    const filled = automationPreset(suggestion.preset);

    return [
      <AutomationRow
        key={suggestion.preset}
        look={AUTOMATION_ROW_LOOK.LIST}
        title={filled.name}
        line={filled.description}
        standing={AUTOMATION_RUN_STANDING.REST}
        standingWords={
          needs
            ? manages
              ? AUTOMATION_SUGGESTION_WORDS.CONNECT_SENTRY
              : AUTOMATION_SUGGESTION_WORDS.ASK_SENTRY
            : undefined
        }
        symbol={suggestion.symbol}
        onPress={
          needs && !manages ? undefined : () => router.push(newAutomationRoute(suggestion.preset))
        }
      />,
    ];
  });

  // Note that Create with an agent heads the suggestions, as the desktop stands it beside New automation, so an automation no preset fits is a sentence away.
  return (
    <ListSection title={AUTOMATION_SUGGESTION_WORDS.SUGGESTED}>
      <AutomationRow
        look={AUTOMATION_ROW_LOOK.LIST}
        title={CREATE_WITH_AGENT_WORDS.TITLE}
        line={CREATE_WITH_AGENT_WORDS.PLACEHOLDER}
        standing={AUTOMATION_RUN_STANDING.REST}
        symbol={GLYPH.AGENT}
        onPress={() => router.push(CREATE_WITH_AGENT_ROUTE)}
      />
      {rows}
    </ListSection>
  );
}

/**
 * Whose an owner's group is, as its header's picture: the workspace's tile
 * for its automations, and the reader's own photo for theirs, as the
 * desktop's groups lead with them; none before the workspaces are read.
 */
function sectionOwner(
  owner: AutomationScope,
  switcher: ReturnType<typeof useWorkspaceSwitcher>,
): ComponentProps<typeof ListSection>["owner"] {
  if (switcher === undefined) return undefined;

  if (owner === AUTOMATION_SCOPE.WORKSPACE) return { workspace: switcher.chosen };

  return switcher.account === undefined
    ? undefined
    : { person: { name: switcher.account.name, picture: switcher.account.picture } };
}

/** An automation's row id in the list. */
function automationKey(automation: AutomationSummary): string {
  return automation.id;
}

/**
 * One automation's row: what fires it and when it runs next, the Manager its
 * runs land on and how its newest run went, and when, faded while it is off. Its swipe and long press hold
 * Run now and its switch; its long press then opens its Manager, where its
 * runs land on one, then Copy link and, for an owner or
 * an admin where its creator left, Take over; and Delete, red behind a
 * swipe from the trailing edge and last in the menu, asks first.
 */
function AutomationListRow({
  beside,
  automation,
  workspace,
  managers,
  acts,
  now,
  onOpen,
  onAskDelete,
}: {
  /** Whether its pick opens beside the list, so it ends in no chevron. */
  readonly beside: boolean;
  readonly automation: AutomationSummary;
  readonly workspace: Workspace;
  /** The workspace's Managers, whose face and name the row leads its last line with where its runs land on one. */
  readonly managers: readonly ListedAgent[];
  readonly acts: AutomationActs;
  readonly now: number;
  readonly onOpen: () => void;
  readonly onAskDelete: () => void;
}) {
  const maker = useAutomationMaker(automation, workspace.id);
  const manager = automationManager(automation, managers);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  // Note that the Manager opens from the row's long press, as an agent's pull request does, since a row never nests a second press over its own.
  const openManager =
    manager === undefined
      ? []
      : [
          {
            label: `${OPEN_MANAGER} ${agentName(manager)}`,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => router.push(onOwnTab(iosAgentRoute(manager.id))),
          },
        ];

  const takeOver = takesOver(maker, workspace)
    ? [
        {
          label: AUTOMATION_TAKE_OVER_WORDS.ACT,
          symbol: GLYPH.PERSON,
          tone: ROW_ACTION_TONE.NEUTRAL,
          onPress: () => acts.takeOver(automation),
        },
      ]
    : [];

  return (
    <AutomationRow
      look={beside ? AUTOMATION_ROW_LOOK.BESIDE : AUTOMATION_ROW_LOOK.LIST}
      title={automation.name}
      line={automationPhoneLine(automation, now)}
      standing={automationRunStanding(automation.lastRun)}
      standingWords={automationLastRunWords(automation)}
      manager={manager === undefined ? undefined : { name: agentName(manager), face: manager.face }}
      {...firingLook(firingMark(automation.trigger))}
      when={lastRunWhen(automation, now)}
      faded={!automation.enabled}
      onPress={onOpen}
      acts={automationRowActs(automation, acts)}
      more={[
        ...(openManager.length === 0 ? [] : [openManager]),
        [
          {
            label: AUTOMATION_PHONE_WORDS.COPY_LINK,
            symbol: GLYPH.LINK,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => copyAutomationLink(automation, workspace),
          },
          ...takeOver,
        ],
      ]}
      remove={{
        label: AUTOMATION_PHONE_WORDS.DELETE,
        symbol: GLYPH.DELETE,
        tone: ROW_ACTION_TONE.DESTRUCTIVE,
        onPress: onAskDelete,
      }}
    />
  );
}
