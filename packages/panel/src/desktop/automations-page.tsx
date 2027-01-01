import type { ListedAgent } from "@repo/features/agent-wire";
import { CREATE_WITH_AGENT_WORDS } from "@repo/features/automation-agent-brief";
import {
  AUTOMATIONS_ORDER,
  AUTOMATIONS_ORDER_WORDS,
  AUTOMATIONS_TAB,
  AUTOMATIONS_TAB_WORDS,
  AUTOMATIONS_TABS_HEARD,
  type AutomationGroup,
  type AutomationsOrder,
  automationFoldsWith,
  automationGroups,
  automationsFound,
  DEFAULT_AUTOMATIONS_ORDER,
  finishedAutomations,
  RUNS_SHOWN,
  type RunsShown,
  shownRuns,
} from "@repo/features/automation-list-model";
import {
  AUTOMATION_PRESET,
  type AutomationPresetName,
  automationPreset,
} from "@repo/features/automation-presets";
import {
  AUTOMATION_LIST_GROUP,
  AUTOMATION_SCOPE,
  type AutomationListGroup,
  type AutomationSummary,
  type AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import {
  AUTOMATION_FINISHED,
  AUTOMATION_PHONE_WORDS,
  AUTOMATION_SUGGESTION_WORDS,
  automationOwnerName,
  READING_AUTOMATIONS,
} from "@repo/features/automation-words";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import { searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { suggestedWords } from "@repo/features/suggestion-model";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useRead, useTransportLiveRead, workspaceIntegrationsQuery } from "@repo/host/react";
import { INTRO } from "@repo/settings";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BackButton,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  DetailPage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  IconButton,
  NOT_FOUND_THING,
  NotFound,
  PAGE_FRAME,
  ProviderMark,
  SearchField,
  SearchIcon,
  STATUS_TONE,
  SuggestionCard,
  SuggestionCards,
  type SuggestionNeeds,
  TOOLBAR_INSET,
  Toolbar,
  type ToolbarProps,
  Tooltip,
  useMinute,
} from "@repo/ui";
import {
  ArrowDownAZIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  ClockIcon,
  GLYPH,
  HistoryIcon,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";
import { PlusIcon } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useAutomationsOpen, useAutomationsPlace } from "../automations-route.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { DRAFT_PLACE, useDraftWriter } from "../composer-drafts.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { MemberDirectory } from "../member-directory.js";
import { PageIntro } from "../page-intro.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { useProposedAutomation } from "../proposal-edit.js";
import { useSlackConnect } from "../settings/workspace-integrations.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { FIRST_DRAW } from "../surface-open-span.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { askChiefComposer } from "../tasks/chief-composer.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff, useManagerChoices } from "../tasks/workspace-managers.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { firstDrawOf, useSurfaceOpenSpan } from "../use-surface-open-span.js";
import { useAccountChoice, useDeviceFold } from "../view-choices.js";
import { useWorkspacesRead } from "../workspaces-read.js";
import type { MenuEntry } from "./action-menu.js";
import { openRunAgent } from "./automation-agent-run.js";
import { AutomationDetail, AutomationDetailSkeleton } from "./automation-detail.js";
import {
  AutomationEditor,
  AutomationPageSkeleton,
  type SentryOffer,
  type SlackOffer,
} from "./automation-editor.js";
import {
  AutomationGroupList,
  AutomationListHeads,
  AutomationListSkeleton,
  AutomationsToolbar,
} from "./automation-list-frame.js";
import { AutomationListRow } from "./automation-list-row.js";
import { OWNER_MARK_SIZE, OwnerMark } from "./automation-owner.js";
import { RunsSkeleton } from "./automation-runs-panel.js";
import { runningRuns, runsCount, runsShownChoices, WorkspaceRuns } from "./automation-runs-tab.js";
import { PhoneHead, PlaceMore, phoneBar, phoneFindGroups, useMenuAsk } from "./phone-head.js";
import {
  useWorkspaceOlderRuns,
  useWorkspaceRuns,
  type WorkspaceRunsRead,
} from "./use-automation-runs.js";
import { useAutomations } from "./use-automations.js";
import { resetViewAction, VIEW_OPTIONS, ViewOptions } from "./view-options.js";

const NO_RUNS: readonly AutomationWorkspaceRun[] = [];

const AUTOMATIONS = "Automations";

const NEW_AUTOMATION = "New automation";
const CREATE_WITH_AGENT = CREATE_WITH_AGENT_WORDS.TITLE;

