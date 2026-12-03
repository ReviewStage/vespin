import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  MOVE_PART,
  type MovePart,
  mayMoveTask,
  moveAgentsParts,
  moveChosen,
  moveGainParts,
  moveLossParts,
  moveNoneTakesWords,
  moveTargetLine,
  moveTargets,
  moveTitle,
  moveVerb,
  TASK_MOVE_WORDS,
  workspaceTakesTask,
} from "@repo/features/task-move-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { strandedTaskHome } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  ANNOUNCE,
  ChoiceList,
  DIALOG_SIZE,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  SCROLL_SIZE,
  ScrollArea,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useInstantWorkspaceWrites, useRefusalToast } from "../settings/instant-writes.js";
import { replayMaskedError } from "../settings/marks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { type FormDialog, useFormDialog } from "./use-form-dialog.js";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

function MoveLine({ parts }: { parts: readonly MovePart[] }): React.JSX.Element {
  return (
    <>
      {parts.map((part, index) =>
        part.kind === MOVE_PART.WORDS ? (
          part.text
        ) : (
          <ReplayMask key={index}>{part.name}</ReplayMask>
        ),
      )}
    </>
  );
}

function WorkspaceChoices({
  workspaces,
  personalId,
  repository,
  chosen,
  disabled,
  first,
  onChoose,
}: {
  workspaces: readonly Workspace[];
  personalId: string | undefined;
  repository: string | null;
  chosen: Workspace | undefined;
  disabled: boolean;
  first: React.RefObject<HTMLButtonElement | null>;
  onChoose: (workspaceId: string) => void;
}): React.JSX.Element {
  const options = workspaces.map((workspace) => ({
    value: workspace.id,
    label: workspace.name,
    detail: moveTargetLine(workspace, repository, personalId),
    mark: (
      <ReplayMask>
        <WorkspaceTile workspace={workspace} size={TILE_SIZE.ROW} />
      </ReplayMask>
    ),
    disabled: !workspaceTakesTask(workspace, repository),
    replayMasked: true,
  }));

  return (
    <ScrollArea size={SCROLL_SIZE.CONTENT}>
      <ChoiceList
        legend={TASK_MOVE_WORDS.LEGEND}
        options={options}
        value={chosen === undefined ? [] : [chosen.id]}
        disabled={disabled}
        focusRef={first}
        onChange={([workspaceId]) => {
          if (workspaceId !== undefined) onChoose(workspaceId);
        }}
      />
    </ScrollArea>
  );
}

function MoveTaskCard({
  form,
  task,
  from,
  workspaces,
  personalId,
  chosen,
  onChoose,
}: {
  form: FormDialog;
  task: TaskSummary;
  from: Workspace | undefined;
  workspaces: readonly Workspace[];
  personalId: string | undefined;
  chosen: Workspace | undefined;
  onChoose: (workspaceId: string) => void;
}): React.JSX.Element {
  const first = useRef<HTMLButtonElement | null>(null);
  const cancel = useRef<HTMLButtonElement | null>(null);

  return (
    <Dialog
      open={form.open}
      size={DIALOG_SIZE.CONFIRM}
      title={moveTitle(task.name)}
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={chosen === undefined ? cancel : first}
      onDismiss={form.dismiss}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          cancelRef={cancel}
          act={{
            verb: moveVerb(chosen),
            tone: DIALOG_TONE.PRIMARY,
            running: TASK_MOVE_WORDS.RUNNING,
            ...form.act,
          }}
        />
      }
    >
      <div className="move-dialog flex min-h-0 flex-col gap-block-gap">
        <ReplayUnmask>
          <WorkspaceChoices
            workspaces={workspaces}
            personalId={personalId}
            repository={task.repository}
            chosen={chosen}
            disabled={form.settling}
            first={first}
            onChoose={onChoose}
          />
          {chosen === undefined ? (
            task.repository === null ? null : (
              <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                <ReplayMask>{moveNoneTakesWords(task.repository)}</ReplayMask>
              </Text>
            )
          ) : (
            <ul className="move-effects m-0 grid gap-tight-gap rounded-control bg-muted p-card-inset-snug pl-ui-24 text-body-foreground text-caption">
              <li>
                <MoveLine parts={moveLossParts(from, chosen)} />
              </li>
              <li>
                <MoveLine parts={moveGainParts(chosen)} />
              </li>
              <li>
                <MoveLine parts={moveAgentsParts(chosen)} />
              </li>
            </ul>
          )}
          <ErrorLine level={ANNOUNCE.ALERT} error={replayMaskedError(form.refusal)} />
        </ReplayUnmask>
      </div>
    </Dialog>
  );
}

export function strandedHome(
  tasks: Pick<TasksControl, "me" | "workspaces">,
  task: TaskSummary,
): Workspace | undefined {
  if (!mayMoveTask(task, tasks.me)) return undefined;

  return strandedTaskHome(task, tasks.workspaces);
}

interface MoveTaskDoor {
  ask: (() => void) | undefined;
  dialog: React.JSX.Element | null;
}

export function useMoveTaskDialog(
  tasks: Pick<TasksControl, "shown" | "me" | "workspaces" | "moveTask">,
  task: TaskSummary | undefined,
): MoveTaskDoor {
  const others = task === undefined ? [] : moveTargets(tasks.workspaces, task);
  const offered = task !== undefined && others.length > 0 && mayMoveTask(task, tasks.me);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const moving = useMutation(tasks.moveTask);
  const repository = task?.repository ?? null;

  const chosen = moveChosen(others, picked, repository);

  const moveAnswered = (moved: boolean): ActionResult =>
    moved
      ? { status: ACTION_RESULT_STATUS.ACCEPTED }
      : { status: ACTION_RESULT_STATUS.REJECTED, reason: TASK_MOVE_WORDS.REFUSED };

  // Note that under Instant surfaces in the task's workspace the question goes as Move is pressed, the task already drawn moved, and a refusal, the task back, is said in a toast.
  const moveAtOnce = useInstantWorkspaceWrites(task?.workspaceId);
  const moveRefusalToast = useRefusalToast(FAILURE_SURFACE.TASK_MOVE);

  const moveAct = useConfirmAct(
    moving,
    {
      send: () =>
        task === undefined || chosen === undefined
          ? Promise.resolve()
          : moving.mutateAsync({ taskId: task.id, workspaceId: chosen.id, quiet: true }),
      answered: moveAnswered,
      refusedFirst: () =>
        task === undefined || chosen === undefined
          ? { status: ACTION_RESULT_STATUS.REJECTED, reason: TASK_MOVE_WORDS.CHOOSE }
          : undefined,
    },
    {
      on: moveAtOnce,
      answered: (sent) => (sent === undefined ? ANSWER_ACCEPTED : moveAnswered(sent)),
      said: moveRefusalToast,
    },
  );

  const confirm = useConfirmDialog(
    { subject: offered, surfaceOpen: tasks.shown },
    moveAct,
    confirmFailure(FAILURE_SURFACE.TASK_MOVE),
  );

  const form = useFormDialog(confirm, chosen !== undefined);

  return {
    ask: offered
      ? () => {
          setPicked(undefined);
          confirm.ask();
        }
      : undefined,
    dialog:
      task !== undefined ? (
        <MoveTaskCard
          form={form}
          task={task}
          from={tasks.workspaces.find((workspace) => workspace.id === task.workspaceId)}
          workspaces={others}
          personalId={tasks.workspaces[0]?.id}
          chosen={chosen}
          onChoose={setPicked}
        />
      ) : null,
  };
}
