import type { ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  HOME_RUN,
  type HomeGroups,
  type HomeRun,
  homeGroups,
  homePinnedGroup,
  homeRunsCount,
  UNREAD_HEAD,
} from "@repo/features/home-groups-model";
import { PERSON_PAGE_WORDS } from "@repo/features/person-page-words";
import { SEARCH_SCOPE, searchPlaceholder } from "@repo/features/search-found-model";
import { searchTokens } from "@repo/features/search-tokens";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  ASSIGNED_TO,
  ASSIGNED_TO_WORDS,
  type AssignedTo,
  childTaskCounts,
  DEFAULT_TASK_LIST_VIEW,
  TASK_LIST_VIEW_WORDS,
  type TaskListView,
  tasksHeadOf,
} from "@repo/features/task-list-model";
import {
  searchedTasks,
  type TaskTreeGroup,
  taskReadsUnread,
  taskRowFace,
  taskTree,
  type VisibleTaskRow,
  visibleTaskRows,
} from "@repo/features/task-tree-model";
import type { TaskStanding, TaskSummary } from "@repo/features/task-wire";
import { TASKS_PAGE_VIEW, type TasksPageView } from "@repo/features/tasks-page-model";
import { SIDEBAR_TASK_GROUPING, VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import {
  loadingWords,
  NO_RESULTS_HINT,
  noResultsForWords,
  REFRESH_FAILED_WORDS,
  readFailedWords,
  TERM,
} from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import {
  CloseIcon,
  CollectionPage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  GAP,
  GroupHeader,
  IconButton,
  MENU_ITEM_MARK,
  PAGE_FRAME,
  PAGE_WIDTH,
  SearchField,
  SearchIcon,
  Stack,
  usePageScroll,
} from "@repo/ui";
import { raiseKeyboard } from "@repo/ui/command";
import { GLYPH, KanbanIcon, ListFilterIcon, ListIcon, SlidersHorizontalIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type CSSProperties, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { readFailedShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { useMemberDirectory } from "../member-directory.js";
import { memberRows } from "../member-rows.js";
import { focusSearchField } from "../search-field.js";
import { useSteadyDoor } from "../steady-door.js";
import { useManagerNameOf } from "../tasks/manager-name.js";
import { usePins } from "../tasks/use-pin-writes.js";
import { useServiceTaskSearch } from "../tasks/use-service-task-search.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useManagerAgents, useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { type KeptEarlier, useAccountChoice } from "../view-choices.js";
import type { MenuEntry } from "./action-menu.js";
import { AGENT_ROW_CELLS, AGENT_ROW_LOOK } from "./agent-list-row.js";
import { type FoldedGroups, useFoldedGroups } from "./folded-groups.js";
import { ManagerRow } from "./manager-row.js";
import { nestsOf } from "./nested-rows.js";
import { NewTaskInButton } from "./new-task-button.js";
import { PlaceMore } from "./phone-head.js";
import { QuickAddLines, rowQuickAddLine, useQuickAdd } from "./quick-add.js";
import { groupCount, sidebarFold } from "./sidebar-fold.js";
import { type OpenedTask, openedTaskOf, type TaskRowTab, useTaskRowTab } from "./task-actions.js";
import { TaskListRow } from "./task-list-row.js";
import {
  TASK_ROW_CELL,
  TASK_ROW_EDGES,
  type TaskRowCell,
  TaskRows,
  taskRowFit,
  VirtualTaskRows,
} from "./task-row.js";
import { useStandingDoor } from "./task-row-parts.js";
import { collectionState, FILTER, FILTERED, TasksEmpty } from "./tasks-page-options.js";
import { VIEW_OPTIONS } from "./view-options.js";

const TASKS = "Tasks";

const SEARCH = { OPEN: "Search tasks", CLOSE: "Close search" } as const;

const TREE_CELLS: readonly TaskRowCell[] = [
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.SUB_TASKS,
  TASK_ROW_CELL.AGENTS,
  TASK_ROW_CELL.ASSIGNEE,
  TASK_ROW_CELL.UPDATED,
];

const FOUND_CELLS: readonly TaskRowCell[] = [
  TASK_ROW_CELL.KEY,
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.ASSIGNEE,
  TASK_ROW_CELL.UPDATED,
];

const DEFAULT_CHOICE = { ...DEFAULT_TASK_LIST_VIEW, grouping: SIDEBAR_TASK_GROUPING.NONE };

const NOTHING_KEPT: KeptEarlier<never> = [undefined, () => undefined];

const NO_MANAGERS: readonly ListedAgent[] = [];

export interface PhoneTaskView {
  readonly view: TaskListView;
  readonly onView: (part: Partial<TaskListView>) => void;
}

export function usePhoneTaskView(workspaceId: string | undefined, staged: boolean): PhoneTaskView {
  const { value, choose } = useAccountChoice(
    VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW,
    workspaceId,
    DEFAULT_CHOICE,
    staged,
    NOTHING_KEPT,
  );

  return {
    view: value,
    onView: (part) => choose({ ...value, ...part, grouping: SIDEBAR_TASK_GROUPING.NONE }),
  };
}

function sameAssignedTo(a: AssignedTo, b: AssignedTo): boolean {
  if (a.kind !== ASSIGNED_TO.MEMBER || b.kind !== ASSIGNED_TO.MEMBER) return a.kind === b.kind;

  return a.userId === b.userId;
}

function usePhoneTaskViewEntries(
  phoneView: PhoneTaskView | undefined,
  shared: boolean,
): readonly MenuEntry[] {
  const { members, readerId } = useMemberDirectory();

  if (phoneView === undefined) return [];
  const { view, onView } = phoneView;

  const press = (assignedTo: AssignedTo) => ({
    checked: sameAssignedTo(view.assignedTo, assignedTo),
    onSelect: () => onView({ assignedTo }),
  });

  const finished: MenuEntry = {
    label: TASK_LIST_VIEW_WORDS.SHOW_COMPLETED_SUB_TASKS,
    icon: <GLYPH.SUB_TASK />,
    checked: view.finishedSubTasks,
    mark: MENU_ITEM_MARK.SWITCH,
    stays: true,
    onSelect: () => onView({ finishedSubTasks: !view.finishedSubTasks }),
  };

  if (!shared) return [finished];

  return [
    finished,
    {
      label: ASSIGNED_TO_WORDS.HEAD,
      icon: <GLYPH.PERSON />,
      items: [
        ...([ASSIGNED_TO.ME, ASSIGNED_TO.FOLLOWING, ASSIGNED_TO.ANYONE] as const).map((kind) => ({
          label: ASSIGNED_TO_WORDS[kind],
          ...press({ kind }),
        })),
        ...memberRows(members, readerId)
          .filter(({ member }) => member.userId !== readerId)
          .map(({ member, label, icon, detail }) => ({
            key: member.userId,
            label,
            detail,
            icon: <ReplayPrivate>{icon}</ReplayPrivate>,
            replayMasked: true,
            ...press({ kind: ASSIGNED_TO.MEMBER, userId: member.userId }),
          })),
      ],
    },
  ];
}

export function PhoneTasksMore({
  shown,
  view,
  onView,
  listView,
  shared,
  filtered,
  onFilter,
  onOptions,
}: {
  shown: boolean;
  view: TasksPageView;
  onView: (view: TasksPageView) => void;
  listView: PhoneTaskView | undefined;
  shared: boolean;
  filtered: boolean;
  onFilter: (opener: HTMLElement) => void;
  onOptions: (opener: HTMLElement) => void;
}): React.JSX.Element {
  const viewEntries = usePhoneTaskViewEntries(listView, shared);

  const viewItem = (value: TasksPageView, label: string, icon: React.JSX.Element) => ({
    label,
    icon,
    checked: view === value,
    onSelect: () => onView(value),
  });

  return (
    <PlaceMore
      thing="Task list"
      shown={shown}
      groups={(opener) => [
        ...(viewEntries.length === 0 ? [] : [viewEntries]),
        [
          viewItem(TASKS_PAGE_VIEW.LIST, "List", <ListIcon />),
          viewItem(TASKS_PAGE_VIEW.BOARD, "Columns", <KanbanIcon />),
        ],
        [
          {
            label: FILTER,
            icon: <ListFilterIcon />,
            detail: filtered ? FILTERED : undefined,
            opens: true,
            onSelect: () => onFilter(opener),
          },
          ...(listView === undefined
            ? [
                {
                  label: VIEW_OPTIONS,
                  icon: <SlidersHorizontalIcon />,
                  opens: true,
                  onSelect: () => onOptions(opener),
                },
              ]
            : []),
        ],
      ]}
    />
  );
}

export function PhoneTasksSearchButton({
  search,
  onSearch,
}: {
  search: string | undefined;
  onSearch: (search: string | undefined) => void;
}): React.JSX.Element {
  if (search !== undefined) {
    return (
      <IconButton icon={<CloseIcon />} label={SEARCH.CLOSE} onClick={() => onSearch(undefined)} />
    );
  }

  return (
    <IconButton
      icon={<SearchIcon />}
      label={SEARCH.OPEN}
      onClick={() => {
        raiseKeyboard();
        onSearch("");
      }}
    />
  );
}

function PhoneTasksSearchField({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (search: string | undefined) => void;
}): React.JSX.Element {
  const id = useId();
  const seek = useSteadyDoor(() => (search === "" ? focusSearchField(id) : undefined));
  useEffect(() => seek(), [seek]);

  return (
    <SearchField
      id={id}
      label={SEARCH.OPEN}
      placeholder={searchPlaceholder(SEARCH_SCOPE.TASKS)}
      value={search}
      onChange={onSearch}
      onClear={() => onSearch("")}
      onEscape={() => onSearch(undefined)}
    />
  );
}

function quickAddStanding(
  assignedTo: AssignedTo,
  readerId: string | undefined,
): TaskStanding | undefined {
  switch (assignedTo.kind) {
    case ASSIGNED_TO.ME:
      return readerId === undefined ? undefined : { assigneeId: readerId };
    case ASSIGNED_TO.MEMBER:
      return { assigneeId: assignedTo.userId };
    case ASSIGNED_TO.ANYONE:
      return {};
    case ASSIGNED_TO.FOLLOWING:
      return undefined;
  }
}

interface RowsControl {
  readonly tasks: TasksControl;
  readonly rowTab: TaskRowTab;
  readonly opened: OpenedTask | undefined;
  readonly folds: FoldedGroups;
  readonly fit: CSSProperties;
  readonly subTasks: ReturnType<typeof childTaskCounts>;
  readonly onStanding: (task: TaskSummary, standing: TaskStanding) => void;
}

function PhoneTaskRows({
  label,
  rows,
  cells = TREE_CELLS,
  control,
}: {
  label: string;
  rows: readonly VisibleTaskRow[];
  cells?: readonly TaskRowCell[];
  control: RowsControl;
}): React.JSX.Element {
  const { tasks, rowTab, opened, folds, fit, subTasks, onStanding } = control;
  const { scroller, shiftedBy } = usePageScroll();
  const finding = useFindOpen();
  const keys = useMemo(() => rows.map(({ row }) => row.task.id), [rows]);
  const nests = useMemo(() => nestsOf(rows.map(({ row }) => row)), [rows]);

  return (
    <VirtualTaskRows
      label={label}
      cells={cells}
      more={false}
      edges={TASK_ROW_EDGES.UNCHOSEN}
      scroller={scroller}
      shiftedBy={shiftedBy}
      keys={keys}
      overscan={finding ? keys.length : undefined}
      fit={fit}
    >
      {(index, place) => {
        const visible = rows[index];

        if (visible === undefined) return null;
        const { row, hasChildren, open } = visible;
        const { task, depth } = row;

        return (
          <TaskListRow
            key={task.id}
            place={place}
            tasks={rowTab}
            task={task}
            opened={opened?.task.id === task.id ? opened : undefined}
            workspaceName={tasks.workspace?.name ?? ""}
            cells={cells}
            assigneeHeld={taskRowFace(task, tasks.me, tasks.workspace?.memberCount) === undefined}
            subTasks={subTasks.get(task.id)}
            chosen={undefined}
            more={false}
            unread={taskReadsUnread(task)}
            depth={depth}
            nest={nests[index]}
            fold={
              hasChildren
                ? {
                    open,
                    onOpenChange: () => folds.toggleTask(task.id),
                    label: `Sub-tasks of ${task.name}`,
                  }
                : undefined
            }
            onOpen={() => tasks.onSelect(task.id)}
            onStanding={(standing) => onStanding(task, standing)}
          />
        );
      }}
    </VirtualTaskRows>
  );
}

function PhoneManagerRows({
  agent,
  control,
}: {
  agent: ListedAgent;
  control: RowsControl;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const { tasks, fit } = control;
  const { scroller, shiftedBy } = usePageScroll();
  const agents = useManagerAgents(tasks.agents);

  return (
    <VirtualTaskRows
      label={nameOf(agent, tasks.agents.models)}
      cells={AGENT_ROW_CELLS}
      more={false}
      edges={TASK_ROW_EDGES.UNCHOSEN}
      scroller={scroller}
      shiftedBy={shiftedBy}
      keys={[agent.id]}
      fit={fit}
    >
      {(_, place) => (
        <ManagerRow
          agent={agent}
          agents={agents}
          me={tasks.me}
          shown={tasks.shown}
          more={false}
          current={false}
          chosen={undefined}
          place={place}
          look={AGENT_ROW_LOOK.LIST}
          onOpen={tasks.agentView.onOpen}
        />
      )}
    </VirtualTaskRows>
  );
}

function FoldedRows({
  label,
  rows,
  control,
}: {
  label: string;
  rows: TaskTreeGroup["rows"];
  control: RowsControl;
}): React.JSX.Element | null {
  const { taskOpened } = control.folds;

  const visible = useMemo(
    () =>
      visibleTaskRows(
        rows,
        new Set(rows.map(({ task }) => task.id).filter((id) => taskOpened(id))),
      ),
    [rows, taskOpened],
  );

  return visible.length === 0 ? null : (
    <PhoneTaskRows label={label} rows={visible} control={control} />
  );
}

function HomeRuns({
  label,
  runs,
  control,
}: {
  label: string;
  runs: readonly HomeRun<ListedAgent>[];
  control: RowsControl;
}): React.JSX.Element {
  return (
    <>
      {runs.map((run, at) =>
        run.kind === HOME_RUN.MANAGER ? (
          <PhoneManagerRows key={run.agent.id} agent={run.agent} control={control} />
        ) : (
          <FoldedRows key={at} label={label} rows={run.rows} control={control} />
        ),
      )}
    </>
  );
}

function PhoneSection({
  label,
  masked = false,
  count,
  folded,
  onToggle,
  actions,
  children,
}: {
  label: string;
  masked?: boolean;
  count: number;
  folded: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section aria-label={label}>
      <GroupHeader
        label={masked ? <ReplayPrivate>{label}</ReplayPrivate> : label}
        count={groupCount(count)}
        fold={sidebarFold(folded, onToggle)}
        actions={actions}
      >
        {children}
      </GroupHeader>
    </section>
  );
}

function MyTasksSection({
  home,
  assignedTo,
  control,
}: {
  home: HomeGroups<ListedAgent>;
  assignedTo: AssignedTo;
  control: RowsControl;
}): React.JSX.Element {
  const { tasks, folds } = control;
  const { tree } = home;
  const standing = quickAddStanding(assignedTo, tasks.me);
  const quick = useQuickAdd(tasks, standing === undefined ? {} : { standing });

  const count = [...tree.sections, ...tree.tasks].reduce(
    (sum, group) => sum + group.rows.length,
    0,
  );

  const add = () => {
    if (folds.tasksFolded) folds.toggleTasks();
    quick.open();
  };

  return (
    <PhoneSection
      label={tree.tasksHead}
      masked={assignedTo.kind === ASSIGNED_TO.MEMBER}
      count={count}
      folded={folds.tasksFolded}
      onToggle={folds.toggleTasks}
      actions={
        standing === undefined || !tasks.signedIn ? undefined : (
          <NewTaskInButton label={`New task in ${tree.tasksHead}`} onPress={add} />
        )
      }
    >
      <Stack gap={GAP.SECTION}>
        {quick.shown ? (
          <TaskRows
            label={`New task in ${tree.tasksHead}`}
            cells={TREE_CELLS}
            more={false}
            edges={TASK_ROW_EDGES.UNCHOSEN}
            fit={control.fit}
          >
            <QuickAddLines quick={quick} line={rowQuickAddLine(TREE_CELLS)} />
          </TaskRows>
        ) : null}
        {tree.sections.map((group) => (
          <PhoneSection
            key={group.key}
            label={group.title ?? ""}
            masked
            count={group.rows.length}
            folded={folds.sectionFolded(group.key)}
            onToggle={() => folds.toggleSection(group.key)}
          >
            <FoldedRows label={group.title ?? ""} rows={group.rows} control={control} />
          </PhoneSection>
        ))}
        {tree.tasks.map((group) => (
          <FoldedRows key={group.key} label={tree.tasksHead} rows={group.rows} control={control} />
        ))}
      </Stack>
    </PhoneSection>
  );
}

function TreeSections({
  home,
  assignedTo,
  control,
}: {
  home: HomeGroups<ListedAgent>;
  assignedTo: AssignedTo;
  control: RowsControl;
}): React.JSX.Element {
  const { folds } = control;
  const [unreadFolded, setUnreadFolded] = useState(false);
  const pinned = homePinnedGroup(home);
  const { following } = home.tree;

  return (
    <Stack gap={GAP.SECTION}>
      {home.unread.length === 0 ? null : (
        <PhoneSection
          label={UNREAD_HEAD}
          count={homeRunsCount(home.unread)}
          folded={unreadFolded}
          onToggle={() => setUnreadFolded((was) => !was)}
        >
          <HomeRuns label={UNREAD_HEAD} runs={home.unread} control={control} />
        </PhoneSection>
      )}
      {pinned?.title === undefined ? null : (
        <PhoneSection
          label={pinned.title}
          count={homeRunsCount(home.pinned)}
          folded={folds.pinnedFolded}
          onToggle={folds.togglePinned}
        >
          <HomeRuns label={pinned.title} runs={home.pinned} control={control} />
        </PhoneSection>
      )}
      {following?.title === undefined ? null : (
        <PhoneSection
          label={following.title}
          count={following.rows.length}
          folded={folds.followingFolded}
          onToggle={folds.toggleFollowing}
        >
          <FoldedRows label={following.title} rows={following.rows} control={control} />
        </PhoneSection>
      )}
      <MyTasksSection home={home} assignedTo={assignedTo} control={control} />
    </Stack>
  );
}

const NO_FOLDS: ReadonlySet<string> = new Set();

function FoundTasks({
  search,
  found,
  control,
}: {
  search: string;
  found: readonly TaskSummary[];
  control: RowsControl;
}): React.JSX.Element {
  const rows = useMemo(
    () =>
      visibleTaskRows(
        found.map((task) => ({ task, depth: 0, open: undefined })),
        NO_FOLDS,
      ),
    [found],
  );

  if (rows.length === 0) {
    return (
      <ReplayPrivate>
        <EmptyState icon={<GLYPH.SEARCH />} title={noResultsForWords(search)}>
          {NO_RESULTS_HINT}
        </EmptyState>
      </ReplayPrivate>
    );
  }

  return <PhoneTaskRows label={TASKS} rows={rows} cells={FOUND_CELLS} control={control} />;
}

export function PhoneTasksList({
  tasks,
  listed,
  view,
  search,
  onSearch,
  staged,
  toolbar,
}: {
  tasks: TasksControl;
  listed: readonly TaskSummary[];
  view: TaskListView;
  search: string | undefined;
  onSearch: (search: string | undefined) => void;
  staged: boolean;
  toolbar: ReactNode;
}): React.JSX.Element {
  const { taskAgentPins, taskSections } = usePins(tasks.typedNamesNow);
  const { members } = useMemberDirectory();
  const folds = useFoldedGroups(staged);
  const workspaceId = tasks.workspace?.id;
  const workspaceName = tasks.workspace?.name ?? "";
  const shared = (tasks.workspace?.memberCount ?? 1) > 1;

  const { managers = NO_MANAGERS } = useWorkspaceManagers(
    workspaceId,
    tasks.signedIn,
    tasks.agentsCarried,
  );

  const tasksHead = tasksHeadOf(
    view.assignedTo,
    shared,
    tasks.me,
    (userId) =>
      members?.find((member) => member.userId === userId)?.name ??
      listed.find((task) => task.assignee?.userId === userId)?.assignee?.name ??
      PERSON_PAGE_WORDS.FORMER,
  );

  const home = useMemo(
    () =>
      homeGroups({
        tree: taskTree({
          view: { tasks: listed, taskSections },
          workspaceId,
          readerId: tasks.me,
          tasksHead,
          treeView: view,
        }),
        managers,
        pins: taskAgentPins,
      }),
    [listed, taskSections, workspaceId, tasks.me, tasksHead, view, managers, taskAgentPins],
  );

  const nothing = listed.length === 0 && home.unread.length === 0 && home.pinned.length === 0;

  const sought = search ?? "";
  const tokens = useMemo(() => searchTokens(sought), [sought]);
  useServiceTaskSearch(sought, tasks.shown && tasks.listRead);

  const found = useMemo(
    () => searchedTasks({ tasks: listed, workspaceId, workspaceName, tokens }),
    [listed, workspaceId, workspaceName, tokens],
  );

  const standingDoor = useStandingDoor(tasks);
  const onStanding = useSteadyDoor(standingDoor.set);
  const rowTab = useTaskRowTab(tasks);
  const { region, agents } = tasks;
  const opened = useMemo(() => openedTaskOf({ region, agents }), [region, agents]);
  const subTasks = useMemo(() => childTaskCounts(listed), [listed]);

  const fit = useMemo(
    () =>
      taskRowFit(
        found.map((task) => ({
          key: task.number === undefined ? undefined : taskKey(workspaceName, task.number),
        })),
      ),
    [found, workspaceName],
  );

  const control: RowsControl = { tasks, rowTab, opened, folds, fit, subTasks, onStanding };

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      width={PAGE_WIDTH.FULL}
      subject={workspaceId}
      label={TASKS}
      toolbar={toolbar}
      filters={
        search === undefined ? undefined : (
          <div className="min-w-0 flex-1">
            <PhoneTasksSearchField search={search} onSearch={onSearch} />
          </div>
        )
      }
      state={collectionState(tasks, nothing)}
      loadingLabel={loadingWords(TERM.TASK.many)}
      empty={<TasksEmpty icon={<EntityGlyph kind={ENTITY_KIND.BOARD} />} />}
      error={
        <ErrorState
          failure={readFailedShown(FAILURE_SURFACE.TASKS_READ, tasks.listFailure)}
          onRetry={tasks.onRetryList}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {readFailedWords(`your ${TERM.TASK.many}`)}
        </ErrorState>
      }
    >
      {tasks.listFailed ? (
        <ErrorState
          failure={readFailedShown(FAILURE_SURFACE.TASKS_REFRESH, tasks.listFailure)}
          onRetry={tasks.onRetryList}
        >
          {REFRESH_FAILED_WORDS}
        </ErrorState>
      ) : null}
      {tokens.length > 0 ? (
        <FoundTasks search={sought} found={found} control={control} />
      ) : (
        <TreeSections home={home} assignedTo={view.assignedTo} control={control} />
      )}
      {standingDoor.dialog}
    </CollectionPage>
  );
}
