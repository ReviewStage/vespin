import {
  MANAGER_MEMBER_FAILURE,
  type ManagerMemberFailure,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  managerMemberRefusedNote,
  managerNotMadePrivateNote,
  managerNotMadePublicNote,
} from "@repo/features/manager-members-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { askAct, toastFailure, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { QUERY_ROOT } from "../query-keys.js";

export const memberUnreached = unreachedAs(MANAGER_MEMBER_FAILURE.UNANSWERED);

export function managerMembersQuery(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_MEMBERS, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_MEMBERS, { agentId }),
    refetchOnWindowFocus: true,
  });
}

export function membersOf(
  answer: ManagerMembersAnswerView | undefined,
): readonly ManagerMemberWire[] | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.members;
}

export function useMemberWrites(agentId: string) {
  const client = useQueryClient();
  const { mutateAsync: sendAdd } = useMutation(actMutation(ACT_KIND.AGENTS_ADD_MEMBER));
  const { mutateAsync: sendRemove } = useMutation(actMutation(ACT_KIND.AGENTS_REMOVE_MEMBER));
  const { mutateAsync: sendPublic } = useMutation(actMutation(ACT_KIND.AGENTS_MAKE_PUBLIC));
  const { mutateAsync: sendPrivate } = useMutation(actMutation(ACT_KIND.AGENTS_MAKE_PRIVATE));

  const reread = () => client.invalidateQueries({ queryKey: [QUERY_ROOT.AGENT_MEMBERS, agentId] });

  const changed = async (
    sent: Promise<ManagerMembersAnswerView>,
    refused: (failure: ManagerMemberFailure) => string = managerMemberRefusedNote,
  ): Promise<void> => {
    const answer = await sent.catch(memberUnreached);

    if ("failure" in answer) {
      toastFailure({
        words: refused(answer.failure),
        surface: FAILURE_SURFACE.MANAGER_SETTINGS,
        cause: answer,
        about: { agentId },
      });
    }

    await reread();
  };

  return {
    reread,
    add: (userId: string) => void changed(sendAdd({ agentId, userId })),
    remove: (userId: string) => void changed(sendRemove({ agentId, userId })),
    makePublic: () => changed(sendPublic({ agentId }), managerNotMadePublicNote),
    makePrivate: () => changed(sendPrivate({ agentId }), managerNotMadePrivateNote),
  };
}
