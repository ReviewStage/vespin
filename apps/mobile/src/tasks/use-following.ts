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
import { useTaskLive } from "./task-live.js";
import { useTaskRow } from "./task-windows.js";

export interface FollowerFace extends TaskFollowerWire {
  readonly name: string;
  readonly picture: string | undefined;
  readonly you: boolean;
}

export interface TaskFollowing {
  readonly task: TaskSummary;
  readonly settled: boolean;
  readonly followers: readonly FollowerFace[];
  readonly reader: FollowersView["reader"];
  readonly chipWords: string;
  readonly follow: () => void;
  readonly unfollow: () => void;
  readonly setMachines: (on: boolean) => void;
}

const UNNAMED = "Someone";

function refusedNote(answer: TasksFollowersAnswer): string | undefined {
  return "failure" in answer ? followerRefusedNote(answer.failure) : undefined;
}

function mayRetry(answer: TasksFollowersAnswer): boolean {
  return "failure" in answer && answer.failure === FOLLOWER_CALL_FAILURE.UNANSWERED;
}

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

export function useTaskFollowing(
  taskId: string,
  handed?: TaskSummary | undefined,
): TaskFollowing | undefined {
  const acts = useHostActs();
  const write = useWrite();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const row = useTaskRow(taskId);
  const task = row ?? handed;
  const live = useTaskLive(taskId);
  const settled = row !== undefined && live;
  const listed = task?.followers;
  const assignee = task?.assignee;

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
