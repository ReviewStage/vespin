import type { ListedAgent } from "@repo/features/agent-wire";
import {
  MANAGER_MEMBER_FAILURE,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  managerMemberRefusedNote,
} from "@repo/features/manager-members-view";
import { SHOWN_AGENT } from "@repo/features/shown-agent-read";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeldMembers } from "../member-pictures.js";
import { useWrite } from "../use-write.js";
import { useShownAgentRead } from "./use-agent.js";

const MANAGER_MEMBERS_QUERY = "manager-members";

class MembersUnread extends Error {}

export interface ManagerMembers {
  readonly agent: ListedAgent | undefined;
  readonly members: readonly ManagerMemberWire[] | undefined;
  readonly people: readonly WorkspaceMember[] | undefined;
  readonly readerId: string | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly add: (userId: string) => void;
  readonly remove: (userId: string) => void;
  readonly leave: (onLeft: () => void) => void;
}

export function useManagerMembers(agentId: string): ManagerMembers {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const shown = useShownAgentRead(agentId);
  const workspaceId = shown.agent?.workspaceId;
  const directory = useHeldMembers(workspaceId);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }));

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

  const send = (act: () => PromiseLike<ManagerMembersAnswerView>, done?: () => void) =>
    void write(act, {
      refused: (answer) =>
        "failure" in answer ? managerMemberRefusedNote(answer.failure) : undefined,
      unanswered: managerMemberRefusedNote(MANAGER_MEMBER_FAILURE.UNANSWERED),
      retry: (answer) =>
        "failure" in answer && answer.failure === MANAGER_MEMBER_FAILURE.UNANSWERED,
      went: BUZZ.SUCCESS,
      done,
    });

  const change = (act: () => PromiseLike<ManagerMembersAnswerView>) =>
    send(act, () => void client.invalidateQueries({ queryKey }));

  return {
    agent: shown.agent,
    members: read.data,
    people: directory.members,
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
      send(() => acts[ACT_KIND.AGENTS_REMOVE_MEMBER]({ agentId, userId: readerId }), onLeft);
    },
  };
}