const ASK_CHIEF_FOR_AUTOMATION = CREATE_WITH_AGENT_WORDS.ASK_CHIEF;

const UNREAD_LINE = "Couldn't load the automations.";

const FOLDED_AT_FIRST: readonly AutomationListGroup[] = [AUTOMATION_LIST_GROUP.FINISHED];

const KEPT_FOLDS = keptKey(
  "app.automationsFolded",
  Schema.fromJsonString(Schema.Array(Schema.Literals(Object.values(AUTOMATION_LIST_GROUP)))),
);

const RUNS_UNREAD_LINE = "Couldn't load the runs.";
const READING_RUNS = loadingWords("the runs");

const WORKSPACES_UNREAD_LINE = "Couldn't load the workspaces.";

const NO_WORKSPACE_HINT = "Choose a workspace first";

const ORDER_ICON = {
  [AUTOMATIONS_ORDER.CREATED]: <CalendarPlusIcon />,
  [AUTOMATIONS_ORDER.UPDATED]: <ClockIcon />,
  [AUTOMATIONS_ORDER.NAME]: <ArrowDownAZIcon />,
  [AUTOMATIONS_ORDER.LAST_RUN]: <HistoryIcon />,
  [AUTOMATIONS_ORDER.NEXT_RUN]: <CalendarClockIcon />,
} as const satisfies Record<AutomationsOrder, React.JSX.Element>;

const KEPT_ORDER = keptKey(
  "app.automationsOrder",
  Schema.fromJsonString(Schema.Literals(Object.values(AUTOMATIONS_ORDER))),
);

interface AutomationsOrdering {
  readonly order: AutomationsOrder;
  readonly onOrder: (order: AutomationsOrder) => void;
}

function orderEntries({ order, onOrder }: AutomationsOrdering): MenuEntry[][] {
  return [
    [
      {
        ...commandHead(PANEL_COMMAND.ORDER_BY),
        items: Object.values(AUTOMATIONS_ORDER).map((each) => ({
          label: AUTOMATIONS_ORDER_WORDS[each],
          icon: ORDER_ICON[each],
          checked: order === each,
          onSelect: () => onOrder(each),
        })),
      },
    ],
    [
      resetViewAction(order === DEFAULT_AUTOMATIONS_ORDER, () =>
        onOrder(DEFAULT_AUTOMATIONS_ORDER),
      ),
    ],
  ];
}

interface AutomationRowsShown {
  workspace: Workspace | undefined;
  managers: readonly ListedAgent[] | undefined;
  now: number;
  narrow: boolean;
  onOpen: (automation: AutomationSummary) => void;
  onDeleted: (automationId: string) => void;
}

function AutomationGroupRows({
  automations,
  shown,
}: {
  automations: readonly AutomationSummary[];
  shown: AutomationRowsShown;
}): React.JSX.Element {
  return (
    <>
      {automations.map((automation) => (
        <AutomationListRow
          key={automation.id}
          automation={automation}
          workspace={shown.workspace}
          managers={shown.managers}
          now={shown.now}
          headed
          narrow={shown.narrow}
          onOpen={() => shown.onOpen(automation)}
          onDeleted={shown.onDeleted}
        />
      ))}
    </>
  );
}

function AutomationList({
  groups,
  finished,
  ...shown
}: AutomationRowsShown & {
  groups: readonly AutomationGroup[];
  finished: readonly AutomationSummary[];
}): React.JSX.Element {
  const coarse = useCoarsePointer();
  const staged = useAppStateSlice(selectFixtureStaged) === true;

  const folds = useDeviceFold(
    VIEW_CHOICE_KEY.AUTOMATIONS_FOLDED,
    KEPT_FOLDS,
    FOLDED_AT_FIRST,
    staged,
  );

  const fold = (group: AutomationListGroup) => ({
    folded: folds.value.includes(group),
    onToggle: () => {
      const asked = !folds.value.includes(group);
      folds.change((standing) => automationFoldsWith(standing, group, asked));
    },
  });

  return (
    <>
      {shown.narrow || (groups.length === 0 && finished.length === 0) ? null : (
        <AutomationListHeads managers={shown.managers !== undefined} more={!coarse} />
      )}
      {groups.map((group) => {
        const mine = group.automations.some((automation) => automation.mine === true);
        const allMine = group.automations.every((automation) => automation.mine === true);
        const name = automationOwnerName(group.owner, shown.workspace?.name, allMine);

        return (
          <AutomationGroupList
            key={group.owner}
            name={name}
            nameMasked={group.owner === AUTOMATION_SCOPE.WORKSPACE}
            headed
            glyph={
              <OwnerMark
                owner={group.owner}
                workspace={shown.workspace}
                mine={mine}
                size={OWNER_MARK_SIZE.INLINE}
              />
            }
            fold={fold(group.owner)}
            count={group.automations.length}
            phone={shown.narrow}
          >
            <AutomationGroupRows automations={group.automations} shown={shown} />
          </AutomationGroupList>
        );
      })}
      {finished.length === 0 ? null : (
        <AutomationGroupList
          name={AUTOMATION_FINISHED}
          nameMasked={false}
          headed
          glyph={<HistoryIcon />}
          fold={fold(AUTOMATION_LIST_GROUP.FINISHED)}
          count={finished.length}
          phone={shown.narrow}
        >
          <AutomationGroupRows automations={finished} shown={shown} />
        </AutomationGroupList>
      )}
    </>
  );
}

