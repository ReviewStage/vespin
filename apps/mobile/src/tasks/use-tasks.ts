import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxWaiting } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PageLine } from "@repo/features/page-wire";
import { PERSON_PAGE_WORDS } from "@repo/features/person-page-words";
import { READ_MARK } from "@repo/features/read-mark";
import { readMarkStay } from "@repo/features/read-mark-stay";
import { type SearchFoundTasks, searchFoundTasks } from "@repo/features/search-found-model";
import { searchTokens } from "@repo/features/search-tokens";
import { inAgentListOrder, taskAgentsWorking } from "@repo/features/task-agents-model";
import {
  type ChildTaskCount,
  childTaskCounts,
  NO_REPOSITORY,
  type TaskListView,
  tasksHeadOf,
} from "@repo/features/task-list-model";
import {
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionIcon,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import {
  NO_TASK_SECTIONS,
  newSectionWrites,
  placeWrites,
  SECTION_WRITE_FAILED_NOTE,
  sectionOfTask,
  sectionOrder,
  undeleteWrites,
  unplaceAllWrites,
  workspaceSections,
} from "@repo/features/task-sections-model";
import {
  searchedTasks,
  type TaskRowFace,
  type TaskRowLook,
  type TaskTree,
  taskRowFace,
  taskRowLook,
  taskTree,
} from "@repo/features/task-tree-model";
import {
  isTaskSettled,
  type ListedPullRequest,
  type RepositoryPin,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  type HeldTaskWrites,
  heldLetGo,
  heldWritten,
  NO_HELD_TASK_WRITES,
  TASK_HELD,
  type TaskHeldWrite,
  tasksWithWrites,
} from "@repo/features/task-writes-drawn";
import {
  ASSIGNEE_FAILED_NOTE,
  DELETE_FAILED_NOTE,
  deleteTaskWords,
  keptStatusWords,
  MARK_FAILED_NOTES,
  PRIORITY_FAILED_NOTE,
  RENAME_FAILED_NOTE,
  REPOSITORY_PIN_FAILED_NOTES,
  repositoryChangeFailureNote,
  type StopAgentsWords,
  settleFailedNote,
  settleStopWords,
  TASK_MARK,
} from "@repo/features/tasks-model";
import {
  serviceTaskSearchQuery,
  TASK_SEARCH_PAUSE_MILLIS,
  TASKS_READ,
} from "@repo/features/tasks-view";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  answerKeeper,
  selectInboxReader,
  selectTaskListListed,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import {
  HELD_STANDING,
  heldRead,
  taskListStanding,
  heldValue as valueHeld,
} from "@repo/host/held-read";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  BUZZ,
  type Buzz,
  heldValue,
  type MenuPhotoFile,
  QUIET_ROW_QUESTION,
  type RowAsker,
  type RowQuestion,
  SHAKE_UNDO_ACTION,
  useHeldValue,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useWholeListRead } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useInboxWaiting } from "../inbox/inbox-groups.js";
import { type ListedMember, useListedMembers, useMemberPictures } from "../member-pictures.js";
import { useMenuPhotos, useMenuRepositoryPictures } from "../menu-photos.js";
import { registerShakeUndo } from "../shake-undo/shake-undo.js";
import { useOnScreen } from "../use-on-screen.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  sendRepositoryPin,
  sendSectionWrites,
  useDrawnRepositoryPins,
  useDrawnSections,
} from "./sidebar-drawn.js";
import { useSubTaskReads } from "./sub-task-reads.js";
import {
  useAgentPullRequestsOnTasks,
  useAgentsOnTasks,
  useTaskChildrenOf,
  useTaskPullRequestsOf,
  useTaskRow,
  useTaskRowsOf,
  useTaskWindow,
  useTaskWindowRead,
} from "./task-windows.js";
import { useTreeView } from "./tree-view.js";
import { useFollowWrite } from "./use-following.js";
import { useHeldTasksNamed } from "./use-found-task.js";
import { type TaskRelationWrites, useTaskRelationWrites } from "./use-relations.js";
import { useWorkspaceRepositories } from "./use-start.js";

const NO_TASK_IDS: readonly string[] = [];

