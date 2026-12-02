import {
  FOLLOWING_FACES,
  FOLLOWING_WORDS,
  followerMachinesSentence,
} from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import {
  ActionRow,
  BAR_TITLE,
  EmptyState,
  FollowerRow,
  GLYPH,
  glyphSymbol,
  ListSection,
  NO_GROUND,
  type PageFollowing,
  Screen,
  SettingsForm,
  ToggleRow,
  useColors,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useSheetAtHalf } from "../sheet-stack.js";
import { useHandedTask, useHandTask } from "../tasks/handed-task.js";
import { type FollowerFace, type TaskFollowing, useTaskFollowing } from "../tasks/use-following.js";
import { useAddFollowerDoor } from "./follower-screens.js";

const SHEET_WORDS = {
  OPENS: "Opens who follows the task",
  DONE: "Done",
  NOT_FOUND: "Task not found",
} as const;

const FOLLOWING_ROUTE = "/task-following";

function whoseMachines(face: FollowerFace): string {
  return face.you ? "your" : `${face.name}’s`;
}

function useOpenFollowing(): (task: TaskSummary) => void {
  const router = useRouter();
  const handTask = useHandTask();

  return (task) => {
    handTask(task);
    router.push({ pathname: FOLLOWING_ROUTE, params: { task: task.id } });
  };
}

export function useFollowingChip(task: TaskSummary): PageFollowing | undefined {
  const following = useTaskFollowing(task.id, task);
  const open = useOpenFollowing();

  if (following === undefined) return undefined;
  const { followers } = following;

  return {
    label: following.chipWords,
    faces: followers
      .slice(0, FOLLOWING_FACES)
      .map(({ userId, name, picture }) => ({ id: userId, name, picture })),
    more: Math.max(0, followers.length - FOLLOWING_FACES),
    hint: SHEET_WORDS.OPENS,
    heard: followers.map((face) => (face.you ? FOLLOWING_WORDS.YOU : face.name)).join(", "),
    onPress: () => open(following.task),
  };
}

function OwnRows({ following }: { readonly following: TaskFollowing }) {
  const { reader } = following;

  if (reader === undefined) {
    return (
      <ListSection>
        <ActionRow
          label={FOLLOWING_WORDS.FOLLOW}
          symbol={GLYPH.FOLLOW}
          disabled={!following.settled}
          onPress={following.follow}
        />
      </ListSection>
    );
  }

  return (
    <ListSection>
      <ToggleRow
        label={FOLLOWING_WORDS.MACHINES}
        on={reader.machines}
        disabled={!following.settled}
        onChange={following.setMachines}
      />
      <ActionRow
        label={FOLLOWING_WORDS.UNFOLLOW}
        symbol={GLYPH.UNFOLLOW}
        disabled={reader.assignee || !following.settled}
        detail={reader.assignee ? FOLLOWING_WORDS.ASSIGNEE_STAYS : undefined}
        onPress={following.unfollow}
      />
    </ListSection>
  );
}

export function TaskFollowingScreen({ taskId }: { readonly taskId: string }) {
  const colors = useColors();
  const router = useRouter();
  const following = useTaskFollowing(taskId, useHandedTask(taskId));
  const addFollower = useAddFollowerDoor();
  const half = useSheetAtHalf();

  const bar = (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: FOLLOWING_WORDS.CHIP,
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: half ? NO_GROUND : colors.GROUPED },
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={SHEET_WORDS.DONE}
          onPress={() => router.back()}
        >
          {SHEET_WORDS.DONE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );

  if (following === undefined) {
    return (
      <>
        {bar}
        <Screen clear={half}>
          <EmptyState title={SHEET_WORDS.NOT_FOUND} symbol={GLYPH.NOT_FOUND} />
        </Screen>
      </>
    );
  }

  return (
    <>
      {bar}
      <Screen clear={half}>
        <SettingsForm clear={half}>
          {following.followers.length === 0 ? null : (
            <ListSection>
              {following.followers.map((face) => (
                <FollowerRow
                  key={face.userId}
                  name={face.you ? FOLLOWING_WORDS.YOU : face.name}
                  id={face.userId}
                  picture={face.picture}
                  role={face.assignee ? FOLLOWING_WORDS.ASSIGNEE : undefined}
                  machines={face.machines}
                  heard={followerMachinesSentence(face, whoseMachines(face))}
                />
              ))}
            </ListSection>
          )}
          <OwnRows following={following} />
          <ListSection>
            <ActionRow
              label={FOLLOWING_WORDS.ADD_FOLLOWER}
              symbol={GLYPH.INVITE}
              onPress={() => addFollower(following.task)}
            />
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