function listState(
  workspacesUnread: boolean,
  read: ReturnType<typeof useAutomations>["read"],
): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failure" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

function AutomationsHead({
  tasks,
  room,
  phoneStart,
  ordering,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
  ordering?: AutomationsOrdering | undefined;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const optionsAsk = useMenuAsk();
  const workspace = tasks.workspace;
  const openNew = () => door.open({ kind: AUTOMATIONS_PAGE.NEW });
  const drafts = useDraftWriter();

  const chief = useChiefOfStaff(workspace?.id, tasks.me, tasks.signedIn, tasks.agentsCarried).agent;

  const askChief =
    chief === undefined
      ? undefined
      : () => {
          drafts.update({ kind: DRAFT_PLACE.AGENT, taskId: null, agentId: chief.id }, (was) =>
            was.text.trimEnd().endsWith(ASK_CHIEF_FOR_AUTOMATION.trimEnd())
              ? was
              : { ...was, text: suggestedWords(was.text, ASK_CHIEF_FOR_AUTOMATION) },
          );
          tasks.placeLeave.arrive(() => tasks.agentView.onOpen(chief.id), askChiefComposer);
        };

  const narrow = room === SHELL_ROOM.NARROW;

  const options =
    ordering === undefined ? null : (
      <ViewOptions
        shown={tasks.shown}
        asked={narrow ? { ask: optionsAsk.ask } : undefined}
        groups={() => orderEntries(ordering)}
      />
    );

  return narrow ? (
    <>
      <PhoneHead
        place="automations"
        start={phoneStart}
        title={AUTOMATIONS}
        end={
          <>
            <Tooltip label={NEW_AUTOMATION} fixedCopy>
              <IconButton
                icon={<PlusIcon />}
                label={NEW_AUTOMATION}
                disabled={workspace === undefined}
                onClick={openNew}
              />
            </Tooltip>
            <PlaceMore
              thing="Automation list"
              shown={tasks.shown}
              groups={(opener) => [
                [
                  {
                    label: CREATE_WITH_AGENT,
                    icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
                    disabled: askChief === undefined,
                    onSelect: () => askChief?.(),
                  },
                ],
                ...(ordering === undefined
                  ? []
                  : [
                      [
                        {
                          label: VIEW_OPTIONS,
                          icon: <SlidersHorizontalIcon />,
                          opens: true,
                          onSelect: () => optionsAsk.onAsk(opener),
                        },
                      ],
                    ]),
                ...phoneFindGroups(),
              ]}
            />
          </>
        }
      />
      {options}
    </>
  ) : (
    <AutomationsToolbar>
      {options}
      <Tooltip label={workspace === undefined ? NO_WORKSPACE_HINT : undefined} fixedCopy>
        <Button
          variant={BUTTON_VARIANT.PRIMARY}
          disabled={askChief === undefined}
          focusableWhenDisabled
          onClick={askChief}
        >
          {CREATE_WITH_AGENT}
        </Button>
      </Tooltip>
      <Tooltip label={workspace === undefined ? NO_WORKSPACE_HINT : undefined} fixedCopy>
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<PlusIcon />}
          disabled={workspace === undefined}
          focusableWhenDisabled
          onClick={openNew}
        >
          New automation
        </Button>
      </Tooltip>
    </AutomationsToolbar>
  );
}

const SUGGESTIONS: readonly {
  readonly preset: AutomationPresetName;
  readonly glyph: React.ReactNode;
  readonly integration?: TriggerProvider;
}[] = [
  {
    preset: AUTOMATION_PRESET.MEMORY_DIGEST,
    glyph: <GLYPH.MEMORY />,
  },
  {
    preset: AUTOMATION_PRESET.RED_MAIN_TRIAGE,
    glyph: <GLYPH.CHECKS />,
  },
  {
    preset: AUTOMATION_PRESET.SENTRY_ALERT_INVESTIGATION,
    glyph: <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />,
    integration: TRIGGER_PROVIDER.SENTRY,
  },
];

