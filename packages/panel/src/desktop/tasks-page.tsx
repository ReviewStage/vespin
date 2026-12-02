import {
  filteredFields,
  showsSettledInFull,
  TASKS_PAGE_VIEW,
  type TasksDisplay,
  type TasksPageView,
} from "@repo/features/tasks-page-model";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Toolbar,
} from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { KanbanIcon, ListFilterIcon, ListIcon, SlidersHorizontalIcon } from "lucide-react";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { NAMED_ORDER, useNamedTasks } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { PhoneHead, PlaceMore, phoneFindGroups, useMenuAsk } from "./phone-head.js";
import { TasksBoard } from "./tasks-board.js";
import { TasksList } from "./tasks-list.js";
import { INITIAL_DISPLAY, useTasksPageChoices } from "./tasks-page-choices.js";
import type { TasksPageHeld } from "./tasks-page-held.js";
import { useGroupedManagers } from "./tasks-page-managers.js";
import {
  FILTER,
  FILTERED,
  TasksFilterButton,
  TasksFilterChips,
  TasksViewOptions,
} from "./tasks-page-options.js";
import { useSettledPages } from "./use-settled-pages.js";
import { VIEW_OPTIONS } from "./view-options.js";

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
  held,
  staged,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  staged: boolean;
  held?: TasksPageHeld | undefined;
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const workspaceId = tasks.workspace?.id;
  const choices = useTasksPageChoices(workspaceId, staged);
  const { view, filter, onFilter } = choices;
  const display = choices.displays[view];
  const onDisplay = (next: TasksDisplay) => choices.onDisplay(view, next);
  const choose = choices.onView;

  const settledPages = useSettledPages(
    workspaceId,
    tasks.shown && tasks.listRead && showsSettledInFull(filter, display),
  );

  const shared = (tasks.workspace?.memberCount ?? 1) > 1;
  const listed = useNamedTasks(tasks.typedNames, NAMED_ORDER.PINNED_FIRST, workspaceId);
  const managers = useGroupedManagers(workspaceId, listed);
  const filterAsk = useMenuAsk();
  const optionsAsk = useMenuAsk();
  const phone = room === SHELL_ROOM.NARROW;

  const viewItem = (value: TasksPageView, label: string, icon: React.JSX.Element) => ({
    label,
    icon,
    checked: view === value,
    onSelect: () => choose(value),
  });

  const filtered = filteredFields(filter).length > 0;

  const phoneHead = (
    <>
      <PhoneHead
        place="tasks"
        start={null}
        title={
          <Text
            as={TEXT_ELEMENT.H1}
            variant={TEXT_VARIANT.TOOLBAR_TITLE}
            className="ui-toolbar-title"
          >
            {TASKS}
          </Text>
        }
        end={
          <PlaceMore
            thing="Task list"
            replayUnmasked
            shown={tasks.shown}
            groups={(opener) => [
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
                  onSelect: () => filterAsk.onAsk(opener),
                },
                {
                  label: VIEW_OPTIONS,
                  icon: <SlidersHorizontalIcon />,
                  opens: true,
                  onSelect: () => optionsAsk.onAsk(opener),
                },
              ],
              ...phoneFindGroups(),
            ]}
          />
        }
      />
      <TasksFilterButton
        shown={tasks.shown}
        tasks={listed}
        filter={filter}
        onFilter={onFilter}
        shared={shared}
        pictures={pictures}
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
      titleReplayUnmasked
      tag={<ViewSwitch view={view} onView={choose} />}
      actions={
        <>
          <TasksFilterButton
            shown={tasks.shown}
            tasks={listed}
            filter={filter}
            onFilter={onFilter}
            shared={shared}
            pictures={pictures}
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
    settledPages,
    staged,
    chosen: held?.chosenIn(view),
    measured: held?.measuredIn(view),
    column: held?.column,
  };

  return (
    <PageFind page={FIND_PAGE.BOARD} at={view} active={tasks.shown} held={held?.find}>
      <ReplayUnmask>
        <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
          {view === TASKS_PAGE_VIEW.BOARD ? (
            <TasksBoard tasks={tasks} room={room} title={TASKS} frame={frame} />
          ) : (
            <TasksList tasks={tasks} room={room} frame={frame} />
          )}
        </MemberDirectory>
      </ReplayUnmask>
    </PageFind>
  );
}
