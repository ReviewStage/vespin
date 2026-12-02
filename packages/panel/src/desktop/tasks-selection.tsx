import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords, IRREVERSIBLE_WORDS, type Noun, TERM } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  nextRowOrHead,
  type SelectionAct,
  selectionMenu,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type Store, useCreateStore, useSelector } from "@tanstack/react-store";
import { Predicate } from "effect";
import { createContext, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useSteadyDoor } from "../steady-door.js";
import { type TaskListRows, useTaskListRows } from "../task-list-collections.js";
import { useTasksDelete } from "../tasks/task-delete.js";
import { type StandingWrites, useStandingWrites } from "../tasks/use-standing-writes.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import { sharedStatus, statusSubmenu } from "./standing-submenus.js";
import { useRefusalHeard } from "./use-refusal-heard.js";

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

export interface ChosenRows {
  readonly count: number;
  readonly noun: Noun;
  readonly acts: () => readonly SelectionAct[];
}

function selectionActs(
  rows: TaskListRows,
  taskIds: readonly string[],
  doors: {
    standing: Pick<StandingWrites, "onSettleTasks">;
    onActed: () => void;
    askDelete: () => void;
  },
): SelectionAct[] {
  const chosen = taskIds.flatMap((taskId) => rows.task(taskId) ?? []);
  const status = statusSubmenu(doors.standing, taskIds, sharedStatus(chosen), doors.onActed);

  return [
    {
      label: status.label,
      ...(status.icon !== undefined && { icon: status.icon }),
      menu: [status.items],
      replayUnmasked: true,
    },
    { ...commandHead(PANEL_COMMAND.DELETE_TASK), danger: true, onAct: doors.askDelete },
  ];
}

function deleteChosenQuestion(count: number): DialogQuestion {
  const one = count === 1;
  const named = countWords(count, TERM.TASK);

  return {
    title: `Permanently delete ${named}?`,
    body: IRREVERSIBLE_WORDS,
    verb: `Permanently delete ${one ? TERM.TASK.one : TERM.TASK.many}`,
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

export interface Chosen {
  readonly regionId: string;
  readonly selected: ReadonlySet<string>;
  readonly setChosen: (
    next: ReadonlySet<string> | ((was: ReadonlySet<string>) => ReadonlySet<string>),
  ) => void;
  readonly onClear: () => void;
}

export function useChosen(drawn: ReadonlySet<string>, held?: ChosenTasksStore): Chosen {
  const regionId = useId();
  const own = useCreateStore<ReadonlySet<string>>(new Set<string>());
  const store = held ?? own;
  const chosen = useSelector(store);
  const kept = [...chosen].filter((id) => drawn.has(id));
  const stale = kept.length !== chosen.size;
  const selected: ReadonlySet<string> = stale ? new Set(kept) : chosen;
  useEffect(() => {
    if (stale) store.setState((was) => new Set([...was].filter((id) => drawn.has(id))));
  });
  const onClear = () => store.setState(() => new Set<string>());
  useAppCommand(APP_COMMAND.CLEAR_SELECTION, selected.size > 0 ? onClear : undefined);

  return {
    regionId,
    selected,
    setChosen: (next) => store.setState(Predicate.isFunction(next) ? next : () => next),
    onClear,
  };
}

function sameMembers(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((member) => b.has(member));
}

export function useChosenOf(
  selected: ReadonlySet<string>,
  noun: Noun,
  acts: readonly SelectionAct[],
): (key: string) => ChosenRows | undefined {
  const actsNow = useSteadyDoor(() => acts);
  const count = selected.size;

  const several: ChosenRows | undefined = useMemo(
    () => (count > 1 ? { count, noun, acts: actsNow } : undefined),
    [count, noun, actsNow],
  );

  const chosen = useRef(selected);

  if (!sameMembers(chosen.current, selected)) chosen.current = selected;
  const members = chosen.current;

  return useCallback(
    (key: string) => (several !== undefined && members.has(key) ? several : undefined),
    [several, members],
  );
}

export interface TasksSelection {
  readonly regionId: string;
  readonly selected: ReadonlySet<string>;
  readonly onChange: (selected: ReadonlySet<string>) => void;
  readonly onClear: () => void;
  readonly acts: readonly SelectionAct[];
  readonly chosenOf: (taskId: string) => ChosenRows | undefined;
  readonly dialog: React.JSX.Element;
}

export type ChosenTasksStore = Store<ReadonlySet<string>>;

export function useTasksSelection(
  tasks: SidebarTasksControl,
  drawn: ReadonlySet<string>,
  held?: ChosenTasksStore,
): TasksSelection {
  const standing = useStandingWrites(tasks.typedNamesNow);
  const rows = useTaskListRows(tasks.typedNames);
  const { regionId, selected, setChosen, onClear } = useChosen(drawn, held);
  const [doomed, setDoomed] = useState<readonly string[]>([]);

  const heard = useRefusalHeard(doomed.length > 0 && tasks.shown, {
    surface: FAILURE_SURFACE.TASK_DELETE,
  });

  const deleting = useMutation(useTasksDelete());

  const deletionAct = useConfirmAct(deleting, {
    send: async () => {
      const answers = await deleting.mutateAsync(doomed);

      const refused = doomed.filter(
        (_, at) => answers[at]?.status !== ACTION_RESULT_STATUS.ACCEPTED,
      );

      if (refused.length === 0) {
        onClear();

        return ACCEPTED;
      }

      setDoomed(refused);
      setChosen((held) => new Set([...[...held].filter((id) => !doomed.includes(id)), ...refused]));

      return heard(
        answers.find((answer) => answer.status !== ACTION_RESULT_STATUS.ACCEPTED) ?? ACCEPTED,
      );
    },
    answered: (answers) =>
      answers.find((answer) => answer.status !== ACTION_RESULT_STATUS.ACCEPTED) ?? ACCEPTED,
  });

  const deletion = useConfirmDialog(
    { subject: doomed.length > 0, surfaceOpen: tasks.shown },
    deletionAct,
    confirmFailure(FAILURE_SURFACE.TASK_DELETE),
  );

  const acts = selectionActs(rows, [...selected], {
    standing,
    onActed: onClear,
    askDelete: () => {
      setDoomed([...selected]);
      deletion.ask();
    },
  });

  const chosenOf = useChosenOf(selected, TERM.TASK, acts);

  return {
    regionId,
    selected,
    onChange: setChosen,
    onClear,
    acts,
    chosenOf,
    dialog: (
      <>
        <ConfirmDialog
          open
          confirm={deletion}
          question={deleteChosenQuestion(doomed.length)}
          restoreTo={nextRowOrHead}
        />
        {standing.dialog}
      </>
    ),
  };
}

export function chosenRowMenu(thing: string, chosen: ChosenRows, shown: boolean) {
  return {
    thing,
    groups: selectionMenu(chosen.acts()),
    heading: countWords(chosen.count, chosen.noun),
    replayUnmasked: true,
    shown,
  };
}

export const ChosenTasksContext = createContext<(taskId: string) => ChosenRows | undefined>(
  () => undefined,
);
