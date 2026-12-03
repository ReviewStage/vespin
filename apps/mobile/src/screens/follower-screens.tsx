import { FOLLOWING_WORDS } from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { readFailedWords, readingWords } from "@repo/features/words";
import {
  BAR_TITLE,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  PersonPickRows,
  Screen,
  SettingsForm,
  useColors,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { useHandedTask, useHandTask } from "../tasks/handed-task.js";
import { useTaskLive } from "../tasks/task-live.js";
import { useFollowerOffer } from "../tasks/use-follower-offer.js";
import { useTaskOverview } from "../tasks/use-tasks.js";

const WORDS = {
  CANCEL: "Cancel",
  TASK_NOT_FOUND: "Task not found",
  MEMBERS: "Members",
  READING: readingWords("the members"),
  READ_FAILED: readFailedWords("the members"),
  NO_ONE: "No one else is in this workspace",
} as const;

const ADD_FOLLOWER_ROUTE = "/add-follower";

export function useAddFollowerDoor(): (task: TaskSummary) => void {
  const router = useRouter();
  const handTask = useHandTask();

  return useCallback(
    (task) => {
      handTask(task);
      router.push({ pathname: ADD_FOLLOWER_ROUTE, params: { task: task.id } });
    },
    [router, handTask],
  );
}

export function AddFollowerScreen({ taskId }: { readonly taskId: string }) {
  const router = useRouter();
  const colors = useColors();
  const handed = useHandedTask(taskId);
  const read = useTaskOverview(taskId)?.task;
  const live = useTaskLive(taskId);
  const settled = read !== undefined && live;
  const task = read ?? handed;
  const offer = useFollowerOffer(task);
  const sent = useRef(false);

  const add = (userId: string) => {
    if (!settled || sent.current) return;
    sent.current = true;
    void offer.add(userId);
    router.back();
  };

  const bar = (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: FOLLOWING_WORDS.ADD_FOLLOWER,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.GROUPED },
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
    </>
  );

  const { people, failed } = offer;

  const body =
    task === undefined ? (
      <EmptyState title={WORDS.TASK_NOT_FOUND} symbol={GLYPH.NOT_FOUND} />
    ) : failed ? (
      <EmptyState title={WORDS.READ_FAILED} symbol={GLYPH.PEOPLE} readFailed retry={offer.retry} />
    ) : people === undefined ? (
      <EmptyState title={WORDS.READING} symbol={GLYPH.PEOPLE} loading />
    ) : people.length === 0 ? (
      <EmptyState title={WORDS.NO_ONE} symbol={GLYPH.PEOPLE} />
    ) : (
      <SettingsForm>
        <ListSection title={WORDS.MEMBERS}>
          <PersonPickRows
            options={settled ? people : people.map((person) => ({ ...person, disabled: true }))}
            onPick={add}
          />
        </ListSection>
      </SettingsForm>
    );

  return (
    <>
      {bar}
      <Screen>{body}</Screen>
    </>
  );
}
