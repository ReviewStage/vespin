import {
  BOARD_PROPERTIES,
  DEFAULT_BOARD_DISPLAY,
  DEFAULT_LIST_DISPLAY,
  type KeptTasksDisplay,
  keptTasksDisplay,
  keptTasksFilter,
  NO_TASKS_FILTER,
  TASK_MAKER_ORDER,
  TASK_PROPERTY_ORDER,
  TASKS_PAGE_VIEW,
  type TaskMaker,
  type TaskProperty,
  type TasksDisplay,
  type TasksFilter,
  type TasksPageView,
} from "@repo/features/tasks-page-model";
import {
  keptTasksDisplaySchema,
  keptTasksFilterSchema,
  tasksListFoldsSchema,
  VIEW_CHOICE_KEY,
} from "@repo/features/view-choice-wire";
import { Schema, SchemaTransformation } from "effect";
import { useCallback, useMemo } from "react";
import { keptKey, useKept, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice, useDeviceFold } from "../view-choices.js";

const RETIRED_APP_MAKER = "app";

const storedMakers = Schema.Array(Schema.Literals([...TASK_MAKER_ORDER, RETIRED_APP_MAKER])).pipe(
  Schema.decodeTo(
    Schema.Array(Schema.Literals(TASK_MAKER_ORDER)),
    SchemaTransformation.transform({
      decode: (makers): readonly TaskMaker[] =>
        makers.filter((maker): maker is TaskMaker => maker !== RETIRED_APP_MAKER),
      encode: (makers) => makers,
    }),
  ),
);

const storedFilters = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    keptTasksFilterSchema.mapFields((fields) => ({
      ...fields,
      madeBy: Schema.optionalKey(storedMakers),
    })),
  ),
);

type StoredFilters = typeof storedFilters.Type;

export type ListFolds = typeof tasksListFoldsSchema.Type;

const KEPT = {
  VIEW: keptKey(
    "app.tasksPageView",
    Schema.fromJsonString(Schema.Literals(Object.values(TASKS_PAGE_VIEW))),
  ),
  FILTERS: keptKey("app.tasksFilter", storedFilters),
  DISPLAY: {
    [TASKS_PAGE_VIEW.LIST]: keptKey(
      "app.tasksListDisplay",
      Schema.fromJsonString(keptTasksDisplaySchema),
    ),
    [TASKS_PAGE_VIEW.BOARD]: keptKey(
      "app.tasksBoardDisplay",
      Schema.fromJsonString(keptTasksDisplaySchema),
    ),
  },
  FOLDS: keptKey("app.tasksListFolds", Schema.fromJsonString(tasksListFoldsSchema)),
} as const;

const OFFERED = {
  [TASKS_PAGE_VIEW.LIST]: TASK_PROPERTY_ORDER,
  [TASKS_PAGE_VIEW.BOARD]: BOARD_PROPERTIES,
} as const satisfies Record<TasksPageView, readonly TaskProperty[]>;

export const INITIAL_DISPLAY = {
  [TASKS_PAGE_VIEW.LIST]: DEFAULT_LIST_DISPLAY,
  [TASKS_PAGE_VIEW.BOARD]: DEFAULT_BOARD_DISPLAY,
} as const satisfies Record<TasksPageView, TasksDisplay>;

const NO_KEPT_DISPLAY: KeptTasksDisplay = {};

const NO_FOLDS: ListFolds = {};

export interface TasksPageChoices {
  readonly view: TasksPageView;
  readonly onView: (view: TasksPageView) => void;
  readonly filter: TasksFilter;
  readonly onFilter: (filter: TasksFilter) => void;
  readonly displays: Readonly<Record<TasksPageView, TasksDisplay>>;
  readonly onDisplay: (view: TasksPageView, display: TasksDisplay) => void;
}

export function useTasksPageChoices(
  workspaceId: string | undefined,
  staged: boolean,
): TasksPageChoices {
  const view = useAccountChoice(
    VIEW_CHOICE_KEY.TASKS_PAGE_VIEW,
    null,
    TASKS_PAGE_VIEW.LIST,
    staged,
    useKeptLeaving(KEPT.VIEW),
  );

  const list = useAccountChoice(
    VIEW_CHOICE_KEY.TASKS_LIST_DISPLAY,
    null,
    NO_KEPT_DISPLAY,
    staged,
    useKeptLeaving(KEPT.DISPLAY[TASKS_PAGE_VIEW.LIST]),
  );

  const board = useAccountChoice(
    VIEW_CHOICE_KEY.TASKS_BOARD_DISPLAY,
    null,
    NO_KEPT_DISPLAY,
    staged,
    useKeptLeaving(KEPT.DISPLAY[TASKS_PAGE_VIEW.BOARD]),
  );

  const [keptFilters, , changeKeptFilters] = useKept<StoredFilters>(KEPT.FILTERS, {});

  const forgetKeptFilter = useCallback(() => {
    if (workspaceId === undefined) return;
    changeKeptFilters(({ [workspaceId]: _moved, ...rest }) => rest);
  }, [workspaceId, changeKeptFilters]);

  const filter = useAccountChoice(
    VIEW_CHOICE_KEY.TASKS_FILTER,
    workspaceId,
    NO_TASKS_FILTER,
    staged,
    [workspaceId === undefined ? undefined : keptFilters[workspaceId], forgetKeptFilter],
  );

  const shownFilter = useMemo(() => keptTasksFilter(filter.value), [filter.value]);

  const displays = useMemo(
    () => ({
      [TASKS_PAGE_VIEW.LIST]: keptTasksDisplay(list.value, INITIAL_DISPLAY[TASKS_PAGE_VIEW.LIST]),
      [TASKS_PAGE_VIEW.BOARD]: keptTasksDisplay(
        board.value,
        INITIAL_DISPLAY[TASKS_PAGE_VIEW.BOARD],
      ),
    }),
    [list.value, board.value],
  );

  const onDisplay = (shown: TasksPageView, next: TasksDisplay) => {
    const kept = { ...next, offered: OFFERED[shown] };

    if (shown === TASKS_PAGE_VIEW.LIST) list.choose(kept);
    else board.choose(kept);
  };

  return {
    view: view.value,
    onView: view.choose,
    filter: shownFilter,
    onFilter: filter.choose,
    displays,
    onDisplay,
  };
}

export interface ListFoldsChoice {
  readonly folds: ListFolds;
  readonly change: (changed: (standing: ListFolds) => ListFolds) => void;
}

export function useListFoldsChoice(staged: boolean): ListFoldsChoice {
  const folds = useDeviceFold(VIEW_CHOICE_KEY.TASKS_LIST_FOLDS, KEPT.FOLDS, NO_FOLDS, staged);

  return { folds: folds.value, change: folds.change };
}