interface SuggestionStanding {
  readonly needs?: SuggestionNeeds;
  readonly asks?: boolean;
}

function sentryNeeds(
  sentry: SentryOffer,
  workspace: Workspace | undefined,
): SuggestionStanding | undefined {
  const read = sentry.read;

  if (read === undefined || !read.configured) return undefined;

  if (read.installations.length > 0) return {};
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const mark = <ProviderMark provider={INTEGRATION_PROVIDER.SENTRY} />;

  return manages
    ? { needs: { mark, words: AUTOMATION_SUGGESTION_WORDS.CONNECT_SENTRY } }
    : { needs: { mark, words: AUTOMATION_SUGGESTION_WORDS.ASK_SENTRY }, asks: true };
}

function SuggestedAutomations({
  tasks,
  listed,
}: {
  tasks: TasksControl;
  listed: readonly AutomationSummary[];
}): React.JSX.Element | null {
  const door = useAutomationsDoor(tasks);
  const workspace = tasks.workspace;
  const sentry = useWorkspaceSentry(workspace?.id);

  const taken = new Set(
    listed.flatMap((automation) =>
      automation.mine === true || automation.scope === AUTOMATION_SCOPE.WORKSPACE
        ? [automation.preset]
        : [],
    ),
  );

  const cards = SUGGESTIONS.flatMap(({ preset, glyph, integration }) => {
    if (taken.has(preset)) return [];

    const standing: SuggestionStanding | undefined =
      integration === undefined ? {} : sentryNeeds(sentry, workspace);

    if (standing === undefined) return [];
    const filled = automationPreset(preset);

    const press = () => {
      if (standing.needs !== undefined) sentry.onInstall();
      door.open({ kind: AUTOMATIONS_PAGE.NEW, preset });
    };

    return [
      <SuggestionCard
        key={preset}
        glyph={glyph}
        name={filled.name}
        detail={filled.description}
        needs={standing.needs}
        disabled={workspace === undefined || standing.asks === true}
        onPress={press}
      />,
    ];
  });

  if (cards.length === 0) return null;

  return (
    <div className="automation-suggestions mt-page-section-gap">
      <SuggestionCards title={AUTOMATION_SUGGESTION_WORDS.SUGGESTED}>{cards}</SuggestionCards>
    </div>
  );
}

export function AutomationRows({
  listed,
  order,
  workspace,
  managers,
  narrow,
  onOpen,
  onDeleted,
}: {
  listed: readonly AutomationSummary[];
  order: AutomationsOrder;
  workspace: Workspace | undefined;
  managers?: readonly ListedAgent[] | undefined;
  narrow: boolean;
  onOpen: (automation: AutomationSummary) => void;
  onDeleted: (automationId: string) => void;
}): React.JSX.Element {
  const now = useMinute();

  return (
    <AutomationList
      groups={automationGroups(listed, order)}
      finished={finishedAutomations(listed)}
      workspace={workspace}
      managers={managers}
      now={now}
      narrow={narrow}
      onOpen={onOpen}
      onDeleted={onDeleted}
    />
  );
}

