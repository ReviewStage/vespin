import { DEFAULT_TASK_LIST_VIEW, type TaskListView } from "@repo/features/task-list-model";
import {
  type KeptTreeViews,
  keptTreeViewMoved,
  keptTreeViewsSchema,
} from "@repo/features/task-tree-model";
import { SIDEBAR_TASK_GROUPING, VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { useHeldValue } from "@repo/ui-native";
import { Option } from "effect";
import { useEffect, useMemo } from "react";
import { Settings } from "react-native";
import { deviceKept, useViewChoice, type ViewChoiceControl } from "../view-choices.js";

const VIEW_REFUSED = "Couldn't change how Tasks are shown.";

const KEPT = deviceKept<KeptTreeViews>("tasksTreeViews", keptTreeViewsSchema);

export interface TreeViewControl {
  readonly view: TaskListView;
  readonly ready: boolean;
  readonly known: boolean;
  readonly change: (part: Partial<TaskListView>) => void;
}

const tried = new Set<string>();

function forgetKept(workspaceId: string): void {
  const { [workspaceId]: _moved, ...rest } = KEPT.left.read() ?? {};
  const remaining = Object.keys(rest).length === 0 ? undefined : rest;
  Settings.set({ [KEPT.name]: remaining === undefined ? null : JSON.stringify(remaining) });
  KEPT.left.set(remaining);
}

function useKeptViewMovedUp(
  workspaceId: string | undefined,
  choice: ViewChoiceControl<typeof VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW>,
): void {
  const left = useHeldValue(KEPT.left);
  const kept = workspaceId === undefined ? undefined : left?.[workspaceId];
  const { answered, choose } = choice;
  const unkept = Option.isNone(choice.value);

  useEffect(() => {
    if (!answered || kept === undefined || workspaceId === undefined || tried.has(workspaceId))
      return;

    if (!unkept) {
      forgetKept(workspaceId);

      return;
    }

    tried.add(workspaceId);
    void choose({ ...keptTreeViewMoved(kept), grouping: SIDEBAR_TASK_GROUPING.NONE }).then(
      (keptThere) => {
        if (keptThere) forgetKept(workspaceId);
      },
    );
  }, [answered, kept, workspaceId, unkept, choose]);
}

export function useTreeView(workspaceId: string | undefined): TreeViewControl {
  const choice = useViewChoice(VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW, workspaceId, VIEW_REFUSED);

  useKeptViewMovedUp(workspaceId, choice);

  const view = Option.getOrElse(choice.value, () => DEFAULT_TASK_LIST_VIEW);
  const { answered: ready, held: known, choose } = choice;

  return useMemo(
    () => ({
      view,
      ready,
      known,
      change: (part: Partial<TaskListView>) => {
        if (ready) void choose({ ...view, ...part, grouping: SIDEBAR_TASK_GROUPING.NONE });
      },
    }),
    [view, ready, known, workspaceId],
  );
}
