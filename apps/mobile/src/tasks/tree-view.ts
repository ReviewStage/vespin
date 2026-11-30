/**
 * tree-view.ts -- how the Tasks tab stands the reader's tasks in each workspace: the sidebar's own view, read and changed on the account, so the phone lists the tasks the Mac's sidebar lists.
 *
 * The phone follows the sidebar, as Dean chose: its View options read and
 * write the sidebar's view of the workspace
 * (`VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW`, a `TaskListView`): how the list
 * groups, whose tasks it holds, and whether each parent's finished sub-tasks
 * stand under it. A workspace with no view kept stands the sidebar's first
 * (`DEFAULT_TASK_LIST_VIEW`). Each choice is made over the view standing as
 * it is pressed, so a menu left open never undoes a choice the Mac made
 * since.
 *
 * The View options stand dimmed until the account's choices are read, since
 * a choice made over the first view would write it over the account's. A
 * view an earlier build kept on this device (`tasksTreeViews` in
 * `NSUserDefaults`), which read the Tasks page's choices, moves up once for
 * each workspace as it is listed, as the sidebar's where the account keeps
 * none (`keptTreeViewMoved`), and is let go once the account keeps a view.
 */

import { DEFAULT_TASK_LIST_VIEW, type TaskListView } from "@repo/features/task-list-model";
import {
  type KeptTreeViews,
  keptTreeViewMoved,
  keptTreeViewsSchema,
} from "@repo/features/task-tree-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { useHeldValue } from "@repo/ui-native";
import { Option } from "effect";
import { useEffect, useMemo } from "react";
import { Settings } from "react-native";
import { deviceKept, useViewChoice, type ViewChoiceControl } from "../view-choices.js";

/** What a view choice that did not keep says in the failure notice. */
const VIEW_REFUSED = "Couldn't change how Tasks are shown.";

/** The views an earlier build kept on this device, each workspace's moved up as it is listed. */
const KEPT = deviceKept<KeptTreeViews>("tasksTreeViews", keptTreeViewsSchema);

/** A workspace's view, whether the account's choices are read, and the press that changes part of it. */
export interface TreeViewControl {
  readonly view: TaskListView;
  /** Whether the account's choices are read, before which a press would write the defaults over the account's view, so the View options stand dimmed. */
  readonly ready: boolean;
  /** Keeps the fields `part` names over the view standing; nothing before the account's choices are read. */
  readonly change: (part: Partial<TaskListView>) => void;
}

/** The workspaces whose kept view this launch already tried to move up, so a write that failed is tried again only next launch. */
const tried = new Set<string>();

/** Lets go of the view an earlier build kept for `workspaceId`, on the device and in memory. */
function forgetKept(workspaceId: string): void {
  const { [workspaceId]: _moved, ...rest } = KEPT.left.read() ?? {};
  const remaining = Object.keys(rest).length === 0 ? undefined : rest;
  Settings.set({ [KEPT.name]: remaining === undefined ? null : JSON.stringify(remaining) });
  KEPT.left.set(remaining);
}

/**
 * Moves the view an earlier build kept for `workspaceId` up to the account
 * once the account's choices are read: where the account keeps none, kept
 * there and let go here once the account kept it, so a write that did not
 * go is tried again next launch; where the account keeps one, let go at
 * once, since another device chose since.
 */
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
    void choose(keptTreeViewMoved(kept)).then((keptThere) => {
      if (keptThere) forgetKept(workspaceId);
    });
  }, [answered, kept, workspaceId, unkept, choose]);
}

/** The sidebar's view of the workspace the phone works in, its first before one is read. */
export function useTreeView(workspaceId: string | undefined): TreeViewControl {
  const choice = useViewChoice(VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW, workspaceId, VIEW_REFUSED);

  useKeptViewMovedUp(workspaceId, choice);

  const view = Option.getOrElse(choice.value, () => DEFAULT_TASK_LIST_VIEW);
  const { answered: ready, choose } = choice;

  // Note that the control holds its identity until the view it reads, its readiness, or the workspace it writes to changes, since the Tasks tab builds its whole listing again on a new one.
  return useMemo(
    () => ({
      view,
      ready,
      change: (part: Partial<TaskListView>) => {
        if (ready) void choose({ ...view, ...part });
      },
    }),
    [view, ready, workspaceId],
  );
}
