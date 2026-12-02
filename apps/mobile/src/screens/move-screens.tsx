// move-screens.tsx -- Move to workspace as a sheet over a task: the account's other workspaces, one whose GitHub cannot reach the task's repository dimmed with why, what the move does for the one chosen, and Move, as the panel's Move to workspace dialog asks it.

import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  mayMoveTask,
  moveAgentsParts,
  moveChosen,
  moveGainParts,
  moveLossParts,
  moveNoneTakesWords,
  movePartsText,
  moveTargetLine,
  moveTargets,
  moveTitle,
  moveVerb,
  TASK_MOVE_WORDS,
  workspaceTakesTask,
} from "@repo/features/task-move-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  BAR_TITLE,
  BUZZ,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  NO_GROUND,
  Screen,
  SettingsForm,
  useColors,
  WorkspacePickRows,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { chooseOver, useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import { useHandedTask, useHandTask } from "../tasks/handed-task.js";
import { useTaskOverview } from "../tasks/use-tasks.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";

/** The sheet's own words. */
const WORDS = {
  CANCEL: "Cancel",
  TASK_NOT_FOUND: "Task not found",
} as const;

/** The sheet's route, which the task's ⋯ opens. */
const MOVE_ROUTE = "/move-task";

/**
 * Move to workspace as a task's ⋯ offers it: the sheet's door for a task the
 * reader may move, the task's owner while the account is in another
 * workspace, as the panel offers it; none for any other task, so the menu
 * leaves the item out.
 */
export function useMoveTaskDoor(): (task: TaskSummary) => (() => void) | undefined {
  const router = useRouter();
  const handTask = useHandTask();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  const { data: me } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  return useCallback(
    (task) =>
      mayMoveTask(task, me) && moveTargets(workspaces, task).length > 0
        ? () => {
            handTask(task);
            router.push({ pathname: MOVE_ROUTE, params: { task: task.id } });
          }
        : undefined,
    [router, handTask, workspaces, me],
  );
}

/**
 * The Move to workspace sheet over the task `taskId` names: the account's
 * other workspaces, each with its tile and who shares it, or why its GitHub
 * cannot take the task, the first that can chosen; under them what the move
 * does for the one chosen, as the panel's dialog says it; and Move in the
 * bar, which moves the task and closes the sheet at once, the phone following
 * it into its new workspace, and where the service refuses, the app's
 * failure notice says so and the phone goes back to where the task stands. The sheet is the
 * move's confirmation, as the panel's dialog is, since a task moved
 * elsewhere leaves its workspace's members.
 */
export function MoveTaskScreen({ taskId }: { readonly taskId: string }) {
  const router = useRouter();
  const colors = useColors();
  const half = useSheetAtHalf();
  const acts = useHostActs();
  const write = useWrite();
  const overview = useTaskOverview(taskId);
  // Note that the sheet draws the task its page handed it until its own read holds the task, so it never says Task not found of one the page under it draws.
  const handed = useHandedTask(taskId);
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const [picked, setPicked] = useState<string | undefined>(undefined);

  const task = overview?.task ?? handed;
  const repository = task?.repository ?? null;
  const targets = task === undefined ? [] : moveTargets(workspaces, task);
  const chosen = moveChosen(targets, picked, repository);
  const from = workspaces.find((workspace) => workspace.id === task?.workspaceId);
  const personalId = workspaces[0]?.id;

  const { choose } = useChosenWorkspace(workspaces);
  // Note that a second tap can land before the sheet has gone, so a press is read off a ref.
  const sent = useRef(false);

  // Note that the move is a declared write, drawn in the workspace it goes to at once, so the phone follows the task there and the sheet closes as it goes, as the panel's list follows it. A refusal is said by the app's failure notice with Try again, and the phone goes back to the workspace the task stands in.
  // Note that a move turns on the workspace and repository the task stands in, so it waits while only the handed row stands, until the sheet's own read holds the task.
  const settled = overview !== undefined;

  const move = () => {
    if (!settled || task === undefined || chosen === undefined || sent.current) return;
    sent.current = true;
    choose(chosen.id);
    router.back();

    // Note that the phone is put back, and forward again on a Try again that goes, only while it still works where the move left it.
    void write(() => acts[ACT_KIND.TASKS_MOVE]({ taskId: task.id, workspaceId: chosen.id }), {
      refused: (answer) => ("failure" in answer ? TASK_MOVE_WORDS.REFUSED : undefined),
      retry: true,
      // Note that a newer move of the task makes this one's Try again do nothing, so it never sends the task back where it was moved from since.
      subject: { kind: WRITE_SUBJECT.TASK_WORKSPACE, id: task.id },
      went: BUZZ.SUCCESS,
      done: () => {
        if (from !== undefined) chooseOver(from.id, chosen.id);
      },
    }).then((moved) => {
      if (!moved && from !== undefined) chooseOver(chosen.id, from.id);
    });
  };

  const bar = (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: TASK_MOVE_WORDS.TITLE,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: half ? NO_GROUND : colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={() => router.back()}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button disabled={!settled || chosen === undefined} onPress={move}>
          {moveVerb(chosen)}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );

  if (task === undefined) {
    return (
      <>
        {bar}
        <Screen clear={half}>
          <EmptyState title={WORDS.TASK_NOT_FOUND} symbol={GLYPH.NOT_FOUND} />
        </Screen>
      </>
    );
  }

  // Note that where no workspace can take the task the footer says why, rather than leave a dimmed list and a dimmed Move to explain themselves.
  const effects =
    chosen === undefined
      ? repository === null
        ? undefined
        : moveNoneTakesWords(repository)
      : [moveLossParts(from, chosen), moveGainParts(chosen), moveAgentsParts(chosen)]
          .map(movePartsText)
          .join("\n");

  return (
    <>
      {bar}
      <Screen clear={half}>
        <SettingsForm clear={half}>
          <ListSection title={moveTitle(task.name)} footer={effects}>
            <WorkspacePickRows
              options={targets.map((workspace) => ({
                workspace: switcherWorkspace(workspace, workspace.id === personalId, photos),
                line: moveTargetLine(workspace, repository, personalId),
                disabled: !workspaceTakesTask(workspace, repository),
              }))}
              picked={chosen?.id}
              onPick={setPicked}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
