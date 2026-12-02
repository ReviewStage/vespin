/**
 * use-following.ts -- who follows a task as the app's screens read and change it: its followers, the reader first, each by their face and name, and the reader's Follow, Unfollow, and machines switch.
 *
 * The followers are the task's own on the listed task (`TaskSummary`'s
 * `followers`), so none means no Following to draw; their order and the
 * chip's words are the panel's own model (`@repo/features/task-followers-model`).
 * Each write is the panel's act on the host's port, which draws it on the
 * listed task at once and puts it back where the service refused it.
 */

import {
  type FollowersView,
  followerRefusedNote,
  followersView,
} from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { FOLLOWER_CALL_FAILURE, type TasksFollowersAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { BUZZ } from "@repo/ui-native";
import type { TaskFollowerWire } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useMemberFaces } from "../member-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import { useTaskRow } from "./task-windows.js";

/** One person following a task, as its sheet and chip draw them. */
export interface FollowerFace extends TaskFollowerWire {
  readonly name: string;
  readonly picture: string | undefined;
  /** Whether they are the reader. */
  readonly you: boolean;
}

/** Who follows a task, and the reader's own acts on it. */
export interface TaskFollowing {
  /** The task as the list holds it, or as the page that opened the sheet handed it while the list's read is on its way. */
  readonly task: TaskSummary;
  /** Whether the list's own read holds the task, so Follow, Unfollow, and the machines switch act; they stand dimmed while only the handed row does. */
  readonly settled: boolean;
  /** The followers, the reader first, then the earliest to follow first. */
  readonly followers: readonly FollowerFace[];
  /** The reader's own follow; none where they don't follow it. */
  readonly reader: FollowersView["reader"];
  /** What the chip says: Following, or Follow. */
  readonly chipWords: string;
  readonly follow: () => void;
  readonly unfollow: () => void;
  readonly setMachines: (on: boolean) => void;
}

/** What names a follower the members read does not, while it is unread or failed, as the panel's chip names one. */
const UNNAMED = "Someone";

/** What a follower write's refusal says; nothing where the service took it. */
function refusedNote(answer: TasksFollowersAnswer): string | undefined {
  return "failure" in answer ? followerRefusedNote(answer.failure) : undefined;
}

/** Whether another attempt of a refused follower write could go: only one that got no answer. */
function mayRetry(answer: TasksFollowersAnswer): boolean {
  return "failure" in answer && answer.failure === FOLLOWER_CALL_FAILURE.UNANSWERED;
}

/**
 * The reader's Follow or Unfollow of any listed task, as a list's long press
 * sends it (`TASKS_FOLLOW`, `TASKS_UNFOLLOW`): the host draws it on the task
 * at once and puts it back where the service refused it.
 */
export function useFollowWrite(): (taskId: string, on: boolean) => void {
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (taskId: string, on: boolean) => {
      const saying = {
        refused: refusedNote,
        retry: mayRetry,
        subject: { kind: WRITE_SUBJECT.TASK_FOLLOWING, id: taskId },
        went: BUZZ.SELECTION,
      } as const;

      void write(
        () => acts[on ? ACT_KIND.TASKS_FOLLOW : ACT_KIND.TASKS_UNFOLLOW]({ taskId }),
        saying,
      );
    },
    [acts, write],
  );
}

/**
 * Who follows the listed task `taskId`, and the reader's Follow, Unfollow,
 * and machines switch on it; none where the list holds no followers for it.
 * Note that `handed`, the row the page that opened a sheet handed it
 * (`useHandTask`), stands until the list's own read holds the task, which
 * always wins once it does.
 */
export function useTaskFollowing(
  taskId: string,
  handed?: TaskSummary | undefined,
): TaskFollowing | undefined {
  const acts = useHostActs();
  const write = useWrite();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const row = useTaskRow(taskId);
  const task = row ?? handed;
  // Note that a follow, an unfollow, and the switch each turn on who follows as drawn, so they wait while only the handed row stands, until the list's own read holds the task.
  const settled = row !== undefined;
  const listed = task?.followers;
  const assignee = task?.assignee;

  // Note that the followers are named from the task's own workspace's members, since a link may open a task outside the workspace the phone works in.
  useLiveFollow(task?.workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }),
  );

  const facesOf = useMemberFaces(task?.workspaceId);

  return useMemo(() => {
    if (task === undefined || listed === undefined) return undefined;
    const drawn = followersView(listed, readerId);

    const followers = drawn.followers.map((follower): FollowerFace => {
      const face = facesOf(follower.userId);

      return {
        ...follower,
        name: face?.name ?? (assignee?.userId === follower.userId ? assignee.name : UNNAMED),
        picture: face?.picture,
        you: follower.userId === readerId,
      };
    });

    // Note that a follow and its switch tap as a toggle does, lighter than a status's buzz, and all three share the task's one subject, so a newer one makes an older one's Try again do nothing.
    const saying = {
      refused: refusedNote,
      retry: mayRetry,
      subject: { kind: WRITE_SUBJECT.TASK_FOLLOWING, id: taskId },
      went: BUZZ.SELECTION,
    } as const;

    return {
      task,
      settled,
      followers,
      reader: drawn.reader,
      chipWords: drawn.chipWords,
      follow: () => {
        if (settled) void write(() => acts[ACT_KIND.TASKS_FOLLOW]({ taskId }), saying);
      },
      unfollow: () => {
        if (settled) void write(() => acts[ACT_KIND.TASKS_UNFOLLOW]({ taskId }), saying);
      },
      setMachines: (machines) => {
        if (settled) {
          void write(
            () => acts[ACT_KIND.TASKS_SET_FOLLOWER_MACHINES]({ taskId, machines }),
            saying,
          );
        }
      },
    };
  }, [task, settled, listed, assignee, readerId, facesOf, acts, write, taskId]);
}