function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} failed.`, error);
}

export function useTasksWorkspace(): Workspace | undefined {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return useChosenWorkspace(workspaces).chosen;
}

export function useWaiting(workspaceId: string | undefined): InboxWaiting {
  return useInboxWaiting(workspaceId);
}

type SetStatus = (taskId: string, status: TaskStatus, stopAgents?: true) => void;

function workingAgentsIn(
  listed: readonly ListedAgent[] | undefined,
  tasks: readonly TaskSummary[],
): (taskId: string) => number {
  return (taskId) =>
    taskAgentsWorking(listed, tasks.find((task) => task.id === taskId) ?? { id: taskId });
}

type HeldStatuses = ReadonlyMap<string, TaskStatus>;

const heldStatuses = heldValue<HeldStatuses>(new Map());

const heldWrites = heldValue<HeldTaskWrites>(NO_HELD_TASK_WRITES);

function withHeld(
  tasks: readonly TaskSummary[],
  held: HeldStatuses,
  writes: HeldTaskWrites,
): readonly TaskSummary[] {
  const written = tasksWithWrites(tasks, writes);

  if (held.size === 0) return written;

  return written.map((task) => {
    const status = held.get(task.id);

    return status === undefined ? task : { ...task, status };
  });
}

function sentHeld<Answer>(
  taskId: string,
  write: TaskHeldWrite,
  act: () => PromiseLike<Answer>,
): Promise<Answer> {
  heldWrites.set(heldWritten(heldWrites.read(), taskId, write));

  return Promise.resolve(act()).finally(() =>
    heldWrites.set(heldLetGo(heldWrites.read(), taskId, write)),
  );
}

type UseStatusWritesResult = {
  readonly held: HeldStatuses;
  readonly setStatus: SetStatus;
};

function useStatusWrites(): UseStatusWritesResult {
  const acts = useHostActs();
  const write = useWrite();
  const held = useHeldValue(heldStatuses);
  const heldIds = useMemo(() => [...held.keys()], [held]);
  const drawnRows = useTaskRowsOf(heldIds);
  useEffect(() => {
    const drawn = [...held].filter(([id, status]) =>
      drawnRows.some((task) => task.id === id && task.status === status),
    );

    if (drawn.length === 0) return;
    heldStatuses.set(
      new Map([...heldStatuses.read()].filter(([id]) => !drawn.some(([at]) => at === id))),
    );
  }, [drawnRows, held]);

  const setStatus: SetStatus = (taskId, status, stopAgents) => {
    const letGo = () =>
      heldStatuses.set(new Map([...heldStatuses.read()].filter(([id]) => id !== taskId)));

    const stopping = stopAgents === undefined ? undefined : { stopAgents };
    write(
      () => {
        heldStatuses.set(new Map(heldStatuses.read()).set(taskId, status));

        return acts[ACT_KIND.TASKS_SET_STANDING]({ taskId, status, ...stopping }).then(
          (landed) => {
            if (!landed) letGo();

            return landed;
          },
          (cause: unknown) => {
            letGo();
            throw cause;
          },
        );
      },
      {
        refused: (landed) => (landed ? undefined : settleFailedNote(status, 1)),
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_STATUS, id: taskId },
        went: BUZZ.SUCCESS,
      },
    );
  };

  return { held, setStatus };
}

interface Assignee {
  readonly userId: string;
  readonly name: string;
}

export interface TaskWrites {
  readonly rename: (taskId: string, name: string) => void;
  readonly remove: (taskId: string) => void;
  readonly setPriority: (taskId: string, priority: TaskPriority) => void;
  readonly setAssignee: (taskId: string, assignee: Assignee | null) => void;
}

export function useTaskWrites(): TaskWrites {
  const acts = useHostActs();
  const write = useWrite();

  return useMemo(
    () => ({
      rename: (taskId, name) => {
        write(() => acts[ACT_KIND.TASKS_RENAME]({ taskId, name }), {
          refused: (landed) => (landed ? undefined : RENAME_FAILED_NOTE),
          unanswered: RENAME_FAILED_NOTE,
          retry: true,
          subject: { kind: WRITE_SUBJECT.TASK_NAME, id: taskId },
          went: BUZZ.SUCCESS,
        });
      },
      remove: (taskId) => {
        write(() => acts[ACT_KIND.TASKS_DELETE]({ taskId }), {
          refused: (landed) => (landed ? undefined : DELETE_FAILED_NOTE),
          unanswered: DELETE_FAILED_NOTE,
          retry: true,
          went: BUZZ.WARNING,
        });
      },
      setPriority: (taskId, priority) => {
        write(
          () =>
            sentHeld(taskId, { kind: TASK_HELD.PRIORITY, priority }, () =>
              acts[ACT_KIND.TASKS_SET_STANDING]({ taskId, priority }),
            ),
          {
            refused: (landed) => (landed ? undefined : PRIORITY_FAILED_NOTE),
            retry: true,
            subject: { kind: WRITE_SUBJECT.TASK_PRIORITY, id: taskId },
            went: BUZZ.SUCCESS,
          },
        );
      },
      setAssignee: (taskId, assignee) => {
        const standing =
          assignee === null
            ? { assigneeId: null }
            : { assigneeId: assignee.userId, assigneeName: assignee.name };

        write(
          () =>
            sentHeld(taskId, { kind: TASK_HELD.ASSIGNEE, assignee }, () =>
              acts[ACT_KIND.TASKS_SET_STANDING]({ taskId, ...standing }),
            ),
          {
            refused: (landed) => (landed ? undefined : ASSIGNEE_FAILED_NOTE),
            retry: true,
            subject: { kind: WRITE_SUBJECT.TASK_ASSIGNEE, id: taskId },
            went: BUZZ.SUCCESS,
          },
        );
      },
    }),
    [acts, write],
  );
}

export interface TaskPlacing {
  readonly sections: readonly TaskSection[];
  readonly sectionOf: (taskId: string) => string | undefined;
  readonly moveToSection: (taskId: string, sectionId: string | null) => void;
  readonly placeStarted: (taskId: string, sectionId: string) => void;
  readonly repositories: readonly string[];
  readonly repositoryPictureOf: (repository: string) => MenuPhotoFile | undefined;
  readonly setRepository: (taskId: string, repository: string | null) => void;
  readonly renameSection: (section: TaskSection, title: string) => void;
  readonly deleteSection: (section: TaskSection) => void;
  readonly setSectionIcon: (section: TaskSection, icon: TaskSectionIcon | null) => void;
  readonly newSection:
    | ((title: string, task?: { readonly id: string; readonly workspaceId: string }) => void)
    | undefined;
  readonly pinnedRepositories: readonly string[];
  readonly pinRepository: (repository: string, pinned: boolean) => void;
}

export function useTaskPlacing(workspaceId: string | undefined): TaskPlacing {
  const acts = useHostActs();
  const write = useWrite();

  const { data: readSections = NO_TASK_SECTIONS } = useQuery({
    ...appStateQuery,
    select: (snapshot) => snapshot.tasks.taskSections ?? NO_TASK_SECTIONS,
  });

  const { data: readPins = NO_PINS } = useQuery({ ...appStateQuery, select: selectRepositoryPins });
  const state = useDrawnSections(readSections);
  const drawnPins = useDrawnRepositoryPins(readPins);

  const pinnedRepositories = useMemo(() => drawnPins.map((pin) => pin.repository), [drawnPins]);

  const { listed } = useWorkspaceRepositories(workspaceId);
  const repositoryPictureOf = useMenuRepositoryPictures(listed);

  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  }, [state]);

  return useMemo(() => {
    const sendSections = (
      writes: readonly TaskSectionWrite[],
      id: string,
      went: Buzz = BUZZ.SUCCESS,
    ) => {
      const [first, ...rest] = writes;

      if (first === undefined) return Promise.resolve(false);

      return write(() => sendSectionWrites(acts, [first, ...rest]), {
        refused: (landed) => (landed ? undefined : SECTION_WRITE_FAILED_NOTE),
        subject: { kind: WRITE_SUBJECT.TASK_SECTION, id },
        went,
      });
    };

    const standing = (section: TaskSection) =>
      current.current.sections.find((each) => each.id === section.id) ?? section;

    const renameSection = (section: TaskSection, title: string) => {
      const now = standing(section);
      const named = title.trim() === "" ? now.title : title.trim();

      if (named === now.title) return;
      void sendSections(
        [{ kind: TASK_SECTION_WRITE.EDIT, id: now.id, title: named, icon: now.icon ?? null }],
        now.id,
      );
    };

    const setSectionIcon = (section: TaskSection, icon: TaskSectionIcon | null) => {
      const now = standing(section);

      void sendSections(
        [{ kind: TASK_SECTION_WRITE.EDIT, id: now.id, title: now.title, icon }],
        now.id,
      );
    };

    const newSection = (
      inWorkspace: string,
      title: string,
      task?: { readonly id: string; readonly workspaceId: string },
    ) => {
      const id = randomUUID();

      void sendSections(newSectionWrites(id, title, inWorkspace, task, Date.now()), id);
    };

    const pinRepository = (repository: string, pinned: boolean) => {
      void write(() => sendRepositoryPin(acts, repository, pinned), {
        refused: (changed) =>
          changed
            ? undefined
            : pinned
              ? REPOSITORY_PIN_FAILED_NOTES.PIN
              : REPOSITORY_PIN_FAILED_NOTES.UNPIN,
        retry: true,
        subject: { kind: WRITE_SUBJECT.REPOSITORY_PIN, id: repository },
        went: BUZZ.LIGHT,
      });
    };

    const deleteSection = (section: TaskSection) => {
      const before = current.current;

      const withdraw = registerShakeUndo(SHAKE_UNDO_ACTION.DELETE_SECTION, () => {
        void sendSections(undeleteWrites(before, current.current, section, Date.now()), section.id);
      });

      void sendSections(
        [{ kind: TASK_SECTION_WRITE.DELETE, id: section.id }],
        section.id,
        BUZZ.WARNING,
      ).then((landed) => {
        if (!landed) withdraw();
      });
    };

    const move = (taskId: string, sectionId: string | null, went: Buzz | undefined) => {
      const [first, ...rest] =
        sectionId === null
          ? unplaceAllWrites([taskId])
          : placeWrites(sectionOrder(state, sectionId), taskId, sectionId, 0, Date.now());

      if (first === undefined) return;
      const alone = rest.every((each) => "taskId" in each && each.taskId === taskId);
      void write(() => sendSectionWrites(acts, [first, ...rest]), {
        refused: (landed) => (landed ? undefined : SECTION_WRITE_FAILED_NOTE),
        retry: alone,
        subject: { kind: WRITE_SUBJECT.TASK_SECTION, id: taskId },
        went,
      });
    };

    const setRepository = (taskId: string, repository: string | null) => {
      void write(() => acts[ACT_KIND.TASKS_SET_REPOSITORY]({ taskId, repository }), {
        refused: (answer) =>
          "failure" in answer ? repositoryChangeFailureNote(answer.failure) : undefined,
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_REPOSITORY, id: taskId },
        went: BUZZ.SUCCESS,
      });
    };

    return {
      sections: workspaceId === undefined ? [] : workspaceSections(state, workspaceId),
      sectionOf: (taskId: string) => sectionOfTask(state, taskId),
      moveToSection: (taskId: string, sectionId: string | null) =>
        move(taskId, sectionId, BUZZ.SUCCESS),
      placeStarted: (taskId: string, sectionId: string) => move(taskId, sectionId, undefined),
      repositories: listed,
      repositoryPictureOf,
      setRepository,
      renameSection,
      deleteSection,
      setSectionIcon,
      newSection:
        workspaceId === undefined
          ? undefined
          : (title: string, task?: { readonly id: string; readonly workspaceId: string }) =>
              newSection(workspaceId, title, task),
      pinnedRepositories,
      pinRepository,
    };
  }, [acts, write, state, workspaceId, listed, repositoryPictureOf, pinnedRepositories]);
}

export interface TasksListing {
  readonly tree: TaskTree;
  readonly treeView: TaskListView;
  readonly treeViewReady: boolean;
  readonly treeViewKnown: boolean;
  readonly changeTreeView: (part: Partial<TaskListView>) => void;
  readonly shared: boolean;
  readonly found: readonly TaskSummary[];
  readonly searching: boolean;
  readonly workspace: Workspace | undefined;
  readonly lookOf: (task: TaskSummary) => TaskRowLook;
  readonly subTasksOf: (taskId: string) => ChildTaskCount | undefined;
  readonly faceOf: (task: TaskSummary) => TaskRowFace | undefined;
  readonly pictureOf: (userId: string) => string | undefined;
  readonly menuPhotoOf: (userId: string) => MenuPhotoFile | undefined;
  readonly readerId: string | undefined;
  readonly members: readonly ListedMember[];
  readonly setPriority: TaskWrites["setPriority"];
  readonly setAssignee: TaskWrites["setAssignee"];
  readonly follow: (taskId: string, on: boolean) => void;
  readonly setStatus: SetStatus;
  readonly workingAgents: (taskId: string) => number;
  readonly markRead: (taskId: string, unread: boolean) => void;
  readonly pin: (taskId: string, pinned: boolean) => void;
  readonly sectionOf: (taskId: string) => string | undefined;
  readonly place: (taskId: string, sectionId: string | null) => Promise<boolean>;
  readonly rename: TaskWrites["rename"];
  readonly askDelete: (task: TaskSummary) => void;
  readonly rowAsks: (asker: RowAsker) => RowAsks;
  readonly glanceOf: (taskId: string) => TaskGlance;
  readonly placing: TaskPlacing;
  readonly relations: TaskRelationWrites;
  readonly doors: TaskRowDoors;
}

export interface TaskRowDoors {
  readonly history: (task: TaskSummary) => void;
  readonly moveDoor: (task: TaskSummary) => (() => void) | undefined;
}

interface TaskGlance {
  readonly waiting: number;
  readonly agents: readonly ListedAgent[];
}

function agentsByTask(
  listed: readonly ListedAgent[] | undefined,
): ReadonlyMap<string, readonly ListedAgent[]> {
  const byTask = new Map<string, ListedAgent[]>();

  for (const agent of listed ?? []) {
    const { taskId } = agent;

    if (taskId === null || agent.archivedAt !== undefined) continue;
    const onTask = byTask.get(taskId);

    if (onTask === undefined) byTask.set(taskId, [agent]);
    else onTask.push(agent);
  }

  return byTask;
}

function taskAgentsInOrder(
  byTask: ReadonlyMap<string, readonly ListedAgent[]>,
  taskId: string,
): readonly ListedAgent[] {
  return inAgentListOrder(byTask.get(taskId) ?? [], (agent) => agent);
}

function useServiceTaskSearch(search: string, listRead: boolean): boolean {
  const acts = useHostActs();
  const words = serviceTaskSearchQuery(search);
  const [answered, setAnswered] = useState<string | undefined>(undefined);

  useEffect(() => {
    setAnswered(undefined);

    if (!listRead || words === undefined) return;
    let standing = true;

    const pause = setTimeout(
      () =>
        void acts[ACT_KIND.TASKS_SEARCH]({ query: words })
          .catch(refused("The task search"))
          .finally(() => {
            if (standing) setAnswered(words);
          }),
      TASK_SEARCH_PAUSE_MILLIS,
    );

    return () => {
      standing = false;
      clearTimeout(pause);
    };
  }, [acts, listRead, words]);

  return listRead && words !== undefined && answered !== words;
}

function nameOf(
  userId: string,
  members: readonly ListedMember[],
  tasks: readonly TaskSummary[],
): string {
  return (
    members.find((member) => member.userId === userId)?.name ??
    tasks.find((task) => task.assignee?.userId === userId)?.assignee?.name ??
    PERSON_PAGE_WORDS.FORMER
  );
}

export type ReadListing = Omit<TasksListing, "askDelete" | "rowAsks" | "doors">;

function selectListingParts(state: AppStateSnapshot) {
  return {
    listStatus: state.tasks.listStatus,
    taskSections: state.tasks.taskSections,
    repositoryPins: state.tasks.repositoryPins,
    agentsListed: selectTaskListListed(state),
  };
}

const NO_PINS: readonly RepositoryPin[] = [];

const NO_TASKS: readonly TaskSummary[] = [];

const NO_PAGE_LINES: readonly PageLine[] = [];

const NO_TREE: TaskTree = {
  pinned: undefined,
  following: undefined,
  sections: [],
  tasksHead: "",
  tasks: [],
};

function selectRepositoryPins(state: AppStateSnapshot): readonly RepositoryPin[] {
  return state.tasks.repositoryPins ?? NO_PINS;
}

function useIdsOf(tasks: readonly { readonly id: string }[]): readonly string[] {
  return useSameIds(tasks.map(({ id }) => id));
}

function uniqueTasks(...lists: readonly (readonly TaskSummary[])[]): readonly TaskSummary[] {
  const seen = new Set<string>();

  return lists.flat().filter((task) => {
    if (seen.has(task.id)) return false;
    seen.add(task.id);

    return true;
  });
}

function reached(
  from: Iterable<string>,
  next: (id: string) => readonly string[],
): readonly string[] {
  const seen = new Set<string>();
  const waiting = [...from];

  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    waiting.push(...next(id));
  }

  return [...seen].toSorted();
}

function useSameIds(ids: readonly string[]): readonly string[] {
  const [held, hold] = useState<readonly string[]>(ids);
  const same = ids.length === held.length && ids.every((id, at) => id === held[at]);

  if (!same) hold(ids);

  return same ? held : ids;
}

function useTreeRows(reading: boolean, workspaceId: string | undefined): readonly TaskSummary[] {
  const open = useTaskWindow(reading ? { kind: TASK_WINDOW.OPEN, workspaceId } : undefined);
  const openIds = useIdsOf(open);
  const [below, setBelow] = useState<readonly string[]>(NO_TASK_IDS);
  const parentIds = useSameIds([...new Set([...openIds, ...below])].toSorted());

  const children = useTaskChildrenOf(parentIds);

  const held = useMemo(() => uniqueTasks(open, children), [open, children]);
  const [above, setAbove] = useState<readonly string[]>(NO_TASK_IDS);
  const askedAbove = useSameIds(above);

  const ancestors = useTaskWindow(
    askedAbove.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: askedAbove },
  );

  useEffect(() => {
    const byParent = new Map<string, string[]>();

    for (const { id, parentTaskId } of children) {
      if (parentTaskId !== undefined)
        byParent.set(parentTaskId, [...(byParent.get(parentTaskId) ?? []), id]);
    }

    const descendants = reached(openIds, (id) => byParent.get(id) ?? []).filter(
      (id) => !openIds.includes(id),
    );

    setBelow((was) => (sameIds(was, descendants) ? was : descendants));

    const heldIds = new Set(held.map(({ id }) => id));
    const parentOf = new Map(ancestors.map(({ id, parentTaskId }) => [id, parentTaskId]));

    const missing = held.flatMap(({ parentTaskId }) =>
      parentTaskId === undefined || heldIds.has(parentTaskId) ? [] : [parentTaskId],
    );

    const settledAbove = reached(missing, (id) => {
      const parent = parentOf.get(id);

      return parent === undefined || heldIds.has(parent) ? [] : [parent];
    });

    setAbove((was) => (sameIds(was, settledAbove) ? was : settledAbove));
  }, [openIds, children, held, ancestors]);

  return useMemo(() => uniqueTasks(held, ancestors), [held, ancestors]);
}

function sameIds(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => id === other[at]);
}

export interface TaskRowWrites {
  readonly markRead: (taskId: string, unread: boolean) => void;
  readonly pin: (taskId: string, pinned: boolean) => void;
}

export function useTaskRowWrites(): TaskRowWrites {
  const acts = useHostActs();
  const write = useWrite();

  return useMemo(() => {
    const markRead = (taskId: string, unread: boolean) => {
      const readMark = unread ? READ_MARK.UNREAD : READ_MARK.READ;

      const sent = () =>
        sentHeld(taskId, { kind: TASK_HELD.READ, mark: readMark, at: Date.now() }, () =>
          acts[ACT_KIND.TASKS_MARK_READ]({ taskId, readMark }),
        );

      write(sent, {
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_READ, id: taskId },
      });
    };

    const pin = (taskId: string, pinned: boolean) => {
      const sent = () =>
        sentHeld(taskId, { kind: TASK_HELD.PIN, pinned, at: Date.now() }, () =>
          acts[ACT_KIND.TASKS_PIN]({ taskId, pinned }),
        );

      write(sent, {
        refused: (landed) =>
          landed ? undefined : MARK_FAILED_NOTES[pinned ? TASK_MARK.PIN : TASK_MARK.UNPIN],
        retry: true,
        subject: { kind: WRITE_SUBJECT.TASK_PIN, id: taskId },
        went: BUZZ.LIGHT,
      });
    };

    return { markRead, pin };
  }, [acts, write]);
}

export interface TasksListingScope {
  readonly drawsTree?: boolean | undefined;
  readonly shown?: readonly TaskSummary[] | undefined;
  readonly ranksFound?: boolean | undefined;
}

export function useTasksListing(
  search: string,
  { drawsTree = true, shown = NO_TASKS, ranksFound = false }: TasksListingScope = {},
): ReadListing {
  const acts = useHostActs();
  const write = useWrite();
  const workspace = useTasksWorkspace();
  const { data: view } = useQuery({ ...appStateQuery, select: selectListingParts });
  const taskSections = useDrawnSections(view?.taskSections ?? NO_TASK_SECTIONS);
  const repositoryPins = useDrawnRepositoryPins(view?.repositoryPins ?? NO_PINS);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const waiting = useWaiting(workspace?.id);
  const reading = useWholeListRead();
  const listed = useTreeRows(reading && drawsTree, workspace?.id);
  const tokens = useMemo(() => searchTokens(search), [search]);

  const searched = useTaskWindow(
    reading && tokens.length > 0
      ? { kind: TASK_WINDOW.WORKSPACE, workspaceId: workspace?.id }
      : undefined,
  );

  const { held, setStatus } = useStatusWrites();
  const { rename, setPriority, setAssignee } = useTaskWrites();
  const follow = useFollowWrite();
  const placing = useTaskPlacing(workspace?.id);
  const relations = useTaskRelationWrites();
  const { markRead, pin } = useTaskRowWrites();
  const pictureOf = useMemberPictures();
  const members = useListedMembers(workspace?.id);

  const menuPhotoOf = useMenuPhotos(
    pictureOf,
    useMemo(() => members.map(({ userId }) => userId), [members]),
  );

  const {
    view: treeView,
    ready: treeViewReady,
    known: treeViewKnown,
    change: changeTreeView,
  } = useTreeView(workspace?.id);

  const listRead = view?.listStatus === TASKS_READ.READY;
  const searching = useServiceTaskSearch(search, listRead);
  const writes = useHeldValue(heldWrites);
  const tasks = useMemo(() => withHeld(listed, held, writes), [listed, held, writes]);

  useSubTaskReads(tasks, treeView.finishedSubTasks && listRead);

  const [keepTree] = useState(answerKeeper<TaskTree>);

  const { found, drawn: foundDrawn } = useMemo((): SearchFoundTasks => {
    const input = {
      tasks: withHeld(searched, held, writes),
      workspaceId: workspace?.id,
      workspaceName: workspace?.name,
    };

    if (ranksFound) return searchFoundTasks({ ...input, query: search });
    const listed = searchedTasks({ ...input, tokens });

    return { found: listed, drawn: listed };
  }, [searched, held, writes, workspace, tokens, search, ranksFound]);

  const shownIds = useIdsOf(
    useMemo(() => uniqueTasks(tasks, foundDrawn, shown), [tasks, foundDrawn, shown]),
  );

  const listedAgents = useAgentsOnTasks(shownIds, false);

  const taskPullRequests = useTaskPullRequestsOf(shownIds);

  const rest = useMemo(() => {
    const shared = (workspace?.memberCount ?? 1) > 1;
    const personName = (userId: string) => nameOf(userId, members, tasks);

    const tree = !drawsTree
      ? NO_TREE
      : keepTree(
          taskTree({
            view: { tasks, taskSections, repositoryPins },
            workspaceId: workspace?.id,
            readerId,
            noRepository: NO_REPOSITORY,
            tasksHead: tasksHeadOf(treeView.assignedTo, shared, readerId, personName),
            treeView,
          }),
        );

    const lookOf = (task: TaskSummary) =>
      taskRowLook(task, waiting.byTask.get(task.id) ?? 0, taskPullRequests);

    const place = (taskId: string, sectionId: string | null) =>
      write(
        () => sendSectionWrites(acts, [{ kind: TASK_SECTION_WRITE.PLACE, taskId, sectionId }]),
        {
          refused: (landed) => (landed ? undefined : SECTION_WRITE_FAILED_NOTE),
          subject: { kind: WRITE_SUBJECT.TASK_SECTION, id: taskId },
          went: BUZZ.SUCCESS,
        },
      );

    const drawn = uniqueTasks(tasks, found, shown);
    const workingAgents = workingAgentsIn(view?.agentsListed ? listedAgents : undefined, drawn);
    const byTask = agentsByTask(listedAgents);

    const counts = childTaskCounts(drawn);
    const memberCount = workspace?.memberCount;

    const glanceOf = (taskId: string): TaskGlance => ({
      waiting: waiting.byTask.get(taskId) ?? 0,
      agents: taskAgentsInOrder(byTask, taskId),
    });

    return {
      tree,
      treeView,
      treeViewReady,
      treeViewKnown,
      changeTreeView,
      shared,
      workspace,
      lookOf,
      subTasksOf: (taskId: string) => counts.get(taskId),
      faceOf: (task: TaskSummary) => taskRowFace(task, readerId, memberCount),
      pictureOf: (userId: string) => pictureOf(userId),
      menuPhotoOf,
      readerId,
      members,
      setPriority,
      setAssignee,
      follow,
      setStatus,
      workingAgents,
      markRead,
      pin,
      place,
      sectionOf: (taskId: string) => sectionOfTask(taskSections, taskId),
      rename,
      glanceOf,
      placing,
      relations,
    };
  }, [
    keepTree,
    drawsTree,
    acts,
    write,
    tasks,
    found,
    shown,
    listedAgents,
    taskPullRequests,
    view,
    taskSections,
    repositoryPins,
    workspace,
    readerId,
    waiting,
    rename,
    placing,
    relations,
    pictureOf,
    menuPhotoOf,
    members,
    setPriority,
    setAssignee,
    follow,
    markRead,
    pin,
    treeView,
    treeViewReady,
    treeViewKnown,
    changeTreeView,
  ]);

  return useMemo(() => ({ ...rest, found, searching }), [rest, found, searching]);
}

export interface TaskAgentLine {
  readonly agent: ListedAgent;
  readonly waiting: number;
  readonly pullRequest: ListedPullRequest["pullRequest"] | undefined;
}

const pullRequestsByAgent = new WeakMap<
  readonly ListedPullRequest[],
  ReadonlyMap<string, ListedPullRequest["pullRequest"]>
>();

function agentPullRequest(
  pullRequests: readonly ListedPullRequest[],
  agentId: string,
): ListedPullRequest["pullRequest"] | undefined {
  const kept = pullRequestsByAgent.get(pullRequests);

  if (kept !== undefined) return kept.get(agentId);
  const byAgent = new Map<string, ListedPullRequest["pullRequest"]>();

  for (const each of pullRequests)
    if (!byAgent.has(each.agentId)) byAgent.set(each.agentId, each.pullRequest);
  pullRequestsByAgent.set(pullRequests, byAgent);

  return byAgent.get(agentId);
}

export function agentLine(
  agent: ListedAgent,
  waitingByAgent: ReadonlyMap<string, number>,
  pullRequests: readonly ListedPullRequest[],
): TaskAgentLine {
  return {
    agent,
    waiting: waitingByAgent.get(agent.id) ?? 0,
    pullRequest: agentPullRequest(pullRequests, agent.id),
  };
}

export interface TaskOverview {
  readonly task: TaskSummary;
  readonly document: Task | undefined;
  readonly documentRetry: (() => void) | undefined;
  readonly workspace: Workspace | undefined;
  readonly agents: readonly TaskAgentLine[];
  readonly archived: readonly TaskAgentLine[];
  readonly pages: readonly PageLine[];
  readonly pagesKept: boolean;
  readonly waitingElsewhere: number;
  readonly tasks: readonly TaskSummary[];
  readonly setStatus: SetStatus;
  readonly workingAgents: (taskId: string) => number;
  readonly rename: TaskWrites["rename"];
  readonly setPriority: TaskWrites["setPriority"];
  readonly setAssignee: TaskWrites["setAssignee"];
  readonly placing: TaskPlacing;
  readonly relations: TaskRelationWrites;
}

function documentRetryLost(cause: unknown): void {
  console.error("Failed to refetch the description.", cause);
}

const listedOnce = new Set<string>();

export function taskListedOnce(taskId: string): boolean {
  return listedOnce.has(taskId);
}

function idNamed(named: string | undefined): string | undefined {
  if (named === undefined) return undefined;

  return taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: named }) === undefined
    ? named
    : undefined;
}

interface PageRows {
  readonly tasks: readonly TaskSummary[];
  readonly agents: readonly ListedAgent[];
}

function usePageRows(
  task: TaskSummary | undefined,
  taskId: string | undefined,
  related: readonly string[],
  reading: boolean,
): PageRows {
  const tasks = useTaskWindow(
    taskId === undefined || !reading ? undefined : { kind: TASK_WINDOW.PAGE, taskId, related },
  );

  const relatedRows = useTaskRowsOf(reading ? NO_TASK_IDS : related);
  const taskIds = useIdsOf(tasks);

  const agents = useAgentsOnTasks(taskIds, true);

  const held = useMemo(
    () =>
      task === undefined
        ? NO_TASKS
        : [task, ...relatedRows.filter(({ parentTaskId }) => parentTaskId !== task.id)],
    [task, relatedRows],
  );

  return { tasks: reading || task === undefined ? tasks : held, agents };
}

export interface WorkspaceTasksRead {
  readonly tasks: readonly TaskSummary[];
  readonly read: boolean;
}

export function useWorkspaceTasksRead(workspaceId: string | undefined): WorkspaceTasksRead {
  const read = useTaskWindowRead(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.WORKSPACE, workspaceId },
  );

  const tasks = windowRows(read);
  const held = useHeldValue(heldStatuses);
  const writes = useHeldValue(heldWrites);

  return useMemo(
    () => ({ tasks: withHeld(tasks, held, writes), read: read.status === WINDOW_READ.ROWS }),
    [tasks, held, writes, read.status],
  );
}

export function useTaskOverview(
  named: string | undefined,
  reading = true,
): TaskOverview | undefined {
  const acts = useHostActs();
  const workspace = useTasksWorkspace();
  const listedId = useHeldTasksNamed(named)[0]?.id;

  const { data: agentsListed = false } = useQuery({
    ...appStateQuery,
    select: selectTaskListListed,
  });

  const waiting = useWaiting(workspace?.id);
  const { rename, setPriority, setAssignee } = useTaskWrites();

  const taskId = listedId ?? idNamed(named);
  const relations = useTaskRelationWrites();
  useLiveFollow(taskId, (id) => acts[ACT_KIND.TASKS_HELD_FOLLOW]({ taskId: id }));
  useLiveFollow(taskId, (id) => acts[ACT_KIND.TASKS_PAGES_FOLLOW]({ taskId: id }));

  const { data: held } = useQuery({
    ...appStateQuery,
    select: (state) =>
      taskId === undefined
        ? undefined
        : {
            document: heldRead(state[LIVE_READ.HELD_TASK][taskId]),
            pages: heldRead(state[LIVE_READ.PAGES][PAGE_OWNER.TASK][taskId]),
          },
  });

  const heldRow = useTaskRow(listedId);
  const read = held === undefined ? undefined : valueHeld(held.document);
  const relatedDocument = read !== undefined && "task" in read ? read.task : undefined;
  const parentId = heldRow?.parentTaskId;
  const blockedBy = heldRow?.blockedBy ?? relatedDocument?.blockedBy;
  const blocks = heldRow?.blocks ?? relatedDocument?.blocks;

  const related = useMemo(
    () => [...(parentId === undefined ? [] : [parentId]), ...(blockedBy ?? []), ...(blocks ?? [])],
    [parentId, blockedBy, blocks],
  );

  const { tasks, agents: listedAgents } = usePageRows(heldRow, taskId, related, reading);

  const pullRequests = useAgentPullRequestsOnTasks(
    taskId === undefined || !reading ? NO_TASK_IDS : [taskId],
  );

  const { held: statuses, setStatus } = useStatusWrites();
  const writes = useHeldValue(heldWrites);
  const listed = useMemo(() => withHeld(tasks, statuses, writes), [tasks, statuses, writes]);
  const listedTask = listedId === undefined ? undefined : listed.find(({ id }) => id === listedId);

  useEffect(() => {
    if (listedTask !== undefined) listedOnce.add(listedTask.id);
  }, [listedTask]);

  const unlistedTask =
    taskId !== undefined && !listedOnce.has(taskId) && read !== undefined && "task" in read
      ? read.task
      : undefined;

  const task = listedTask ?? unlistedTask;
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  const taskWorkspace = workspaces?.find((each) => each.id === task?.workspaceId) ?? workspace;

  const placing = useTaskPlacing(task?.workspaceId);

  return useMemo(() => {
    if (task === undefined) return undefined;

    const agents = taskAgentsInOrder(agentsByTask(listedAgents), task.id).map((agent) =>
      agentLine(agent, waiting.byAgent, pullRequests),
    );

    const archived = listedAgents
      .filter((agent) => agent.taskId === task.id && agent.archivedAt !== undefined)
      .map((agent) => ({ ...agentLine(agent, waiting.byAgent, pullRequests), waiting: 0 }));

    const listedWaiting = agents.reduce((sum, line) => sum + line.waiting, 0);
    const document = held === undefined ? undefined : valueHeld(held.document);

    const documentRetry =
      held?.document.standing === HELD_STANDING.NEVER_FAILED
        ? () => {
            acts[ACT_KIND.TASKS_HELD_RETRY]({ taskId: task.id }).catch(documentRetryLost);
          }
        : undefined;

    return {
      task,
      document: document !== undefined && "task" in document ? document.task : undefined,
      documentRetry,
      workspace: taskWorkspace,
      agents,
      archived,
      pages: (held === undefined ? undefined : valueHeld(held.pages)) ?? NO_PAGE_LINES,
      pagesKept: held?.pages.standing === HELD_STANDING.KEPT,
      waitingElsewhere: Math.max(0, (waiting.byTask.get(task.id) ?? 0) - listedWaiting),
      tasks: listed,
      setStatus,
      workingAgents: workingAgentsIn(agentsListed && reading ? listedAgents : undefined, listed),
      rename,
      setPriority,
      setAssignee,
      placing,
      relations,
    };
  }, [
    task,
    listedAgents,
    pullRequests,
    agentsListed,
    waiting,
    held,
    taskWorkspace,
    listed,
    rename,
    setPriority,
    setAssignee,
    placing,
    relations,
    acts,
    reading,
  ]);
}

export function useTaskReadOnOpen(task: Pick<TaskSummary, "id" | "agents"> | undefined): void {
  const acts = useHostActs();
  const taskId = task?.id;
  const activityAt = task?.agents?.activityAt;

  const looks = useMemo(
    () =>
      readMarkStay((taskId, readMark) => {
        acts[ACT_KIND.TASKS_MARK_READ]({ taskId, readMark }).catch(refused("The look"));
      }),
    [acts],
  );

  const onScreen = useOnScreen();
  const latest = useRef(activityAt);

  useEffect(() => {
    latest.current = activityAt;
  });

  useEffect(() => {
    if (taskId === undefined || !onScreen) return undefined;
    looks.open(taskId);
    looks.moved(taskId, latest.current);

    return () => looks.left();
  }, [looks, taskId, onScreen]);

  useEffect(() => {
    if (taskId !== undefined) looks.moved(taskId, activityAt);
  }, [looks, taskId, activityAt]);
}

interface HeldStatus {
  readonly taskId: string;
  readonly status: TaskStatus;
  readonly words: StopAgentsWords;
  readonly stops: boolean;
  readonly presented: boolean;
  readonly asker: RowAsker | undefined;
}

const NO_WORDS: StopAgentsWords = { title: "", body: "", verb: "" };

export interface StatusQuestion {
  readonly words: StopAgentsWords;
  readonly destructive: boolean;
  readonly presented: boolean;
  readonly taskId: string | undefined;
  readonly asker: RowAsker | undefined;
  readonly confirm: () => void;
  readonly dismiss: () => void;
}

type AskingSetStatus = (taskId: string, status: TaskStatus) => void;

type UseStatusAskResult = {
  readonly setStatus: AskingSetStatus;
  readonly setStatusBy: (asker: RowAsker) => AskingSetStatus;
  readonly question: StatusQuestion;
};

export function useStatusAsk(
  doors: Pick<ReadListing, "setStatus" | "workingAgents">,
): UseStatusAskResult {
  const [held, setHeld] = useState<HeldStatus>();

  const { data: kept = false } = useQuery({
    ...appStateQuery,
    select: (state) => taskListStanding(state.tasks) !== HELD_STANDING.LIVE,
  });

  const setStatusBy =
    (asker: RowAsker | undefined): AskingSetStatus =>
    (taskId, status) => {
      const working = doors.workingAgents(taskId);

      if (isTaskSettled(status) && working > 0) {
        const words = settleStopWords(status, working);
        setHeld({ taskId, status, words, stops: true, presented: true, asker });

        return;
      }

      if (kept) {
        setHeld({
          taskId,
          status,
          words: keptStatusWords(status),
          stops: false,
          presented: true,
          asker,
        });

        return;
      }

      doors.setStatus(taskId, status);
    };

  const letGo = () => setHeld((was) => (was === undefined ? was : { ...was, presented: false }));

  const question: StatusQuestion = {
    words: held?.words ?? NO_WORDS,
    destructive: held?.stops !== false,
    presented: held?.presented === true,
    taskId: held?.taskId,
    asker: held?.asker,
    confirm: () => {
      if (held === undefined || !held.presented) return;
      letGo();

      if (held.stops) doors.setStatus(held.taskId, held.status, true);
      else doors.setStatus(held.taskId, held.status);
    },
    dismiss: letGo,
  };

  return { setStatus: setStatusBy(undefined), setStatusBy, question };
}

interface HeldDelete {
  readonly taskId: string;
  readonly words: StopAgentsWords;
  readonly presented: boolean;
  readonly asker: RowAsker | undefined;
}

type AskDelete = (task: TaskSummary) => void;

type UseDeleteAskResult = {
  readonly askDelete: AskDelete;
  readonly askDeleteBy: (asker: RowAsker) => AskDelete;
  readonly question: StatusQuestion;
};

export function useDeleteAsk(
  remove: TaskWrites["remove"],
  onDeleted?: () => void,
): UseDeleteAskResult {
  const [held, setHeld] = useState<HeldDelete>();
  const letGo = () => setHeld((was) => (was === undefined ? was : { ...was, presented: false }));

  const question: StatusQuestion = {
    words: held?.words ?? NO_WORDS,
    destructive: true,
    presented: held?.presented === true,
    taskId: held?.taskId,
    asker: held?.asker,
    confirm: () => {
      if (held === undefined || !held.presented) return;
      letGo();
      remove(held.taskId);
      onDeleted?.();
    },
    dismiss: letGo,
  };

  const askDeleteBy =
    (asker: RowAsker | undefined): AskDelete =>
    (task) =>
      setHeld({
        taskId: task.id,
        words: deleteTaskWords(task),
        presented: true,
        asker,
      });

  return { askDelete: askDeleteBy(undefined), askDeleteBy, question };
}

export interface RowAsks {
  readonly setStatus: AskingSetStatus;
  readonly askDelete: AskDelete;
  readonly question: (taskId: string) => RowQuestion;
}

function rowQuestion(
  questions: readonly StatusQuestion[],
  taskId: string,
  asker: RowAsker,
): RowQuestion {
  const raised = questions.filter((each) => each.asker === asker && each.taskId === taskId);
  const standing = raised.find((each) => each.presented) ?? raised[0];

  if (standing === undefined) return QUIET_ROW_QUESTION;

  return {
    title: standing.words.title,
    message: standing.words.body,
    act: standing.words.verb,
    destructive: standing.destructive,
    presented: standing.presented,
    onAct: standing.confirm,
    onDismiss: standing.dismiss,
  };
}

type UseListingAsksResult<Read> = {
  readonly listing: Read & Pick<TasksListing, "setStatus" | "askDelete" | "rowAsks" | "doors">;
  readonly status: StatusQuestion;
  readonly deletion: StatusQuestion;
};

export function useListingAsks<Read extends Pick<ReadListing, "setStatus" | "workingAgents">>(
  read: Read,
  doors: TaskRowDoors,
): UseListingAsksResult<Read> {
  const status = useStatusAsk(read);
  const { remove } = useTaskWrites();
  const deletion = useDeleteAsk(remove);
  const questions = [status.question, deletion.question];

  const rowAsks = (asker: RowAsker): RowAsks => ({
    setStatus: status.setStatusBy(asker),
    askDelete: deletion.askDeleteBy(asker),
    question: (taskId) => rowQuestion(questions, taskId, asker),
  });

  return {
    listing: {
      ...read,
      setStatus: status.setStatus,
      askDelete: deletion.askDelete,
      rowAsks,
      doors,
    },
    status: status.question,
    deletion: deletion.question,
  };
}