function ListPage({
  tasks,
  automations,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  automations: ReturnType<typeof useAutomations>;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const workspace = tasks.workspace;
  const workspacesRead = useWorkspacesRead();
  const { read, reload } = automations;
  const listed = read !== undefined && "automations" in read ? read.automations : [];
  const narrow = room === SHELL_ROOM.NARROW;
  const now = useMinute();
  const [typed, setTyped] = useState("");
  const search = narrow ? typed : "";
  const searching = searchTokens(search).length > 0;
  const found = automationsFound(listed, search, now);

  const { value: order, choose: onOrder } = useAccountChoice(
    VIEW_CHOICE_KEY.AUTOMATIONS_ORDER,
    null,
    DEFAULT_AUTOMATIONS_ORDER,
    useAppStateSlice(selectFixtureStaged) === true,
    useKeptLeaving(KEPT_ORDER),
  );

  const managers = useManagerChoices(workspace?.id);

  const workspacesUnread = workspace === undefined && workspacesRead.failed;

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      label="Automations"
      subject={workspace?.id}
      toolbar={
        <AutomationsHead
          tasks={tasks}
          room={room}
          phoneStart={phoneStart}
          ordering={{ order, onOrder }}
        />
      }
      filters={
        <AutomationsTabs tasks={tasks}>
          {narrow ? (
            <div className="automations-search basis-full">
              <SearchField
                label={AUTOMATION_PHONE_WORDS.SEARCH}
                placeholder={AUTOMATION_PHONE_WORDS.SEARCH}
                value={typed}
                onChange={setTyped}
                onClear={() => setTyped("")}
                onEscape={() => setTyped("")}
              />
            </div>
          ) : null}
        </AutomationsTabs>
      }
      intro={<PageIntro intro={INTRO.AUTOMATIONS} />}
      state={listState(workspacesUnread, read)}
      loadingLabel={READING_AUTOMATIONS}
      skeleton={<AutomationListSkeleton narrow={narrow} />}
      error={
        workspacesUnread ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.WORKSPACES_READ)}
            onRetry={workspacesRead.onRetry}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {WORKSPACES_UNREAD_LINE}
          </ErrorState>
        ) : (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.AUTOMATIONS_READ)}
            onRetry={reload}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {UNREAD_LINE}
          </ErrorState>
        )
      }
    >
      {searching && found.length === 0 ? (
        <EmptyState icon={<SearchIcon />}>{AUTOMATION_PHONE_WORDS.NO_MATCH}</EmptyState>
      ) : listed.length === 0 ? (
        <div className="automations-empty flex min-h-0 flex-1 flex-col before:flex-2 before:content-[''] after:flex-3 after:content-[''] [&>.ui-empty-state]:flex-none">
          <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}>
            {AUTOMATION_PHONE_WORDS.EMPTY}
          </EmptyState>
          <SuggestedAutomations tasks={tasks} listed={listed} />
        </div>
      ) : null}
      <AutomationRows
        listed={found}
        order={order}
        workspace={workspace}
        managers={managers}
        narrow={narrow}
        onOpen={(automation) =>
          door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: automation.id })
        }
        onDeleted={(automationId) =>
          door.open({ kind: AUTOMATIONS_PAGE.LIST, deleted: automationId })
        }
      />
      {listed.length === 0 || searching ? null : (
        <SuggestedAutomations tasks={tasks} listed={listed} />
      )}
    </CollectionPage>
  );
}

type AutomationsTabKind = typeof AUTOMATIONS_PAGE.LIST | typeof AUTOMATIONS_PAGE.RUNS;

