import type { ListedAgent } from "@repo/features/agent-wire";
import {
  MANAGER_MEMBER_FAILURE,
  type ManagerMemberFailure,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  managerMemberRefusedNote,
  managerNotHandedOverNote,
  managerNotMadePrivateNote,
  managerNotMadePublicNote,
} from "@repo/features/manager-members-view";
import { SHOWN_AGENT } from "@repo/features/shown-agent-read";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useHeldMembers } from "../member-pictures.js";
import { useWrite } from "../use-write.js";
import { useShownAgentRead } from "./use-agent.js";

const MANAGER_MEMBERS_QUERY = "manager-members";

class MembersUnread extends Error {}

export interface ManagerMembers {
  readonly agent: ListedAgent | undefined;
  readonly members: readonly ManagerMemberWire[] | undefined;
  readonly people: readonly WorkspaceMember[] | undefined;
  readonly former: readonly FormerMember[] | undefined;
  readonly readerId: string | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly add: (userId: string) => void;
  readonly remove: (userId: string) => void;
  readonly leave: (onLeft: () => void) => void;
  readonly makePublic: () => void;
  readonly makePrivate: () => void;
  readonly handOver: (userId: string) => void;
}

export function useManagerMembers(agentId: string): ManagerMembers {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const shown = useShownAgentRead(agentId);
  const workspaceId = shown.agent?.workspaceId;
  const directory = useHeldMembers(workspaceId);

  const queryKey = [MANAGER_MEMBERS_QUERY, readerId ?? "", agentId];

  const read = useQuery({
    queryKey,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.AGENTS_MEMBERS]({ agentId });

      if ("failure" in answer) throw new MembersUnread(answer.failure);

      return answer.members;
    },
    enabled: agentId !== "" && readerId !== undefined,
    retry: false,
  });

  const send = (
    act: () => PromiseLike<ManagerMembersAnswerView>,
    note: (failure: ManagerMemberFailure) => string,
    done?: () => void,
  ) =>
    write(act, {
      refused: (answer) => ("failure" in answer ? note(answer.failure) : undefined),
      unanswered: note(MANAGER_MEMBER_FAILURE.UNANSWERED),
      retry: (answer) =>
        "failure" in answer && answer.failure === MANAGER_MEMBER_FAILURE.UNANSWERED,
      went: BUZZ.SUCCESS,
      done,
    });

  const reread = () => {
    void client.invalidateQueries({ queryKey });
    shown.retry();
  };

  const change = (
    act: () => PromiseLike<ManagerMembersAnswerView>,
    note: (failure: ManagerMemberFailure) => string = managerMemberRefusedNote,
  ) => void send(act, note, reread);

  return {
    agent: shown.agent,
    members: read.data,
    people: directory.members,
    former: directory.former,
    readerId,
    failed:
      shown.standing === SHOWN_AGENT.UNREAD ||
      read.isError ||
      (directory.members === undefined && directory.failed),
    retry: () => {
      if (shown.standing === SHOWN_AGENT.UNREAD) shown.retry();

      if (read.isError) void read.refetch();

      if (directory.failed) directory.retry();
    },
    add: (userId) => change(() => acts[ACT_KIND.AGENTS_ADD_MEMBER]({ agentId, userId })),
    remove: (userId) => change(() => acts[ACT_KIND.AGENTS_REMOVE_MEMBER]({ agentId, userId })),
    leave: (onLeft) => {
      if (readerId === undefined) return;
      void send(
        () => acts[ACT_KIND.AGENTS_REMOVE_MEMBER]({ agentId, userId: readerId }),
        managerMemberRefusedNote,
        onLeft,
      );
    },
    makePublic: () =>
      change(() => acts[ACT_KIND.AGENTS_MAKE_PUBLIC]({ agentId }), managerNotMadePublicNote),
    makePrivate: () =>
      change(() => acts[ACT_KIND.AGENTS_MAKE_PRIVATE]({ agentId }), managerNotMadePrivateNote),
    handOver: (userId) =>
      change(() => acts[ACT_KIND.AGENTS_HAND_OVER]({ agentId, userId }), managerNotHandedOverNote),
  };
}
