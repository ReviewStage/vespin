/**
 * use-tasks.ts -- the Tasks tab as the app's screens read and act on it: the tree of the chosen workspace's tasks and what a search finds, each row's look, a task by its id or number with its agents, pages, description, and what waits on the reader, its status set, asking first where that stops agents, its pin and read mark, and the look opening it takes.
 *
 * What the tree holds, in what order, and what each row says are the
 * panel's own models (`@repo/features/task-tree-model`,
 * `task-agents-model`, `inbox-list-model`) read over the host's document;
 * this only reads them into the app's Query client, holds the live reads a
 * task's page shows followed while it shows them, and sends the panel's acts
 * on the host's port.
 */

import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxWaiting } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PageLine } from "@repo/features/page-wire";
import { PERSON_PAGE_WORDS } from "@repo/features/person-page-words";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { searchTokens } from "@repo/features/search-tokens";
import {
  agentStillWriting,
  agentsOfTask,
  inAgentListOrder,
} from "@repo/features/task-agents-model";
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
  SECTION_DELETED,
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
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  BUZZ,
  type Buzz,
  heldValue,
  type MenuPhotoFile,
  NOTICE_KIND,
  QUIET_ROW_QUESTION,
  type RowAsker,
  type RowQuestion,
  useFailureNotices,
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
  useAgentWindow,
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

/** No task named, the same array every render. */
const NO_TASK_IDS: readonly string[] = [];

