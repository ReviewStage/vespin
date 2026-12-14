import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { searchTokens } from "@repo/features/search-tokens";
import {
  NO_TASKS_MATCH,
  relationSubject,
  relationWhyNot,
  TASK_RELATION_ORDER,
  TASK_RELATION_SEARCH,
  TASK_RELATION_VERBS,
  type TaskRelationSubject,
} from "@repo/features/task-relation-model";
import { searchedTasks } from "@repo/features/task-tree-model";
import {
  TASK_RELATION_KIND,
  type TaskRelationKind,
  type TaskSummary,
} from "@repo/features/task-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { workspaceKeyName } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  BAR_TITLE,
  BUTTON_LOOK,
  EmptyState,
  GLYPH,
  type Glyph,
  LIST_LOOK,
  LinkRow,
  ListSection,
  RelationRow,
  RowList,
  Screen,
  TRY_AGAIN_WORDS,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { SPLIT_TAB, usePickInPlace } from "../split-route.js";
import { useOnTab } from "../tab-route.js";
import { useHandedTask, useHandTask } from "../tasks/handed-task.js";
import { useTaskLive } from "../tasks/task-live.js";
import { askSubTaskAdd } from "../tasks/use-quick-add.js";
import { useTaskRelationWrites } from "../tasks/use-relations.js";
import { useTaskOverview, useWorkspaceTasksRead } from "../tasks/use-tasks.js";
import { TaskMissing } from "./task-missing.js";

const WORDS = {
  CANCEL: "Cancel",
} as const;

export const RELATION_KIND_SYMBOL = {
  [TASK_RELATION_KIND.SUB_TASK]: GLYPH.SUB_TASK,
  [TASK_RELATION_KIND.PARENT]: GLYPH.PARENT_TASK,
  [TASK_RELATION_KIND.BLOCKED_BY]: GLYPH.BLOCKED_BY,
  [TASK_RELATION_KIND.BLOCKS]: GLYPH.BLOCKS,
} as const satisfies Record<TaskRelationKind, Glyph>;

export type OpenRelation = (task: TaskSummary, kind: TaskRelationKind) => void;

export function useOpenRelation(): OpenRelation {
  const router = useRouter();
  const handTask = useHandTask();

  return (task, kind) => {
    handTask(task);
    router.push({ pathname: "/task-relation", params: { task: task.id, kind } });
  };
}

const READING_TASK = loadingWords("the task");

const TASK_UNREAD = readFailedWords("the task");

export function isRelationKind(word: string | undefined): word is TaskRelationKind {
  return TASK_RELATION_ORDER.some((kind) => kind === word);
}

interface Candidate {
  readonly task: TaskSummary;
  readonly key: string | undefined;
  readonly why: string | undefined;
}

function candidatesFor(
  subject: TaskRelationSubject,
  tasks: readonly TaskSummary[],
  kind: TaskRelationKind,
  workspaceName: string | undefined,
  search: string,
): readonly Candidate[] {
  const tokens = searchTokens(search);
  const byId = new Map(tasks.map((each) => [each.id, each]));

  const offered =
    tokens.length === 0
      ? tasks.filter((each) => each.workspaceId === subject.workspaceId)
      : searchedTasks({ tasks, workspaceId: subject.workspaceId, workspaceName, tokens });

  const candidates = offered
    .filter((each) => each.id !== subject.id)
    .map((each) => ({
      task: each,
      key:
        workspaceName === undefined || each.number === undefined
          ? undefined
          : taskKey(workspaceName, each.number),
      why: relationWhyNot(subject, each, kind, byId),
    }));

  return [
    ...candidates.filter((each) => each.why === undefined),
    ...candidates.filter((each) => each.why !== undefined),
  ];
}

export function TaskRelationScreen({
  taskId,
  kind,
}: {
  readonly taskId: string;
  readonly kind: TaskRelationKind;
}) {
  const router = useRouter();
  const onTab = useOnTab();
  const pickInPlace = usePickInPlace(SPLIT_TAB.TASKS);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const handTask = useHandTask();
  const colors = useColors();
  const overview = useTaskOverview(taskId);
  const handed = useHandedTask(taskId);
  const live = useTaskLive(taskId);
  const task = overview?.task ?? handed;
  const drawn = useWorkspaceTasksRead(task?.workspaceId);
  const writes = useTaskRelationWrites();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const [search, setSearch] = useState("");
  const closeSheet = () => router.back();

  const bar = (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerTintColor: colors.TEXT,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.SIDEBAR },
        }}
      >
        <Stack.Title style={{ ...BAR_TITLE.SCREEN, color: colors.TEXT }}>
          {TASK_RELATION_VERBS[kind].head}
        </Stack.Title>
        <Stack.SearchBar
          placeholder={TASK_RELATION_SEARCH[kind].find}
          hideWhenScrolling={false}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={closeSheet}>{WORDS.CANCEL}</Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );

  if (task === undefined) {
    return (
      <>
        {bar}
        <Screen>
          <TaskMissing taskId={taskId} />
        </Screen>
      </>
    );
  }

  const subject = relationSubject(task, overview?.document, kind);

  if (subject === undefined) {
    const retry = overview?.documentRetry;

    return (
      <>
        {bar}
        <Screen>
          {retry === undefined ? (
            <EmptyState title={READING_TASK} symbol={GLYPH.TASK} loading />
          ) : (
            <EmptyState
              title={TASK_UNREAD}
              symbol={GLYPH.TASK}
              readFailed
              action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
            />
          )}
        </Screen>
      </>
    );
  }

  const listed = workspaces.find((each) => each.id === subject.workspaceId);
  const workspaceName = listed === undefined ? undefined : workspaceKeyName(listed);

  const candidates =
    overview === undefined ? [] : candidatesFor(subject, drawn.tasks, kind, workspaceName, search);

  const byId = new Map(candidates.map((each) => [each.task.id, each]));

  const pick = (id: string) => {
    const picked = byId.get(id);

    if (!live || overview === undefined || picked === undefined || picked.why !== undefined) return;
    writes.relate(subject.id, kind, id);
    closeSheet();
  };

  const newSubTask =
    kind === TASK_RELATION_KIND.SUB_TASK ? (
      <LinkRow
        symbol={GLYPH.ADD}
        label={TASK_RELATION_SEARCH[kind].create}
        onPress={() => {
          handTask(task);
          askSubTaskAdd(subject.id);

          if (regular) pickInPlace(subject.id);
          else
            router.dismissTo(
              onTab(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: subject.id })),
            );
        }}
      />
    ) : null;

  return (
    <>
      {bar}
      <Screen>
        {candidates.length === 0 && newSubTask === null && drawn.read && overview !== undefined ? (
          <EmptyState title={NO_TASKS_MATCH} symbol={GLYPH.NOT_FOUND} />
        ) : (
          <RowList key={live ? "live" : "kept"} look={LIST_LOOK.PLAIN} onSelect={pick}>
            <ListSection>
              {newSubTask}
              {candidates.map(({ task, key, why }) => (
                <RelationRow
                  key={task.id}
                  id={task.id}
                  name={task.name}
                  status={task.status}
                  relation={why ?? key ?? ""}
                  faded={why !== undefined || !live}
                />
              ))}
            </ListSection>
          </RowList>
        )}
      </Screen>
    </>
  );
}
