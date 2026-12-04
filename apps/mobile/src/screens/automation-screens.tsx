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
  useMinute,
  useSideRail,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { newAutomationRoute } from "../automations/automation-editor-route.js";
import { automationRoute, CREATE_WITH_AGENT_ROUTE } from "../automations/automation-routes.js";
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
  useAutomationMaker,
  useWorkspaceAutomations,
  useWorkspaceIntegrations,
  useWorkspaceRuns,
} from "../automations/use-automations.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { deviceFold, useDeviceFold } from "../device-folds.js";
import { appStateQuery } from "../host/app-state-query.js";
import { TAB_ROOT_SEARCH, useListSearchField } from "../search-field.js";
import { SettingsBarButton, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { TabColumns, useListOverEmptyPage } from "../split-columns.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { OwnTabContext, useOnOwnTab, useOwnTab } from "../tab-route.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useComposeAction, useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { WorkspaceRunsList } from "./automation-page-screens.js";

const SEARCH_AUTOMATIONS = "Search automations";

const KEPT_FOLDS = deviceFold(VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED, "automationsFolded");

const FOLDED_AT_FIRST: readonly AutomationListGroup[] = [AUTOMATION_LIST_GROUP.FINISHED];

const OPEN_MANAGER = "Open";

const NO_MATCH = "No automations match.";

const NEW_AUTOMATION = "New automation";

const NO_AUTOMATION_SELECTED = "No automation selected";

const VIEW_OPTIONS = "View options";

const ORDER_GLYPH = {
  [AUTOMATIONS_ORDER.CREATED]: GLYPH.SCHEDULE_ADD,
  [AUTOMATIONS_ORDER.UPDATED]: GLYPH.TIME,
  [AUTOMATIONS_ORDER.NAME]: GLYPH.LIST,
  [AUTOMATIONS_ORDER.LAST_RUN]: GLYPH.HISTORY,
  [AUTOMATIONS_ORDER.NEXT_RUN]: GLYPH.SCHEDULES,
} as const;

function lastRunWhen(automation: AutomationSummary, now: number): string | undefined {
  const run = automation.lastRun;

  if (run === null || automationRunStanding(run) === AUTOMATION_RUN_STANDING.WORKING) {
    return undefined;
  }

  return sinceText(run.firedAt, now);
}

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

function found(automation: AutomationSummary, tokens: readonly string[]): boolean {
  return matchesTokens(
    [automation.name, automationTriggerText(automation.trigger, automation.repositories ?? [])],
    tokens,
  );
}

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

export function AutomationsScreen() {
  const own = useOwnTab();
  const pushed = own !== IOS_TAB.AUTOMATIONS;

  return APP_SIDEBAR && !pushed ? (
    <AutomationsPageScreen />
  ) : (
    <AutomationsStackScreen pushed={pushed} />
  );
}

function AutomationsPageScreen() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();

  useListOverEmptyPage(true);

  return (
    <>
      <TabColumns
        build={build}
        sidebar={null}
        detail={<NoSelection title={NO_AUTOMATION_SELECTED} />}
        detailBar={detailBar}
      />
    </>
  );
}

const AutomationsSearchContext = createContext<
  { readonly search: string; readonly setSearch: (search: string) => void } | undefined
>(undefined);

export function AutomationsSearchProvider({ children }: { readonly children: ReactNode }) {
  const [search, setSearch] = useState("");
  const held = useMemo(() => ({ search, setSearch }), [search]);

  return <AutomationsSearchContext value={held}>{children}</AutomationsSearchContext>;
}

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

  return (
    <ListColumn
      view={
        chosen === undefined ? null : (
          <OwnTabContext value={IOS_TAB.AUTOMATIONS}>
            {tab === AUTOMATIONS_TAB.RUNS ? (
              <WorkspaceRunsList
                key={chosen.id}
                workspaceId={chosen.id}
                read={runs}
                tabs={tabs}
                search={search}
              />
            ) : (
              <AutomationsList
                key={chosen.id}
                workspace={chosen}
                order={order}
                search={search}
                tabs={tabs}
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

function AutomationsStackScreen({ pushed }: { readonly pushed: boolean }) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const rail = useSideRail();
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
      <Stack.Screen
        options={{ title: AUTOMATION_PHONE_WORDS.TITLE, headerLargeTitleEnabled: !pushed }}
      >
        <Stack.SearchBar
          ref={field}
          placeholder={SEARCH_AUTOMATIONS}
          placement={placement}
          {...TAB_ROOT_SEARCH}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      {pushed ? null : <SettingsBarButton switcher={switcher} />}
      <Stack.Toolbar placement="right">
        {/* Note that a pushed Automations page, as Home pushes it, keeps its toolbar free of the switcher, as it keeps the bar's leading edge free of it. */}
        {pushed ? null : railSwitcher}
        {tab === AUTOMATIONS_TAB.LIST ? stackBarMenu(menu, rail) : null}
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.ADD)}
          accessibilityLabel={NEW_AUTOMATION}
          onPress={() => router.push(newAutomationRoute())}
        >
          {NEW_AUTOMATION}
        </Stack.Toolbar.Button>
        {pushed ? null : (
          <Stack.Toolbar.Button
            icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
            accessibilityLabel={compose.label}
            onPress={compose.onPress}
          >
            {compose.label}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      <Screen>
        {chosen === undefined ? null : tab === AUTOMATIONS_TAB.RUNS ? (
          <WorkspaceRunsList
            key={chosen.id}
            workspaceId={chosen.id}
            read={runs}
            tabs={tabs}
            search={search}
          />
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
}: {
  readonly workspace: Workspace;
  readonly order: AutomationsOrder;
  readonly search: string;
  readonly tabs: ListScopes;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const read = useWorkspaceAutomations(workspace.id);
  const acts = useAutomationActs();
  const managers = useWorkspaceManagers(workspace.id);
  const [asking, setAsking] = useState<AutomationSummary | undefined>(undefined);
  const switcher = useWorkspaceSwitcher();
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

  const asked =
    asking !== undefined && read.rows?.some((each) => each.id === asking.id) === true
      ? asking
      : undefined;

  const open = (automation: AutomationSummary) =>
    router.push(onOwnTab(automationRoute(automation.id)));

  const row = (automation: AutomationSummary) => (
    <AutomationListRow
      automation={automation}
      workspace={workspace}
      managers={managers}
      acts={acts}
      now={now}
      onOpen={() => open(automation)}
      onAskDelete={() => setAsking(automation)}
    />
  );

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

const NO_SUGGESTIONS: readonly AutomationSuggestion[] = [];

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

function automationKey(automation: AutomationSummary): string {
  return automation.id;
}

function AutomationListRow({
  automation,
  workspace,
  managers,
  acts,
  now,
  onOpen,
  onAskDelete,
}: {
  readonly automation: AutomationSummary;
  readonly workspace: Workspace;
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
      look={AUTOMATION_ROW_LOOK.LIST}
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
