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

type MenuChoice = BarMenu["choices"][number];

const VIEW_OPTIONS = "View options";

export interface TasksViewMenuInput {
  readonly view: TaskListView;
  readonly ready: boolean;
  readonly change: (part: Partial<TaskListView>) => void;
  readonly shared: boolean;
  readonly members: readonly ListedMember[];
  readonly photoOf: (userId: string) => MenuPhotoFile | undefined;
}

function sameAssignedTo(a: AssignedTo, b: AssignedTo): boolean {
  if (a.kind !== ASSIGNED_TO.MEMBER || b.kind !== ASSIGNED_TO.MEMBER) return a.kind === b.kind;

  return a.userId === b.userId;
}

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
