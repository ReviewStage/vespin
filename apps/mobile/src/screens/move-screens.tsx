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
import { useTaskLive } from "../tasks/task-live.js";
import { useTaskOverview } from "../tasks/use-tasks.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";

const WORDS = {
  CANCEL: "Cancel",
  TASK_NOT_FOUND: "Task not found",
} as const;

const MOVE_ROUTE = "/move-task";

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

export function MoveTaskScreen({ taskId }: { readonly taskId: string }) {
  const router = useRouter();
  const colors = useColors();
  const half = useSheetAtHalf();
  const acts = useHostActs();
  const write = useWrite();
  const overview = useTaskOverview(taskId);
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
  const sent = useRef(false);

  const live = useTaskLive(taskId);
  const settled = overview !== undefined && live;

  const move = () => {
    if (!settled || task === undefined || chosen === undefined || sent.current) return;
    sent.current = true;
    choose(chosen.id);
    router.back();

    void write(() => acts[ACT_KIND.TASKS_MOVE]({ taskId: task.id, workspaceId: chosen.id }), {
      refused: (answer) => ("failure" in answer ? TASK_MOVE_WORDS.REFUSED : undefined),
      retry: true,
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