/** Says on the console an act the host refused, which the next delivery of the document corrects. */
function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not go.`, error);
}

/** The workspace the phone works in, among the account's, as Settings chose it. */
export function useTasksWorkspace(): Workspace | undefined {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return useChosenWorkspace(workspaces).chosen;
}

/** How many of the reader's threads wait on them, by the task holding them and by the agent that posted them, in the workspace `workspaceId` names, read from the app's one read of the Inbox (`useInboxWaiting`). */
export function useWaiting(workspaceId: string | undefined): InboxWaiting {
  return useInboxWaiting(workspaceId);
}

/** Sets a task's status, stopping its working agents with it where the reader confirmed that. */
type SetStatus = (taskId: string, status: TaskStatus, stopAgents?: true) => void;

/** How many of a task's agents are starting or running, read off the agents the list follows, else its row's count of them, as the panel reads it. */
function workingAgentsIn(
  listed: readonly ListedAgent[] | undefined,
  tasks: readonly TaskSummary[],
): (taskId: string) => number {
  return (taskId) => {
    if (listed !== undefined) {
      return agentsOfTask(listed, taskId).filter((agent) => agentStillWriting(agent.status)).length;
    }

    return tasks.find((task) => task.id === taskId)?.agents?.working ?? 0;
  };
}

/** A status a press set and the service has not yet drawn, by the task, as the panel draws a row's write before its answer. */
type HeldStatuses = ReadonlyMap<string, TaskStatus>;

/** The statuses pressed and not yet drawn, which every screen reads, each told as one is pressed or let go. */
const heldStatuses = heldValue<HeldStatuses>(new Map());

/**
 * The priorities, assignees, pins, and read marks pressed and not yet
 * answered, which every screen reads, each told as one is pressed or let go.
 * Note that each is drawn from here rather than from the list, because the
 * host's draw of it reaches a screen only on the host's next delivery, which
 * waits behind whatever else the host draws on the one JavaScript thread.
 */
const heldWrites = heldValue<HeldTaskWrites>(NO_HELD_TASK_WRITES);

/** The tasks as the screens draw them: each with the status a press set over the one the document holds, and the other writes still out laid over it. */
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

/**
 * Sends `act`, the write `write` sets on `taskId`, drawn on every screen at
 * once and let go once the service answers it, kept or refused, unless a
 * newer write of its kind was sent since; each attempt, Try again's among
 * them, draws it anew.
 */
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

/**
 * The statuses a press set, drawn at once on every screen as the panel draws
 * its row write (`ROW_WRITE.TASK_STANDING`), each sent as the panel sends it
 * (`TASKS_SET_STANDING`), and let go where the host refuses it, so the row
 * stands as it did; one the list has since drawn is dropped too, each read
 * by its key, so a status that moves its task out of the window a screen
 * shows, as Done moves it off the Tasks tab, is dropped all the same.
 */
function useStatusWrites(): UseStatusWritesResult {
  const acts = useHostActs();
  const write = useWrite();
  const held = useHeldValue(heldStatuses);
  const heldIds = useMemo(() => [...held.keys()], [held]);
  const drawnRows = useTaskRowsOf(heldIds);
  // A status the list now holds is its own, and stands without the press's.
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
    // Note that each attempt, Try again's among them, draws the status before it sends it and lets it go once it is not kept.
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

/** A member a task is assigned to: their account id, and the name the host draws them by until the list carries them. */
interface Assignee {
  readonly userId: string;
  readonly name: string;
}

/** A task's rename, its delete, and its priority and assignee, as the panel's menus and chips send them. */
export interface TaskWrites {
  /** Renames a task, as the panel's Rename does (`TASKS_RENAME`): the host draws the name at once and puts it back where the service refused it. */
  readonly rename: (taskId: string, name: string) => void;
  /** Deletes a task for good, as the panel's Permanently delete does once asked (`TASKS_DELETE`), the host taking its row at once. */
  readonly remove: (taskId: string) => void;
  /** Sets how much a task matters, as the panel's priority chip does (`TASKS_SET_STANDING`): the host draws it at once and puts it back where the service refused it. */
  readonly setPriority: (taskId: string, priority: TaskPriority) => void;
  /** Assigns a task to a member, or to no one at null, as the panel's assignee chip does, drawn at once by their name. */
  readonly setAssignee: (taskId: string, assignee: Assignee | null) => void;
}

/** A task's rename, delete, priority, and assignee, sent on the host's port. */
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
          went: BUZZ.SUCCESS,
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

/** Where a task stands in the member's sections and which repository it works in, with the writes that move either, as a task's menus offer them. */
export interface TaskPlacing {
  /** The member's sections of the workspace, in the order the list draws them. */
  readonly sections: readonly TaskSection[];
  /** The section the member keeps a task in, a pinned task's stored entry among them; none where it is in none. */
  readonly sectionOf: (taskId: string) => string | undefined;
  /** Puts a task on top of a section, or takes it out of every section under null, as the panel's Move to section does. */
  readonly moveToSection: (taskId: string, sectionId: string | null) => void;
  /** Puts a task just started on top of a section, as Move to section does but with no buzz of its own, since the start's buzz says both went; a refusal is still said. */
  readonly placeStarted: (taskId: string, sectionId: string) => void;
  /** The repositories the workspace's GitHub reaches, which a task's repository is picked among. */
  readonly repositories: readonly string[];
  /** A repository's owner's picture as a file on this device, which its choice in a menu leads with; none where it isn't read yet. */
  readonly repositoryPictureOf: (repository: string) => MenuPhotoFile | undefined;
  /** Gives a task its repository, or takes it away under null, as the panel's Change repository does. */
  readonly setRepository: (taskId: string, repository: string | null) => void;
  /** Names one of the member's sections anew, keeping its icon, as the panel's Rename on a section's header does. */
  readonly renameSection: (section: TaskSection, title: string) => void;
  /** Deletes one of the member's sections, its tasks left where they stand, and offers Undo, as the panel's Delete section does. */
  readonly deleteSection: (section: TaskSection) => void;
  /** Gives one of the member's sections another icon, keeping its name, or none under null, as the panel's Change icon does. */
  readonly setSectionIcon: (section: TaskSection, icon: TaskSectionIcon | null) => void;
  /** Makes a section named `title`, and puts `task` on top of it where one is given, as the panel's New section does from the Tasks head and from Move to section: in the task's own workspace, else the listed one; none before the workspace is read. */
  readonly newSection:
    | ((title: string, task?: { readonly id: string; readonly workspaceId: string }) => void)
    | undefined;
  /** The repositories the account keeps at the top of its list, the first kept first. */
  readonly pinnedRepositories: readonly string[];
  /** Keeps a repository's group at the top of the list, or stops, as the panel's Keep at top does. */
  readonly pinRepository: (repository: string, pinned: boolean) => void;
}

/**
 * A workspace's sections and repositories, the repositories followed while
 * the screen stands, and the writes that move a task among them: a section
 * move as the panel's Move to section sends it, on top of the section
 * (`placeWrites`) or out of every one (`unplaceAllWrites`), which the host
 * draws at once and puts back where the service refused it; and a
 * repository set as the panel's Change repository sends it
 * (`TASKS_SET_REPOSITORY`), drawn as the service answers it, a refusal
 * said in the panel's words for it.
 */
export function useTaskPlacing(workspaceId: string | undefined): TaskPlacing {
  const acts = useHostActs();
  const write = useWrite();
  const notices = useFailureNotices();

  const { data: readSections = NO_TASK_SECTIONS } = useQuery({
    ...appStateQuery,
    select: (snapshot) => snapshot.tasks.taskSections ?? NO_TASK_SECTIONS,
  });

  const { data: readPins = NO_PINS } = useQuery({ ...appStateQuery, select: selectRepositoryPins });
  // Note that the sections and the pins are drawn with the writes pressed here laid over them, so each stands in the press's own frame (`sidebar-drawn.ts`).
  const state = useDrawnSections(readSections);
  const drawnPins = useDrawnRepositoryPins(readPins);

  const pinnedRepositories = useMemo(() => drawnPins.map((pin) => pin.repository), [drawnPins]);

  const { listed } = useWorkspaceRepositories(workspaceId);
  const repositoryPictureOf = useMenuRepositoryPictures(listed);

  // Note that an Undo reads the sections as they stand when it is pressed, which a delete's own answer may have moved on since.
  const current = useRef(state);
  useEffect(() => {
    current.current = state;
  }, [state]);

  return useMemo(() => {
    const sendSections = (writes: readonly TaskSectionWrite[], id: string) => {
      const [first, ...rest] = writes;

      if (first === undefined) return Promise.resolve(false);

      return write(() => sendSectionWrites(acts, [first, ...rest]), {
        refused: (landed) => (landed ? undefined : SECTION_WRITE_FAILED_NOTE),
        subject: { kind: WRITE_SUBJECT.TASK_SECTION, id },
        went: BUZZ.SUCCESS,
      });
    };

    // Note that an edit reads the section as it stands when the write goes, not as the menu or alert that asked found it, because an edit writes its name and its icon together, and a change landing meanwhile from another device would be written back over.
    const standing = (section: TaskSection) =>
      current.current.sections.find((each) => each.id === section.id) ?? section;

    const renameSection = (section: TaskSection, title: string) => {
      const now = standing(section);
      // Note that a name left blank keeps the one it had, as the panel's rename never leaves a section nameless.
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
        went: BUZZ.SUCCESS,
      });
    };

    const deleteSection = (section: TaskSection) => {
      const before = current.current;

      // Note that the delete says so with its Undo as it is pressed, since the host draws the section gone at once, and the notice is withdrawn where the delete did not go.
      const withdraw = notices.say({
        kind: NOTICE_KIND.DONE,
        words: SECTION_DELETED,
        undo: () => {
          void sendSections(
            undeleteWrites(before, current.current, section, Date.now()),
            section.id,
          );
        },
      });

      void sendSections([{ kind: TASK_SECTION_WRITE.DELETE, id: section.id }], section.id).then(
        (landed) => {
          if (!landed) withdraw();
        },
      );
    };

    const move = (taskId: string, sectionId: string | null, went: Buzz | undefined) => {
      const [first, ...rest] =
        sectionId === null
          ? unplaceAllWrites([taskId])
          : placeWrites(sectionOrder(state, sectionId), taskId, sectionId, 0, Date.now());

      if (first === undefined) return;
      // Note that Try again is offered only where the move writes this task alone, because a batch that also places its neighbors would put back one the member has since moved.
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
  }, [acts, write, notices, state, workspaceId, listed, repositoryPictureOf, pinnedRepositories]);
}

/** What the Tasks tab draws: the tree, what a search finds, each row's look, and the acts on a row. */
export interface TasksListing {
  readonly tree: TaskTree;
  /** How the tree stands the reader's tasks: the sidebar's view of the workspace, as the account keeps it. */
  readonly treeView: TaskListView;
  /** Whether the account's choices are read, before which the View options stand dimmed. */
  readonly treeViewReady: boolean;
  /** Keeps the fields named over the workspace's view, which every screen and device reading it draws at once. */
  readonly changeTreeView: (part: Partial<TaskListView>) => void;
  /** Whether the workspace is shared, which alone offers whose tasks the list holds. */
  readonly shared: boolean;
  /** The workspace's tasks the search finds, whatever their status; none while nothing is typed. */
  readonly found: readonly TaskSummary[];
  /** Whether the service is still being asked for the tasks the search finds past the list held, which may add to what it found. */
  readonly searching: boolean;
  readonly workspace: Workspace | undefined;
  readonly lookOf: (task: TaskSummary) => TaskRowLook;
  /** How many of a task's sub-tasks are finished, of all of them, as its row says it; none where it has none. */
  readonly subTasksOf: (taskId: string) => ChildTaskCount | undefined;
  /** The face a task's row wears, as the panel's sidebar row wears it (`taskRowFace`); none for the reader's own. */
  readonly faceOf: (task: TaskSummary) => TaskRowFace | undefined;
  /** A member's sign-in picture by their id, which a row's face draws; none where they have none. */
  readonly pictureOf: (userId: string) => string | undefined;
  /** A member's picture as a file on this device by their id, which a row's Assignee menu draws; none where they have none, or it isn't read yet. */
  readonly menuPhotoOf: (userId: string) => MenuPhotoFile | undefined;
  /** The signed-in reader's account id, which a row's Follow reads its followers against; none before it is read. */
  readonly readerId: string | undefined;
  /** The workspace's members, the reader first, as a row's Assignee lists them. */
  readonly members: readonly ListedMember[];
  readonly setPriority: TaskWrites["setPriority"];
  readonly setAssignee: TaskWrites["setAssignee"];
  /** Follows a task, or stops, as the panel's Follow and Unfollow do. */
  readonly follow: (taskId: string, on: boolean) => void;
  readonly setStatus: SetStatus;
  readonly workingAgents: (taskId: string) => number;
  /** Marks a task unread by hand, or read, as the panel's Mark as unread and Mark as read do. */
  readonly markRead: (taskId: string, unread: boolean) => void;
  /** Pins a task to the list's Pinned group, or unpins it. */
  readonly pin: (taskId: string, pinned: boolean) => void;
  /** The section the member keeps a task in, as the stored entries hold it, a pinned task's among them; none where it is in none. */
  readonly sectionOf: (taskId: string) => string | undefined;
  /** Puts a task in one of the member's sections, or under null in none, as the panel's Move to section does, answering whether the service took it. */
  readonly place: (taskId: string, sectionId: string | null) => Promise<boolean>;
  readonly rename: TaskWrites["rename"];
  /** Asks first whether to delete a task for good, as the panel's Permanently delete does. */
  readonly askDelete: (task: TaskSummary) => void;
  /** The asking acts of the drawn row `asker` names, whose questions stand by that row. */
  readonly rowAsks: (asker: RowAsker) => RowAsks;
  /** A task at a glance, as its row's preview draws it: how many of its threads wait on the reader, and its agents not archived, as its Overview lists them. */
  readonly glanceOf: (taskId: string) => TaskGlance;
  /** The workspace's sections and repositories, and the writes that move a task among them. */
  readonly placing: TaskPlacing;
  /** The writes that relate a task to another, change how it stands, or take it out from under its parent. */
  readonly relations: TaskRelationWrites;
  /** The doors a row's long press opens past the list, which the screen holding the list opens once for every row. */
  readonly doors: TaskRowDoors;
}

/**
 * The doors a task row's long press opens past the list, as the panel's row
 * menu offers them: Version history, and Move to workspace where the reader
 * may move the task.
 */
export interface TaskRowDoors {
  readonly history: (task: TaskSummary) => void;
  readonly moveDoor: (task: TaskSummary) => (() => void) | undefined;
}

/** A task at a glance: how many of its threads wait on the reader, and its agents not archived, in its Overview's order. */
interface TaskGlance {
  readonly waiting: number;
  readonly agents: readonly ListedAgent[];
}

/** The agents not archived, by the task they work on, read once for every row. */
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

/** A task's agents not archived, in the order its Overview lists them: the oldest started first. */
function taskAgentsInOrder(
  byTask: ReadonlyMap<string, readonly ListedAgent[]>,
  taskId: string,
): readonly ListedAgent[] {
  return inAgentListOrder(byTask.get(taskId) ?? [], (agent) => agent);
}

/**
 * Asks the host for the tasks `search` finds past the list it holds once
 * typing pauses, while the list is read (`TASKS_SEARCH`), as ⌘K asks it.
 * The host keeps only some of the account's tasks live, and draws each task
 * the service finds that the list holds not into it as a cold task, where
 * the listing's own search then finds it beside the rest, one row each.
 * Nothing is read back here: the answer arrives as the list's. Answers
 * whether the search of what is typed now is still out, from the key that
 * typed it through the pause and its answer or refusal, so a screen never
 * says it found nothing before the service has looked.
 */
function useServiceTaskSearch(search: string, listRead: boolean): boolean {
  const acts = useHostActs();
  const words = serviceTaskSearchQuery(search);
  // Note that the words a search last came back for are kept, so the search of other words stands out until its own comes back.
  const [answered, setAnswered] = useState<string | undefined>(undefined);

  useEffect(() => {
    // Note that each search starts by forgetting the last answer, so words typed again, or a search tried again after one failed, wait on their own search rather than an earlier one's answer.
    setAnswered(undefined);

    if (!listRead || words === undefined) return;
    // Note that only the search of the words standing now records its answer, so an older one that answers late never marks newer words answered.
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

/** A person's name as the list heads their group: the workspace's member's, else the one a listed task assigned to them carries, else a former member's. */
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

/** The listing as it is read, before the screen that draws it holds the questions its acts ask first. */
export type ReadListing = Omit<TasksListing, "askDelete" | "rowAsks" | "doors">;

/** The task list's parts the listing reads off the document rather than its collections: how its read stands, its sections, its pinned repositories, and whether it carries its agents, which an empty collection cannot tell from none read. */
function selectListingParts(state: AppStateSnapshot) {
  return {
    listStatus: state.tasks.listStatus,
    taskSections: state.tasks.taskSections,
    repositoryPins: state.tasks.repositoryPins,
    agentsListed: selectTaskListListed(state),
  };
}

/** No repository kept at top, the same array every render. */
const NO_PINS: readonly RepositoryPin[] = [];

/** No task shown beyond the tree and the search, the same array every render. */
const NO_TASKS: readonly TaskSummary[] = [];

/** No pages held yet. */
const NO_PAGE_LINES: readonly PageLine[] = [];

/** No tree: what a listing that draws none holds in its place, as Search's, which draws the rows it finds and those last opened alone. */
const NO_TREE: TaskTree = {
  pinned: undefined,
  following: undefined,
  sections: [],
  tasksHead: "",
  tasks: [],
};

/** The repositories the account keeps at the top of its list, as the document holds them. */
function selectRepositoryPins(state: AppStateSnapshot): readonly RepositoryPin[] {
  return state.tasks.repositoryPins ?? NO_PINS;
}

/** The ids of `tasks`, the same array while they name the same tasks in the same order, so a window over them is not read again. */
function useIdsOf(tasks: readonly { readonly id: string }[]): readonly string[] {
  return useSameIds(tasks.map(({ id }) => id));
}

/** Each row of `lists` once, by its id, the first list's first. */
function uniqueTasks(...lists: readonly (readonly TaskSummary[])[]): readonly TaskSummary[] {
  const seen = new Set<string>();

  return lists.flat().filter((task) => {
    if (seen.has(task.id)) return false;
    seen.add(task.id);

    return true;
  });
}

/** Every id reached from `from` through `next`, `from` among them, sorted, each once. */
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

/** `ids` held as the same array while they name the same ids, in state set while rendering, so a window over them is asked again only where they moved. */
function useSameIds(ids: readonly string[]): readonly string[] {
  const [held, hold] = useState<readonly string[]>(NO_TASK_IDS);
  const same = ids.length === held.length && ids.every((id, at) => id === held[at]);

  if (!same) hold(ids);

  return same ? held : ids;
}

/**
 * The tasks the Tasks tab's tree is built over, in `workspaceId`, each a
 * window of the list (`@repo/host/task-list-windows`) rather than the whole
 * of it, so a delivery moving a task the tree does not show draws it nothing
 * again, and the tree is built over the work it shows rather than every task
 * the list holds: the open work and the pinned (`TASK_WINDOW.OPEN`), which
 * the tree stands; every task below those, whatever its status, which a
 * parent's finished sub-tasks and its count read (`TASK_WINDOW.CHILDREN`);
 * and every settled task above either, which an open child is walked through
 * to the ancestor the tree stands it under. Note that the tasks below and
 * above are each read a level a pass, the ids each pass found asked of the
 * next, until a pass finds none new, so a settled chain stands to any depth
 * as it did over the whole list. None while `reading` is false
 * (`useWholeListRead`).
 */
function useTreeRows(reading: boolean, workspaceId: string | undefined): readonly TaskSummary[] {
  const open = useTaskWindow(reading ? { kind: TASK_WINDOW.OPEN, workspaceId } : undefined);
  const openIds = useIdsOf(open);
  // Note that the parents asked for are the open work and every task found below it so far, which the next render asks the children of in turn.
  const [below, setBelow] = useState<readonly string[]>(NO_TASK_IDS);
  const parentIds = useSameIds([...new Set([...openIds, ...below])].toSorted());

  const children = useTaskWindow(
    parentIds.length === 0 ? undefined : { kind: TASK_WINDOW.CHILDREN, parentIds },
  );

  const held = useMemo(() => uniqueTasks(open, children), [open, children]);
  const [above, setAbove] = useState<readonly string[]>(NO_TASK_IDS);
  const askedAbove = useSameIds(above);

  const ancestors = useTaskWindow(
    askedAbove.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: askedAbove },
  );

  // Note that each pass keeps only what it reaches from the open work, so a task that left the tree, or a parent closed, stops being asked of.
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

/** Whether `one` and `other` name the same ids in the same order. */
function sameIds(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => id === other[at]);
}

/** A task row's mark and pin, as every list of tasks and a task page's related rows write them. */
export interface TaskRowWrites {
  readonly markRead: (taskId: string, unread: boolean) => void;
  readonly pin: (taskId: string, pinned: boolean) => void;
}

/** The writes a task's row offers that no list's shape bears on, its mark and its pin, each through `useWrite`. */
export function useTaskRowWrites(): TaskRowWrites {
  const acts = useHostActs();
  const write = useWrite();

  return useMemo(() => {
    // Note that a mark and a pin are drawn on the row as they are pressed (`sentHeld`), and the host puts either back where the service refused it.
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

    // Note that a pin taps as a toggle does, lighter than a status's buzz.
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
        went: BUZZ.SELECTION,
      });
    };

    return { markRead, pin };
  }, [acts, write]);
}

/** What a caller of the task listing draws of it: whether it draws the tree, and the tasks it draws beside what its search finds. */
export interface TasksListingScope {
  readonly drawsTree?: boolean | undefined;
  readonly shown?: readonly TaskSummary[] | undefined;
}

/**
 * The chosen workspace's tasks as the panel's phone Tasks lists them, under
 * `search` where one is typed, with each status a press set drawn at once;
 * every workspace's before the account's workspaces are read. It reads the
 * windows its tree is built over (`useTreeRows`), every task of the
 * workspace only while a search is typed, which a search finds among
 * whatever their status, and the agents not archived and the pull requests
 * of the tasks either holds, so a delivery moving none of those draws it
 * nothing again, and the tree is built over the work it shows. A caller
 * that draws no tree, as Search, says so (`drawsTree` false), so the tree's
 * windows are never read nor the tree built, and names the rows it draws
 * beside what the search finds (`shown`), whose agents and pull requests
 * are read for them as the tree's are.
 */
export function useTasksListing(
  search: string,
  { drawsTree = true, shown = NO_TASKS }: TasksListingScope = {},
): ReadListing {
  const acts = useHostActs();
  const write = useWrite();
  const workspace = useTasksWorkspace();
  const { data: view } = useQuery({ ...appStateQuery, select: selectListingParts });
  // Note that the tree is built over the sections and pins with the writes pressed here laid over them, so a move or a pin stands in the press's own frame (`sidebar-drawn.ts`).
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
    change: changeTreeView,
  } = useTreeView(workspace?.id);

  const listRead = view?.listStatus === TASKS_READ.READY;
  const searching = useServiceTaskSearch(search, listRead);
  const writes = useHeldValue(heldWrites);
  const tasks = useMemo(() => withHeld(listed, held, writes), [listed, held, writes]);

  // Note that a parent's completed sub-tasks the list does not hold are asked for while the view shows them, as the sidebar asks.
  useSubTaskReads(tasks, treeView.finishedSubTasks && listRead);

  // Note that the last tree is kept where the new one draws the same rows, because a group's new array resets every row it holds (`RowForEach`), and every delivery to the task list built the tree anew.
  const [keepTree] = useState(answerKeeper<TaskTree>);

  // Note that what a search finds is worked out apart from the tree, because a key typed would otherwise build the tree for nothing; only the agents and pull requests its rows read join the tree's, and the tree kept stands as the same object (`keepTree`).
  const found = useMemo(
    () =>
      searchedTasks({
        tasks: withHeld(searched, held, writes),
        workspaceId: workspace?.id,
        workspaceName: workspace?.name,
        tokens,
      }),
    [searched, held, writes, workspace, tokens],
  );

  // Note that the agents and pull requests are read for the rows the tree and the search draw alone.
  const shownIds = useIdsOf(useMemo(() => uniqueTasks(tasks, found, shown), [tasks, found, shown]));

  const listedAgents = useAgentWindow(
    shownIds.length === 0
      ? undefined
      : { kind: AGENT_WINDOW.ON_TASKS, taskIds: shownIds, archived: false },
  );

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

    // Note that the host draws the move on the list the moment it is asked, and puts it back where the service refused it, which the failure notice says.
    const place = (taskId: string, sectionId: string | null) =>
      write(
        () => sendSectionWrites(acts, [{ kind: TASK_SECTION_WRITE.PLACE, taskId, sectionId }]),
        {
          refused: (landed) => (landed ? undefined : SECTION_WRITE_FAILED_NOTE),
          // Note that the move offers no Try again, but voids an older menu move's, which would put the task back.
          subject: { kind: WRITE_SUBJECT.TASK_SECTION, id: taskId },
          went: BUZZ.SUCCESS,
        },
      );

    // Note that until the agents are listed, a row's working agents come from its own summary, the found and shown rows' among them, since a listing that draws no tree holds no tree's tasks.
    const drawn = uniqueTasks(tasks, found, shown);
    const workingAgents = workingAgentsIn(view?.agentsListed ? listedAgents : undefined, drawn);
    // Note that the agents are grouped by task once, since every row's preview reads its own.
    const byTask = agentsByTask(listedAgents);

    // Note that each parent's count is read once for the list, from every task it holds and the service's count on the parent, as the sidebar's is, a task the search found outside the tree among them.
    const counts = childTaskCounts(drawn);
    const soleMember = workspace?.memberCount === 1;

    const glanceOf = (taskId: string): TaskGlance => ({
      waiting: waiting.byTask.get(taskId) ?? 0,
      agents: taskAgentsInOrder(byTask, taskId),
    });

    return {
      tree,
      treeView,
      treeViewReady,
      changeTreeView,
      shared,
      workspace,
      lookOf,
      subTasksOf: (taskId: string) => counts.get(taskId),
      faceOf: (task: TaskSummary) => taskRowFace(task, readerId, soleMember),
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
    changeTreeView,
  ]);

  return useMemo(() => ({ ...rest, found, searching }), [rest, found, searching]);
}

/** One agent on a task as its row draws it: the agent, how many of its threads wait on the reader, and the pull request it opened. */
export interface TaskAgentLine {
  readonly agent: ListedAgent;
  readonly waiting: number;
  readonly pullRequest: ListedPullRequest["pullRequest"] | undefined;
}

/** An agent's line: how many of its threads wait on the reader, and the pull request the task list holds for it among `pullRequests`. */
export function agentLine(
  agent: ListedAgent,
  waitingByAgent: ReadonlyMap<string, number>,
  pullRequests: readonly ListedPullRequest[],
): TaskAgentLine {
  return {
    agent,
    waiting: waitingByAgent.get(agent.id) ?? 0,
    pullRequest: pullRequests.find((each) => each.agentId === agent.id)?.pullRequest,
  };
}

/** A task's page as the screen draws it: the task, its description where it is read, its agents, its pages, and what waits on the reader. */
export interface TaskOverview {
  readonly task: TaskSummary;
  /** Its whole document, where the host has read it: its description and the tasks it waits on and holds up. */
  readonly document: Task | undefined;
  /** Reads its document again, as the panel's Try again does (`TASKS_HELD_RETRY`), where its read failed and none is held; none otherwise. */
  readonly documentRetry: (() => void) | undefined;
  readonly workspace: Workspace | undefined;
  readonly agents: readonly TaskAgentLine[];
  /** Its archived agents, oldest started first, which its Agents folds under Archived; each marks no thread waiting, since its Inbox line counts those. */
  readonly archived: readonly TaskAgentLine[];
  readonly pages: readonly PageLine[];
  /** Whether `pages` are as the phone kept them from an earlier launch, before the service answered them, so a page opens at its newest rather than at a version they name. */
  readonly pagesKept: boolean;
  /** How many of its threads wait on the reader whose agent no row lists, which its Inbox line counts. */
  readonly waitingElsewhere: number;
  /** The tasks its page draws: itself, its parent, its sub-tasks, and the tasks it waits on and holds up, which its relations name. */
  readonly tasks: readonly TaskSummary[];
  readonly setStatus: SetStatus;
  readonly workingAgents: (taskId: string) => number;
  readonly rename: TaskWrites["rename"];
  readonly setPriority: TaskWrites["setPriority"];
  readonly setAssignee: TaskWrites["setAssignee"];
  /** Its workspace's sections and repositories, and the writes that move it among them. */
  readonly placing: TaskPlacing;
  /** The writes that relate it to another task, change how one stands to it, or take it out from under its parent. */
  readonly relations: TaskRelationWrites;
}

/** Says on the console a description read asked again that did not go; the page still says the read failed. */
function documentRetryLost(cause: unknown): void {
  console.error("Reading the description again did not go.", cause);
}

/**
 * The tasks the list has held this session, by their ids. Note that one that
 * leaves the list was deleted or moved out of the member's reach, so its
 * description, which the host keeps after a delete, is never drawn in its
 * place; only a task the list never held stands on its own read.
 */
const listedOnce = new Set<string>();

/** The id a link's word names a task by, or none where it names one by its number. */
function idNamed(named: string | undefined): string | undefined {
  if (named === undefined) return undefined;

  return taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: named }) === undefined
    ? named
    : undefined;
}

/** The rows a task's page draws (`usePageRows`). */
interface PageRows {
  readonly tasks: readonly TaskSummary[];
  readonly agents: readonly ListedAgent[];
}

/**
 * The tasks a task's page draws, the one `taskId` names, its sub-tasks, and
 * those `related` names, newest first (`TASK_WINDOW.PAGE`), and every agent
 * on any of them, the archived among them, first started first. While
 * `reading` is false, `task` alone, as the list holds it, with the tasks
 * `related` names read by their keys, which builds no query over the
 * account's rows, so the push waits on none, and no agent.
 */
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

  const agents = useAgentWindow(
    taskIds.length === 0 ? undefined : { kind: AGENT_WINDOW.ON_TASKS, taskIds, archived: true },
  );

  // Note that until its rows are read, the page stands on the task and the tasks it names as the list holds them, but for a sub-task among them, which would stand its Sub-tasks with that child alone until they are read.
  const held = useMemo(
    () =>
      task === undefined
        ? NO_TASKS
        : [task, ...relatedRows.filter(({ parentTaskId }) => parentTaskId !== task.id)],
    [task, relatedRows],
  );

  return { tasks: reading || task === undefined ? tasks : held, agents };
}

/** A workspace's tasks as a sheet that picks among them draws them, and whether the phone's kept rows have answered them. */
export interface WorkspaceTasksRead {
  readonly tasks: readonly TaskSummary[];
  /** Whether the tasks were read, so none listed means the workspace holds none rather than that they are on their way. */
  readonly read: boolean;
}

/**
 * Every task of `workspaceId`, whatever its status, each with the status a
 * press set over the one the list holds, as a sheet that picks among them
 * draws them (`TASK_WINDOW.WORKSPACE`), and whether they were read; none
 * before a workspace is named.
 */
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

/**
 * One task by its id or its number, as a link names it, with all its page
 * shows, its description and pages followed while the page stands, as the
 * panel's Overview follows them (`TASKS_HELD_FOLLOW`, `TASKS_PAGES_FOLLOW`).
 * A task the list doesn't hold, named by its id, stands on its own
 * description read, as the panel's page stands on it (`use-found-task.ts`
 * finds one a link names by number); none until that read answers with it.
 * While `reading` is false, as a page waits for its push to start, the task
 * stands as the list holds it, read by its key, and the tasks and agents its
 * page draws beside it are not yet read, so the push waits on no query over
 * the account's rows; they fill in once it is true.
 */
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

  // Note that an id the list doesn't hold is followed by its own read, while a number it doesn't hold names nothing to follow.
  const taskId = listedId ?? idNamed(named);
  const relations = useTaskRelationWrites();
  useLiveFollow(taskId, (id) => acts[ACT_KIND.TASKS_HELD_FOLLOW]({ taskId: id }));
  useLiveFollow(taskId, (id) => acts[ACT_KIND.TASKS_PAGES_FOLLOW]({ taskId: id }));

  // Note that the description and the pages draw from what the phone kept of them at once, and the service's answer replaces it in place (`heldRead`).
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

  // Note that the page reads only the tasks it draws, the task, its parent, its sub-tasks, and those it waits on and holds up, and only their agents and its own agents' pull requests, so a change to any other of the account's tasks or agents, as a working agent's turn makes, draws the page nothing again.
  const heldRow = useTaskRow(listedId);
  const read = held === undefined ? undefined : valueHeld(held.document);
  const relatedDocument = read !== undefined && "task" in read ? read.task : undefined;
  const parentId = heldRow?.parentTaskId;
  // Note that the tasks it waits on and holds up are the row's, as the list keeps them, and the description's only from a service before rows carried them.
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

  // Note that a task stands under its own workspace, its path and its link named by that workspace's key, since a link may open one outside the workspace the phone works in.
  const taskWorkspace = workspaces?.find((each) => each.id === task?.workspaceId) ?? workspace;

  // Note that a task opened by a link may stand in another workspace than the one the phone works in, so its own workspace's sections and repositories are read.
  const placing = useTaskPlacing(task?.workspaceId);

  return useMemo(() => {
    if (task === undefined) return undefined;

    const agents = taskAgentsInOrder(agentsByTask(listedAgents), task.id).map((agent) =>
      agentLine(agent, waiting.byAgent, pullRequests),
    );

    // Note that the list holds the archived agents too, oldest started first, as the panel's phone Overview folds them.
    const archived = listedAgents
      .filter((agent) => agent.taskId === task.id && agent.archivedAt !== undefined)
      .map((agent) => ({ ...agentLine(agent, waiting.byAgent, pullRequests), waiting: 0 }));

    const listedWaiting = agents.reduce((sum, line) => sum + line.waiting, 0);
    const document = held === undefined ? undefined : valueHeld(held.document);

    // Note that a read that failed with a document still held, kept or read, keeps drawing it, as the panel does, so Try again stands only where nothing ever was.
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
      // Note that the agents read as not yet listed until the page's rows are, so a status set before then asks as it would with none read.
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

/** Where the host's read of the task list stands: not yet asked, reading, read, or failed. */
export function useTasksReadStatus() {
  const { data: status = TASKS_READ.IDLE } = useQuery({
    ...appStateQuery,
    select: (state) => state.tasks.listStatus,
  });

  return status;
}

/**
 * Marks the task read as it opens and seen as it is left, as the panel's
 * window does (`useTaskLooks`), so a dot the phone draws is one the phone
 * clears. Note that each look goes quietly, whatever comes back, since no
 * person pressed for it.
 */
export function useTaskReadOnOpen(taskId: string | undefined): void {
  const acts = useHostActs();
  useEffect(() => {
    if (taskId === undefined) return;

    const look = (readMark: ReadMark) => {
      acts[ACT_KIND.TASKS_MARK_READ]({ taskId, readMark }).catch(refused("The look"));
    };

    look(READ_MARK.READ);

    return () => look(READ_MARK.SEEN);
  }, [acts, taskId]);
}

/** A status held for its question, while the task's agents work or the list is the one the device kept, kept past its answer so the alert keeps its words as it goes. */
interface HeldStatus {
  readonly taskId: string;
  readonly status: TaskStatus;
  readonly words: StopAgentsWords;
  /** Whether its answer stops the task's agents, which the question draws red; not where it asks only because the list is kept. */
  readonly stops: boolean;
  readonly presented: boolean;
  /** The drawn row that raised it, by which it stands; none where a page raised it. */
  readonly asker: RowAsker | undefined;
}

/** What a question asks before it is asked, which no reader sees. */
const NO_WORDS: StopAgentsWords = { title: "", body: "", verb: "" };

/** The question a status asks first, whether it stands, and its two answers. */
export interface StatusQuestion {
  readonly words: StopAgentsWords;
  /** Whether its act ends or takes away something, which the system draws red. */
  readonly destructive: boolean;
  readonly presented: boolean;
  /** The task it asks about; none before anything was asked. */
  readonly taskId: string | undefined;
  /** The drawn row that raised it, which stands it (`rowQuestion`); none where a page raised it, which stands it as the screen's own (`StatusQuestionAsk`). */
  readonly asker: RowAsker | undefined;
  /** Sets the status and stops the task's agents with it. */
  readonly confirm: () => void;
  readonly dismiss: () => void;
}

/** A status set that asks first where it stops agents. */
type AskingSetStatus = (taskId: string, status: TaskStatus) => void;

type UseStatusAskResult = {
  /** Sets a status from a page, its question the screen's own. */
  readonly setStatus: AskingSetStatus;
  /** Sets a status from the drawn row `asker` names, its question standing by that row. */
  readonly setStatusBy: (asker: RowAsker) => AskingSetStatus;
  readonly question: StatusQuestion;
};

/**
 * Sets a task's status as the panel does (`useStandingWrites`): Done or
 * Canceled on a task whose agents are working asks first, since it stops
 * them and the work they are in the middle of, and goes out confirmed as a
 * settle that stops them. While the task list is the one the device kept
 * (`taskListStanding`), before the service answered it this session, any
 * status asks first too, since the task may have moved since and a status
 * means what it does over the one shown; once the list is live it goes out
 * at once. Answers the asking `setStatus` and its question, which the
 * screen draws, and `setStatusBy`, whose question stands by the row that
 * raised it.
 */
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

/** A delete held for its question, kept past its answer so the alert keeps its words as it goes. */
interface HeldDelete {
  readonly taskId: string;
  readonly words: StopAgentsWords;
  readonly presented: boolean;
  /** The drawn row that raised it, by which it stands; none where a page raised it. */
  readonly asker: RowAsker | undefined;
}

/** A delete that asks first. */
type AskDelete = (task: TaskSummary) => void;

type UseDeleteAskResult = {
  /** Asks from a page, its question the screen's own. */
  readonly askDelete: AskDelete;
  /** Asks from the drawn row `asker` names, its question standing by that row. */
  readonly askDeleteBy: (asker: RowAsker) => AskDelete;
  readonly question: StatusQuestion;
};

/**
 * Deletes a task for good as the panel does, asking first in the panel's
 * words (`deleteTaskWords`), since nothing brings it back. Answers the
 * asking `askDelete` and its question, which the screen draws, and
 * `askDeleteBy`, whose question stands by the row that raised it;
 * `onDeleted` runs as the delete goes, such as the task's own page giving
 * way.
 */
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

/** A drawn row's asking acts, and the question standing by it. */
export interface RowAsks {
  readonly setStatus: AskingSetStatus;
  readonly askDelete: AskDelete;
  /** The question standing by the row for the task `taskId` names, `QUIET_ROW_QUESTION` where the row raised none about it. */
  readonly question: (taskId: string) => RowQuestion;
}

/**
 * The question standing by the drawn row `asker` names for a task: one it
 * raised about that task, the one shown first, else the one it raised
 * last, which keeps its words as it goes; none where it raised none, or
 * where the row now draws another task.
 */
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

/**
 * A list's acts that ask first, as every list of tasks offers them: its
 * status set, asking where it stops agents, and its delete, asking always,
 * with the doors its rows open. Answers the listing its rows act through
 * and the two questions, which the screen draws where a page raised them;
 * one a row raised stands by that row (`rowAsks`).
 */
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
