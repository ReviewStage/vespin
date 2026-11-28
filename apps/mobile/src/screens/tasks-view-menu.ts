/**
 * tasks-view-menu.ts -- the Tasks list's View options, the filter button in its bar: the sidebar's own, how the list groups its tasks, whether each parent's completed sub-tasks stand under it, and whose tasks it holds.
 *
 * It is one native menu, as Mail's filter menu stands over its list, and
 * offers what the Mac's sidebar offers, in its order and words
 * (`@repo/features/task-list-model`): Group by, Repository or None; Show
 * completed sub-tasks, a switch; and, in a shared workspace, Assigned to:
 * Me, Following, Anyone, then each other member by face. Each choice is
 * kept on the account as the sidebar's view of the workspace
 * (`tree-view.ts`), so the Mac's sidebar and the phone stand the list
 * alike, and redraws the list at once.
 */

import {
  ASSIGNED_TO,
  ASSIGNED_TO_WORDS,
  type AssignedTo,
  TASK_GROUPING,
  TASK_GROUPING_WORDS,
  TASK_LIST_VIEW_WORDS,
  type TaskListView,
} from "@repo/features/task-list-model";
import { type BarMenu, GLYPH, type Glyph, type MenuPhotoFile, personChoice } from "@repo/ui-native";
import type { ListedMember } from "../member-pictures.js";

/** One choice a menu checks. */
type MenuChoice = BarMenu["choices"][number];

/** What the menu is called, on its button and to VoiceOver. */
const VIEW_OPTIONS = "View options";

/** What the menu reads and changes: the view, whether the account's choices are read, the press that changes part of it, whether the workspace is shared, its members, and each one's photo. */
export interface TasksViewMenuInput {
  readonly view: TaskListView;
  /** Whether the account's choices are read; until then the menu stands dimmed, so no choice writes the first view over the account's. */
  readonly ready: boolean;
  readonly change: (part: Partial<TaskListView>) => void;
  readonly shared: boolean;
  readonly members: readonly ListedMember[];
  readonly photoOf: (userId: string) => MenuPhotoFile | undefined;
}

/** Whether two Assigned to's name the same tasks. */
function sameAssignedTo(a: AssignedTo, b: AssignedTo): boolean {
  if (a.kind !== ASSIGNED_TO.MEMBER || b.kind !== ASSIGNED_TO.MEMBER) return a.kind === b.kind;

  return a.userId === b.userId;
}

/** Assigned to's choices: Me, Following, Anyone, then each other member by face, as the sidebar's View options lists them, the one chosen checked. */
function assignedToChoices(input: TasksViewMenuInput): readonly MenuChoice[] {
  const { view, members, photoOf } = input;
  const reader = members.find((member) => member.you);

  const press = (assignedTo: AssignedTo) => ({
    on: sameAssignedTo(view.assignedTo, assignedTo),
    onPress: () => input.change({ assignedTo }),
  });

  const glyphChoice = (
    kind: typeof ASSIGNED_TO.FOLLOWING | typeof ASSIGNED_TO.ANYONE,
    symbol: Glyph,
  ): MenuChoice => ({ label: ASSIGNED_TO_WORDS[kind], symbol, ...press({ kind }) });

  return [
    personChoice(
      ASSIGNED_TO_WORDS[ASSIGNED_TO.ME],
      reader === undefined ? undefined : photoOf(reader.userId),
      press({ kind: ASSIGNED_TO.ME }),
    ),
    glyphChoice(ASSIGNED_TO.FOLLOWING, GLYPH.FOLLOW),
    glyphChoice(ASSIGNED_TO.ANYONE, GLYPH.PEOPLE),
    ...members
      .filter((member) => !member.you)
      .map((member) =>
        personChoice(member.name, photoOf(member.userId), {
          id: member.userId,
          detail: member.email,
          ...press({ kind: ASSIGNED_TO.MEMBER, userId: member.userId }),
        }),
      ),
  ];
}

/** The Tasks list's View options menu, for its bar. */
export function tasksViewMenu(input: TasksViewMenuInput): BarMenu {
  const { view, ready, change, shared } = input;

  const groupBy: BarMenu = {
    label: TASK_LIST_VIEW_WORDS.GROUP_BY,
    symbol: GLYPH.LIST,
    choices: Object.values(TASK_GROUPING).map((grouping) => ({
      label: TASK_GROUPING_WORDS[grouping],
      on: view.grouping === grouping,
      onPress: () => change({ grouping }),
    })),
    actions: [],
  };

  const assignedTo: BarMenu = {
    label: ASSIGNED_TO_WORDS.HEAD,
    symbol: GLYPH.PERSON,
    choices: assignedToChoices(input),
    actions: [],
  };

  // Note that the menu stands Group by, then the switch, then Assigned to, the sidebar's order, the switch and Assigned to one group since a group's switches lead its entries.
  return {
    label: VIEW_OPTIONS,
    symbol: GLYPH.FILTER,
    disabled: !ready,
    choices: [],
    actions: [],
    submenus: [groupBy],
    groups: [
      {
        choices: [
          {
            label: TASK_LIST_VIEW_WORDS.SHOW_COMPLETED_SUB_TASKS,
            symbol: GLYPH.SUB_TASK,
            on: view.finishedSubTasks,
            onPress: () => change({ finishedSubTasks: !view.finishedSubTasks }),
          },
        ],
        items: shared ? [assignedTo] : [],
      },
    ],
  };
}