function AutomationsTabs({
  tasks,
  children,
}: {
  tasks: TasksControl;
  children?: React.ReactNode;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const standing = useAutomationsPlace();
  const { read } = useWorkspaceRuns(tasks.workspace?.id);

  const tab =
    standing.place.kind === AUTOMATIONS_PAGE.RUNS ? AUTOMATIONS_PAGE.RUNS : AUTOMATIONS_PAGE.LIST;

  const tabs = [
    { value: AUTOMATIONS_PAGE.LIST, label: AUTOMATIONS },
    {
      value: AUTOMATIONS_PAGE.RUNS,
      label: AUTOMATIONS_TAB_WORDS[AUTOMATIONS_TAB.RUNS],
      count: runsCount(runningRuns(read), STATUS_TONE.WORKING),
    },
  ] as const;

  return (
    <>
      <ChoiceBar<AutomationsTabKind>
        label={AUTOMATIONS_TABS_HEARD.TABS}
        items={tabs}
        value={tab}
        look={CHOICE_BAR_LOOK.UNDERLINE}
        onChange={(kind) => door.open({ kind })}
      />
      {children}
    </>
  );
}

function runsState(workspacesUnread: boolean, read: WorkspaceRunsRead): CollectionState {
  if (workspacesUnread) return COLLECTION_STATE.ERROR;

  if (read === undefined) return COLLECTION_STATE.LOADING;

  return "failed" in read ? COLLECTION_STATE.ERROR : COLLECTION_STATE.READY;
}

function RunsPage({
  tasks,
  automations,
  shown,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  automations: ReturnType<typeof useAutomations>;
  shown: RunsShown;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const door = useAutomationsDoor(tasks);
  const route = useAutomationsOpen();
  const now = useMinute();
  const workspace = tasks.workspace;
  const { read, standing, reload } = useWorkspaceRuns(workspace?.id);
  const older = useWorkspaceOlderRuns(workspace?.id, read);
  const workspacesRead = useWorkspacesRead();

  const listed =
    automations.read !== undefined && "automations" in automations.read
      ? automations.read.automations
      : [];

  const mine = (automationId: string) =>
    listed.find((automation) => automation.id === automationId)?.mine !== false;

  const workspacesUnread = workspace === undefined && workspacesRead.failed;
  const runs = read !== undefined && "runs" in read ? read.runs : NO_RUNS;

  const drawnRuns = useMemo(() => shownRuns(runs, shown), [runs, shown]);

  useSurfaceOpenSpan({
    kind: SURFACE_KIND.AUTOMATIONS,
    subject: AUTOMATIONS_PAGE.RUNS,
    shown: tasks.shown,
    first: firstDrawOf(standing),
    failed: standing === HELD_STANDING.NEVER_FAILED || workspacesUnread,
    rows: drawnRuns.length,
  });

  const newAbove = useMemo(
    () => ({ keys: drawnRuns.map((run) => run.id), narrowing: shown }),
    [drawnRuns, shown],
  );

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      newAbove={newAbove}
      subject={workspace?.id}
      label={AUTOMATIONS}
      toolbar={<AutomationsHead tasks={tasks} room={room} phoneStart={phoneStart} />}
      filters={
        <AutomationsTabs tasks={tasks}>
          <ChoiceBar<RunsShown>
            label={AUTOMATIONS_TABS_HEARD.RUNS_SHOWN}
            items={runsShownChoices(read !== undefined && "runs" in read ? read.runs : [])}
            value={shown}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            onChange={(next) => {
              const under = route.standingInNow();

              if (under !== undefined)
                route.onOpen({ kind: AUTOMATIONS_PAGE.RUNS, shown: next }, under, true);
            }}
          />
        </AutomationsTabs>
      }
      state={runsState(workspacesUnread, read)}
      loadingLabel={READING_RUNS}
      skeleton={<RunsSkeleton />}
      error={
        workspacesUnread ? (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.WORKSPACES_READ)}
            onRetry={workspacesRead.onRetry}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {WORKSPACES_UNREAD_LINE}
          </ErrorState>
        ) : (
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ)}
            onRetry={reload}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
          >
            {RUNS_UNREAD_LINE}
          </ErrorState>
        )
      }
    >
      {read !== undefined && "runs" in read ? (
        <WorkspaceRuns
          runs={read.runs}
          older={older}
          shown={shown}
          mine={mine}
          now={now}
          onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
          onOpenAutomation={(automationId) =>
            door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId })
          }
        />
      ) : null}
    </CollectionPage>
  );
}

const AUTOMATIONS_PLACE = "Automations";
const AUTOMATIONS_PLACE_NAME = "automations";

function backBar(onBack: () => void, phone: boolean): ToolbarProps {
  const back = (
    <BackButton
      label={AUTOMATIONS_PLACE}
      place={AUTOMATIONS_PLACE_NAME}
      onBack={onBack}
      keys={commandKeys(APP_COMMAND.BACK)}
    />
  );

  if (phone) return phoneBar({ place: "automation", start: back, end: null });

  return { lead: back, start: TOOLBAR_INSET.COLUMN };
}

function AutomationAbsentPage({
  onBack,
  phone,
  children,
}: {
  onBack: () => void;
  phone: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      label="Automation"
      toolbar={<Toolbar {...backBar(onBack, phone)} />}
    >
      {children}
    </DetailPage>
  );
}

function UnreadPage({
  line,
  onBack,
  onRetry,
  phone,
}: {
  line: string;
  onBack: () => void;
  onRetry: () => void;
  phone: boolean;
}): React.JSX.Element {
  return (
    <AutomationAbsentPage onBack={onBack} phone={phone}>
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.AUTOMATION_READ)}
        onRetry={onRetry}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        {line}
      </ErrorState>
    </AutomationAbsentPage>
  );
}

function GonePage({ onBack, phone }: { onBack: () => void; phone: boolean }): React.JSX.Element {
  return <NotFound thing={NOT_FOUND_THING.AUTOMATION} bar={backBar(onBack, phone)} />;
}

