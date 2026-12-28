import {
  filteredFields,
  settledMillisPaged,
  TASKS_PAGE_VIEW,
  type TasksDisplay,
  type TasksPageView,
} from "@repo/features/tasks-page-model";
import { CHOICE_BAR_LOOK, CHOICE_BAR_SIZE, ChoiceBar, Toolbar } from "@repo/ui";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { NAMED_ORDER, useNamedTasks } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { PhoneHead, useMenuAsk } from "./phone-head.js";
import {
  PhoneTasksList,
  PhoneTasksMore,
  PhoneTasksSearchButton,
  usePhoneTaskView,
} from "./phone-tasks.js";
import { TasksBoard } from "./tasks-board.js";
import { TasksList } from "./tasks-list.js";
import { INITIAL_DISPLAY, useTasksPageChoices } from "./tasks-page-choices.js";
import type { TasksPageHeld } from "./tasks-page-held.js";
import { useGroupedManagers } from "./tasks-page-managers.js";
import { TasksFilterButton, TasksFilterChips, TasksViewOptions } from "./tasks-page-options.js";
import { useSettledPages } from "./use-settled-pages.js";

const TASKS = "Tasks";

function ViewSwitch({
  view,
  onView,
}: {
  view: TasksPageView;
  onView: (view: TasksPageView) => void;
}): React.JSX.Element {
  return (
    <ChoiceBar<TasksPageView>
      label="Tasks view"
      items={[
        { value: TASKS_PAGE_VIEW.LIST, label: "List" },
        { value: TASKS_PAGE_VIEW.BOARD, label: "Columns" },
      ]}
      value={view}
      look={CHOICE_BAR_LOOK.SEGMENTED}
      size={CHOICE_BAR_SIZE.COMPACT}
      onChange={onView}
    />
  );
}

export function TasksPage({
  tasks,
  room,
  phoneStart,
  held,
  staged,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
  staged: boolean;
  held?: TasksPageHeld | undefined;
}): React.JSX.Element {
  const workspaceId = tasks.workspace?.id;
  const choices = useTasksPageChoices(workspaceId, staged);
  const { view, filter, onFilter } = choices;
  const display = choices.displays[view];
  const onDisplay = (next: TasksDisplay) => choices.onDisplay(view, next);
  const choose = choices.onView;

  const settled = useSettledPages(
    workspaceId,
    tasks.shown && tasks.listRead ? settledMillisPaged(filter, display) : undefined,
  );

  const shared = (tasks.workspace?.memberCount ?? 1) > 1;
  const listed = useNamedTasks(tasks.typedNames, NAMED_ORDER.PINNED_FIRST, workspaceId);
  const managers = useGroupedManagers(workspaceId, listed);
  const filterAsk = useMenuAsk();
  const optionsAsk = useMenuAsk();
  const phone = room === SHELL_ROOM.NARROW;

  const filtered = filteredFields(filter).length > 0;
  const phoneView = usePhoneTaskView(workspaceId, staged);
  const ownSearch = useCreateStore<string | undefined>(undefined);
  const searching = held?.search ?? ownSearch;
  const search = useSelector(searching);
  const onSearch = (next: string | undefined) => searching.setState(() => next);
  const sectioned = view === TASKS_PAGE_VIEW.LIST && !filtered;

  const phoneHead = (
    <>
      <PhoneHead
        place="tasks"
        start={phoneStart}
        title={TASKS}
        end={
          <>
            <PhoneTasksSearchButton search={search} onSearch={onSearch} />
            <PhoneTasksMore
              shown={tasks.shown}
              view={view}
              onView={choose}
              listView={sectioned ? phoneView : undefined}
              shared={shared}
              filtered={filtered}
              onFilter={filterAsk.onAsk}
              onOptions={optionsAsk.onAsk}
            />
          </>
        }
      />
      <TasksFilterButton
        shown={tasks.shown}
        tasks={listed}
        filter={filter}
        onFilter={onFilter}
        shared={shared}
        managers={managers}
        asked={{ ask: filterAsk.ask }}
      />
      <TasksViewOptions
        shown={tasks.shown}
        board={view === TASKS_PAGE_VIEW.BOARD}
        display={display}
        initial={INITIAL_DISPLAY[view]}
        onDisplay={onDisplay}
        shared={shared}
        asked={{ ask: optionsAsk.ask }}
      />
    </>
  );

  const toolbar = phone ? (
    phoneHead
  ) : (
    <Toolbar
      title={TASKS}
      tag={<ViewSwitch view={view} onView={choose} />}
      actions={
        <>
          <TasksFilterButton
            shown={tasks.shown}
            tasks={listed}
            filter={filter}
            onFilter={onFilter}
            shared={shared}
            managers={managers}
          />
          <TasksViewOptions
            shown={tasks.shown}
            board={view === TASKS_PAGE_VIEW.BOARD}
            display={display}
            initial={INITIAL_DISPLAY[view]}
            onDisplay={onDisplay}
            shared={shared}
          />
        </>
      }
    />
  );

  const chips = (
    <TasksFilterChips tasks={listed} filter={filter} onFilter={onFilter} managers={managers} />
  );

  const frame = {
    toolbar,
    chips,
    filter,
    display,
    onDisplay,
    settledPages: settled.pages,
    onRetrySettled: settled.onRetry,
    staged,
    chosen: held?.chosenIn(view),
    measured: held?.measuredIn(view),
    column: held?.column,
    listed,
    managers,
  };

  return (
    <PageFind page={FIND_PAGE.BOARD} at={view} active={tasks.shown} held={held?.find}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        {phone && (sectioned || search !== undefined) ? (
          <PhoneTasksList
            tasks={tasks}
            listed={listed}
            view={phoneView.view}
            search={search}
            onSearch={onSearch}
            staged={staged}
            toolbar={toolbar}
          />
        ) : view === TASKS_PAGE_VIEW.BOARD ? (
          <TasksBoard tasks={tasks} room={room} title={TASKS} frame={frame} />
        ) : (
          <TasksList tasks={tasks} room={room} frame={frame} />
        )}
      </MemberDirectory>
    </PageFind>
  );
}
