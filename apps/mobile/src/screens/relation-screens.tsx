// relation-screens.tsx -- the Task relation sheet: the four kinds a task may be related to another as, then the workspace's other tasks, searched by name or key, a pick relating them at once, as the panel's Task relation menu does.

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
import { readFailedWords, readingWords } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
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
  useColors,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHandedTask, useHandTask } from "../tasks/handed-task.js";
import { useTaskRelationWrites } from "../tasks/use-relations.js";
import { useTaskOverview, useWorkspaceTasksRead } from "../tasks/use-tasks.js";
import { TaskMissing } from "./task-missing.js";

/** The sheet's own words. */
const WORDS = {
  CANCEL: "Cancel",
  TASK_NOT_FOUND: "Task not found",
} as const;

/** Each kind's glyph, the SF Symbol nearest the panel's icon for it, which leads its row among the kinds and in a task's Task relation menu. */
export const RELATION_KIND_SYMBOL = {
  [TASK_RELATION_KIND.SUB_TASK]: GLYPH.SUB_TASK,
  [TASK_RELATION_KIND.PARENT]: GLYPH.PARENT_TASK,
  [TASK_RELATION_KIND.BLOCKED_BY]: GLYPH.BLOCKED_BY,
  [TASK_RELATION_KIND.BLOCKS]: GLYPH.BLOCKS,
} as const satisfies Record<TaskRelationKind, Glyph>;

/** Opens the Task relation sheet over a task, as the page draws it, on the kind of relation it makes. */
export type OpenRelation = (task: TaskSummary, kind: TaskRelationKind) => void;

/** The door to the Task relation sheet, as a task's menus and page open it, handing the sheet the task as the page draws it (`useHandTask`). */
export function useOpenRelation(): OpenRelation {
  const router = useRouter();
  const handTask = useHandTask();

  return (task, kind) => {
    handTask(task);
    router.push({ pathname: "/task-relation", params: { task: task.id, kind } });
  };
}

/** What the sheet says while the task's document, which holds its blocks where its row names none, is first read. */
const READING_TASK = readingWords("the task");

/** What the page says where the task's blocks could not be read, beside Try again. */
const TASK_UNREAD = readFailedWords("the task");

const TRY_AGAIN = "Try again";

/** Whether a route's word names one of the four kinds. */
export function isRelationKind(word: string | undefined): word is TaskRelationKind {
  return TASK_RELATION_ORDER.some((kind) => kind === word);
}

/** A task offered for a kind: the task, its key, and why it cannot take the kind, where it cannot. */
interface Candidate {
  readonly task: TaskSummary;
  readonly key: string | undefined;
  readonly why: string | undefined;
}

/**
 * The tasks the sheet offers for `kind`: the workspace's others, or those
 * a search finds by name, repository, or key, each one that cannot take the
 * kind kept with why, as the panel's menu dims it, after those that can.
 */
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

  // Note that the tasks it can take stand first, each group in the list's order, so a phone's short sheet opens on what a press can pick rather than on rows dimmed with why.
  return [
    ...candidates.filter((each) => each.why === undefined),
    ...candidates.filter((each) => each.why !== undefined),
  ];
}

/**
 * The Task relation sheet over a task, on the kind its menu named, as the
 * panel's menu asks: the workspace's other tasks under the system's search
 * field, which says which way round the relation stands, each by its status
 * ring, its name, and its key, or, where it cannot take the kind, dimmed with
 * why. A pick relates the two at once and closes the sheet; a dimmed task
 * picks nothing. On Add sub-task, New sub-task leads the list, opening New
 * task for one in the sheet's place.
 */
export function TaskRelationScreen({
  taskId,
  kind,
}: {
  readonly taskId: string;
  readonly kind: TaskRelationKind;
}) {
  const router = useRouter();
  const handTask = useHandTask();
  const colors = useColors();
  const overview = useTaskOverview(taskId);
  // Note that the sheet draws the task its page handed it until its own read holds the task, so it never says Task not found of one the page under it draws.
  const handed = useHandedTask(taskId);
  const task = overview?.task ?? handed;
  // Note that the sheet offers every task of the task's workspace the list holds, which the page under it, reading only the tasks it draws, does not.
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
        {/* Note that the title is the bar's own (`Stack.Title`), as its search and Cancel are, since the root stack's title for the sheet stood over one set in the options. */}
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

  // Note that a task not yet read is on its way, so the sheet reads rather than say it is gone (`TaskMissing`).
  if (task === undefined) {
    return (
      <>
        {bar}
        <Screen>
          <TaskMissing taskId={taskId} notFound={WORDS.TASK_NOT_FOUND} />
        </Screen>
      </>
    );
  }

  // Note that a block is judged by the row's blocks, and waits on the task's document only where a service before rows carried them names none.
  const subject = relationSubject(task, overview?.document, kind);

  if (subject === undefined) {
    const retry = overview?.documentRetry;

    // Note that a read that failed says so with Try again, rather than a spinner that would wait on nothing.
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
              action={{ label: TRY_AGAIN, onPress: retry, look: BUTTON_LOOK.BORDERED }}
            />
          )}
        </Screen>
      </>
    );
  }

  const workspaceName = workspaces.find((each) => each.id === subject.workspaceId)?.name;

  // Note that no task is offered while only the handed row stands, since a pick turns on the task's own relations as its read holds them, and a row drawn but refused would hold the list's native selection past the read's landing.
  const candidates =
    overview === undefined ? [] : candidatesFor(subject, drawn.tasks, kind, workspaceName, search);

  const byId = new Map(candidates.map((each) => [each.task.id, each]));

  // Note that a relation turns on the task's own relations as drawn, so a pick waits for the sheet's own read of the task, which offers no task until then.
  const pick = (id: string) => {
    const picked = byId.get(id);

    if (overview === undefined || picked === undefined || picked.why !== undefined) return;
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
          router.replace({ pathname: "/start-task", params: { parent: subject.id } });
        }}
      />
    ) : null;

  return (
    <>
      {bar}
      <Screen>
        {/* Note that No tasks match is said only once the workspace's tasks are read, never of a list still on its way from the phone's kept rows. */}
        {candidates.length === 0 && newSubTask === null && drawn.read && overview !== undefined ? (
          <EmptyState title={NO_TASKS_MATCH} symbol={GLYPH.NOT_FOUND} />
        ) : (
          <RowList look={LIST_LOOK.PLAIN} onSelect={pick}>
            <ListSection>
              {newSubTask}
              {candidates.map(({ task, key, why }) => (
                <RelationRow
                  key={task.id}
                  id={task.id}
                  name={task.name}
                  status={task.status}
                  relation={why ?? key ?? ""}
                  faded={why !== undefined}
                />
              ))}
            </ListSection>
          </RowList>
        )}
      </Screen>
    </>
  );
}