export function AutomationsPage({
  tasks,
  room,
  phoneStart = null,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart?: React.ReactNode;
}): React.JSX.Element {
  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <AutomationsPages tasks={tasks} room={room} phoneStart={phoneStart} />
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

const SENTRY_UNREAD: SentryOffer = {
  read: undefined,
  failed: false,
  onRetry: () => undefined,
  installing: false,
  refusal: undefined,
  onInstall: () => undefined,
};

function useWorkspaceSentry(workspaceId: string | undefined): SentryOffer {
  const installSentry = useMutation(actMutation(ACT_KIND.WORKSPACE_SENTRY_INSTALL));
  const { held, retry } = useTransportLiveRead(workspaceIntegrationsQuery(workspaceId));
  const read = heldValue(held)?.sentry;
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;
  const installing = installSentry.isPending;
  const refusal = installSentry.error?.message;

  const onInstall = () => {
    if (installing || workspaceId === undefined) return;
    installSentry.mutate({ workspaceId });
  };

  return { read, failed, onRetry: retry, installing, refusal, onInstall };
}

function useWorkspaceSlack(workspaceId: string): SlackOffer {
  const slack = heldValue(useRead(workspaceIntegrationsQuery(workspaceId)))?.slack;
  const connecting = useSlackConnect(workspaceId);

  return { connected: slack === undefined ? undefined : slack.team !== undefined, connecting };
}

function useWorkspaceLinear(workspaceId: string): WorkspaceLinear | undefined {
  return heldValue(useRead(workspaceIntegrationsQuery(workspaceId)))?.linear;
}

function WorkspaceEditor({
  workspaceId,
  editor,
}: {
  workspaceId: string;
  editor: (
    sentry: SentryOffer,
    slack: SlackOffer | undefined,
    linear: WorkspaceLinear | undefined,
  ) => React.JSX.Element;
}): React.JSX.Element {
  return editor(
    useWorkspaceSentry(workspaceId),
    useWorkspaceSlack(workspaceId),
    useWorkspaceLinear(workspaceId),
  );
}

function useAutomationsOpenSpan(
  place: AutomationsPlace,
  shown: boolean,
  { read, standing }: ReturnType<typeof useAutomations>,
  workspacesFailed: boolean,
): void {
  const listed = read !== undefined && "automations" in read ? read.automations : undefined;
  const editing = place.kind === AUTOMATIONS_PAGE.EDIT ? place.automationId : undefined;
  const gone = editing !== undefined && listed?.some(({ id }) => id === editing) === false;
  const first = listed === undefined || gone ? undefined : firstDrawOf(standing);

  useSurfaceOpenSpan({
    kind: SURFACE_KIND.AUTOMATIONS,
    subject: place.kind === AUTOMATIONS_PAGE.RUNS ? undefined : (editing ?? place.kind),
    shown,
    first: place.kind === AUTOMATIONS_PAGE.NEW ? FIRST_DRAW.STORED : first,
    failed: gone || standing === HELD_STANDING.NEVER_FAILED || (workspacesFailed && !listed),
    rows: place.kind === AUTOMATIONS_PAGE.LIST ? (listed?.length ?? 0) : 1,
  });
}

function AutomationsPages({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const collections = useTaskListCollections();
  const door = useAutomationsDoor(tasks);
  const standing = useAutomationsPlace();
  const workspace = tasks.workspace;
  const automations = useAutomations(workspace?.id);
  const workspacesRead = useWorkspacesRead();
  const [made, setMade] = useState<{ automationId: string; editor: string } | undefined>(undefined);

  const keptProposal = useProposedAutomation(
    standing.place.kind === AUTOMATIONS_PAGE.NEW ? standing.place.proposal : undefined,
  );

  const [newTarget, setNewTarget] = useState<string | undefined>(
    standing.place.kind === AUTOMATIONS_PAGE.NEW ? standing.place.target : undefined,
  );

  const { place } = standing;
  useAutomationsOpenSpan(place, tasks.shown, automations, workspacesRead.failed);
  const narrow = room === SHELL_ROOM.NARROW;
  const back = () => door.back();
  const standingId = place.kind === AUTOMATIONS_PAGE.EDIT ? place.automationId : undefined;
  const asksEditor = place.kind === AUTOMATIONS_PAGE.EDIT && place.editor === true;

  const [editorHeld, setEditorHeld] = useState<string | undefined>(undefined);

  const editorKept = asksEditor
    ? undefined
    : !narrow || editorHeld === standingId
      ? standingId
      : place.kind === AUTOMATIONS_PAGE.NEW
        ? editorHeld
        : undefined;

  if (editorKept !== editorHeld) setEditorHeld(editorKept);

  const drawsDetail =
    narrow &&
    standingId !== undefined &&
    !asksEditor &&
    !standing.runs &&
    editorKept !== standingId;

  const crumbBack = !narrow
    ? () => door.open()
    : asksEditor
      ? () => door.back({ kind: AUTOMATIONS_PAGE.EDIT, automationId: place.automationId })
      : back;

  const finishEditing = () => {
    setEditorHeld(undefined);

    if (asksEditor) crumbBack();
  };

  if (place.kind === AUTOMATIONS_PAGE.LIST) {
    return <ListPage tasks={tasks} automations={automations} room={room} phoneStart={phoneStart} />;
  }

  if (place.kind === AUTOMATIONS_PAGE.RUNS) {
    return (
      <RunsPage
        tasks={tasks}
        automations={automations}
        shown={place.shown ?? RUNS_SHOWN.ALL}
        room={room}
        phoneStart={phoneStart}
      />
    );
  }

  const { read, reload } = automations;

  if (workspace === undefined && workspacesRead.failed) {
    return (
      <UnreadPage
        line={WORKSPACES_UNREAD_LINE}
        onBack={back}
        onRetry={workspacesRead.onRetry}
        phone={room === SHELL_ROOM.NARROW}
      />
    );
  }

  if (read !== undefined && "failure" in read) {
    return (
      <UnreadPage
        line={UNREAD_LINE}
        onBack={back}
        onRetry={reload}
        phone={room === SHELL_ROOM.NARROW}
      />
    );
  }

  const listedAutomations = read === undefined ? [] : read.automations;

  const opened =
    place.kind === AUTOMATIONS_PAGE.EDIT
      ? listedAutomations.find((automation) => automation.id === place.automationId)
      : undefined;

  const offersOwner = workspace !== undefined && tasks.workspaces[0]?.id !== workspace.id;

  if (place.kind === AUTOMATIONS_PAGE.EDIT && opened === undefined) {
    return read === undefined && drawsDetail ? (
      <AutomationDetailSkeleton onBack={back} />
    ) : read === undefined ? (
      <AutomationPageSkeleton room={room} offersOwner={offersOwner} onBack={crumbBack} />
    ) : (
      <GonePage onBack={back} phone={room === SHELL_ROOM.NARROW} />
    );
  }

  if (drawsDetail && opened !== undefined) {
    return (
      <AutomationDetail
        key={opened.id}
        automation={opened}
        workspace={workspace}
        shown={tasks.shown}
        onBack={back}
        onEdit={() =>
          door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: opened.id, editor: true })
        }
        onAllRuns={() => tasks.onAutomationRuns(true)}
        onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
        onDeleted={(automationId) =>
          door.open({ kind: AUTOMATIONS_PAGE.LIST, deleted: automationId })
        }
      />
    );
  }

  const editing =
    opened === undefined || opened.id === made?.automationId ? AUTOMATIONS_PAGE.NEW : opened.id;

  const preset = place.kind === AUTOMATIONS_PAGE.NEW ? place.preset : undefined;

  const asked = place.kind === AUTOMATIONS_PAGE.NEW ? place.target : newTarget;

  if (asked !== newTarget) setNewTarget(asked);
  const target = editing === AUTOMATIONS_PAGE.NEW ? asked : undefined;
  const proposed = editing === AUTOMATIONS_PAGE.NEW ? keptProposal : undefined;

  const editorKey =
    opened !== undefined && opened.id === made?.automationId
      ? made.editor
      : (proposed?.subject ?? editing);

  const editor = (
    sentry: SentryOffer,
    slack: SlackOffer | undefined,
    linear: WorkspaceLinear | undefined,
  ) => (
    <Fragment key={target}>
      <AutomationEditor
        key={editorKey}
        automation={opened}
        preset={preset}
        target={target}
        proposed={proposed}
        workspace={workspace}
        offersOwner={offersOwner}
        repositories={tasks.newTask.repositoriesIn(workspace?.id)}
        writes={automations}
        backName={asksEditor ? opened?.name : undefined}
        onBack={crumbBack}
        onOpenAgent={(agentId) => openRunAgent(tasks, collections, agentId)}
        linked={place.kind === AUTOMATIONS_PAGE.EDIT ? place : undefined}
        placeLeave={tasks.placeLeave}
        room={room}
        runsShown={standing.runs}
        onRuns={tasks.onAutomationRuns}
        sentry={sentry}
        slack={slack}
        linear={linear}
        onDeleted={(automationId) =>
          door.open({ kind: AUTOMATIONS_PAGE.LIST, deleted: automationId })
        }
        onCreated={(automationId) => {
          setMade({ automationId, editor: editorKey });
          setEditorHeld(automationId);
          door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId, created: true });
        }}
        onFinished={narrow ? finishEditing : undefined}
      />
    </Fragment>
  );

  return (
    <Fragment key={workspace?.id}>
      {workspace === undefined ? (
        editor(SENTRY_UNREAD, undefined, undefined)
      ) : (
        <WorkspaceEditor workspaceId={workspace.id} editor={editor} />
      )}
    </Fragment>
  );
}
