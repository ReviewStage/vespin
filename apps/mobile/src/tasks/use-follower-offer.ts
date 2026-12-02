import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { FOLLOWING_WORDS, followerRefusedNote } from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { FOLLOWER_CALL_FAILURE, type TasksFollowersAnswer } from "@repo/features/tasks-view";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot, AppWorkspaceMembersRead } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUZZ, type PersonPickOption } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useMemberPictures } from "../member-pictures.js";
import { useWrite } from "../use-write.js";

export interface FollowerOffer {
  readonly people: readonly PersonPickOption[] | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly add: (userId: string) => Promise<boolean>;
}

function refusedNote(answer: TasksFollowersAnswer): string | undefined {
  return "failure" in answer ? followerRefusedNote(answer.failure) : undefined;
}

function mayRetry(answer: TasksFollowersAnswer): boolean {
  return "failure" in answer && answer.failure === FOLLOWER_CALL_FAILURE.UNANSWERED;
}

function selectMembersRead(
  workspaceId: string | undefined,
): (state: AppStateSnapshot) => AppWorkspaceMembersRead | undefined {
  return (state) =>
    workspaceId === undefined ? undefined : state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId];
}

function offeredPerson(
  member: WorkspaceMember,
  following: ReadonlySet<string>,
  picture: string | undefined,
): PersonPickOption {
  const follows = following.has(member.userId);

  return {
    id: member.userId,
    name: member.name,
    picture,
    line: follows ? FOLLOWING_WORDS.FOLLOWER : member.email,
    disabled: follows,
  };
}

export function useFollowerOffer(
  task: Pick<TaskSummary, "id" | "workspaceId" | "followers"> | undefined,
): FollowerOffer {
  const acts = useHostActs();
  const write = useWrite();
  const pictureOf = useMemberPictures();

  const { data: readerId } = useQuery({
    ...appStateQuery,
    select: (state: AppStateSnapshot) => signedInAccountId(selectAccount(state)),
  });

  useLiveFollow(task?.workspaceId, (workspaceId) =>
    acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId }),
  );

  const read = useHeld(useMemo(() => selectMembersRead(task?.workspaceId), [task?.workspaceId]));
  const members = heldValue(read)?.members;
  const following = new Set((task?.followers ?? []).map((each) => each.userId));

  return {
    people: members
      ?.filter((member) => member.userId !== readerId)
      .map((member) =>
        offeredPerson(member, following, member.pictureUrl ?? pictureOf(member.userId)),
      ),
    failed: read.standing === HELD_STANDING.NEVER_FAILED,
    retry: () => {
      if (task === undefined) return;

      void acts[ACT_KIND.WORKSPACE_MEMBERS_RETRY]({ workspaceId: task.workspaceId }).catch(
        (cause: unknown) => console.error("Reading the members again did not go.", cause),
      );
    },
    add: (userId) =>
      task === undefined
        ? Promise.resolve(false)
        : write(() => acts[ACT_KIND.TASKS_ADD_FOLLOWER]({ taskId: task.id, userId }), {
            refused: refusedNote,
            retry: mayRetry,
            went: BUZZ.SUCCESS,
          }),
  };
}
