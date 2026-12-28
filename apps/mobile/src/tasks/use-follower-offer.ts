import { FOLLOWING_WORDS, followerRefusedNote } from "@repo/features/task-followers-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { FOLLOWER_CALL_FAILURE, type TasksFollowersAnswer } from "@repo/features/tasks-view";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { BUZZ, type PersonPickOption } from "@repo/ui-native";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeldMembers, useMemberPictures } from "../member-pictures.js";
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

  const readerId = useAppState(selectAccountId);

  const held = useHeldMembers(task?.workspaceId);
  const following = new Set((task?.followers ?? []).map((each) => each.userId));

  return {
    people: held.members
      ?.filter((member) => member.userId !== readerId)
      .map((member) =>
        offeredPerson(member, following, member.pictureUrl ?? pictureOf(member.userId)),
      ),
    failed: held.members === undefined && held.failed,
    retry: held.retry,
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
