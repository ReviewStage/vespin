import {
  ASSIGNED_TO,
  type AssignedTo,
  DEFAULT_TASK_LIST_VIEW,
  TASK_GROUPING,
  type TaskGrouping,
  type TaskListView,
} from "@repo/features/task-list-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import { useCallback } from "react";
import { keptKey, useKept } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";

const storedGrouping = Schema.Literals(Object.values(TASK_GROUPING));

const storedAssignedTo = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ME) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.FOLLOWING) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ANYONE) }),
  Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.MEMBER), userId: Schema.String }),
]);

const storedViews = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      grouping: storedGrouping,
      assignee: Schema.optionalKey(storedAssignedTo),
      finished: Schema.optionalKey(Schema.Boolean),
    }),
  ),
);

type StoredViews = typeof storedViews.Type;

const KEPT = { VIEWS: keptKey("app.sidebarTaskViews", storedViews) } as const;

export interface TaskListViewControl {
  readonly view: TaskListView;
  readonly onGrouping: (grouping: TaskGrouping) => void;
  readonly onAssignedTo: (assignedTo: AssignedTo) => void;
  readonly onFinishedSubTasks: (shown: boolean) => void;
}

function viewOf(kept: StoredViews[string]): TaskListView {
  return {
    grouping: kept.grouping,
    assignedTo: kept.assignee ?? DEFAULT_TASK_LIST_VIEW.assignedTo,
    finishedSubTasks: kept.finished ?? DEFAULT_TASK_LIST_VIEW.finishedSubTasks,
  };
}

export function useTaskListView(
  workspaceId: string | undefined,
  staged: boolean,
): TaskListViewControl {
  const [kept, , changeKept] = useKept<StoredViews>(KEPT.VIEWS, {});
  const keptView = workspaceId === undefined ? undefined : kept[workspaceId];

  const forget = useCallback(() => {
    if (workspaceId === undefined) return;
    changeKept(({ [workspaceId]: _moved, ...rest }) => rest);
  }, [workspaceId, changeKept]);

  const { value: view, change } = useAccountChoice(
    VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW,
    workspaceId,
    DEFAULT_TASK_LIST_VIEW,
    staged,
    [keptView === undefined ? undefined : viewOf(keptView), forget],
  );

  return {
    view,
    onGrouping: (grouping) => change((standing) => ({ ...standing, grouping })),
    onAssignedTo: (assignedTo) => change((standing) => ({ ...standing, assignedTo })),
    onFinishedSubTasks: (finishedSubTasks) =>
      change((standing) => ({ ...standing, finishedSubTasks })),
  };
}
