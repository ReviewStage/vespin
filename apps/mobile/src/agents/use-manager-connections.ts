import { signedInAccountId } from "@repo/credentials/snapshot";
import { namedServers, serverStandings } from "@repo/features/agent-servers-model";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import {
  allowedManagerServer,
  type ManagerServer,
  type ManagerServerChange,
  managerServersChanged,
  ownerManagerServers,
} from "@repo/features/manager-connections-model";
import {
  MANAGER_CONNECTIONS_WORDS,
  type ManagerServersAnswerView,
} from "@repo/features/manager-members-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectIntegrations } from "@repo/host/app-state-reads";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useWrite } from "../use-write.js";
import { useManagerMembers } from "./use-manager-members.js";

const MANAGER_CONNECTIONS_QUERY = "manager-connections";

class ConnectionsUnread extends Error {}

export interface ManagerConnections {
  readonly servers: readonly ManagerServer[] | undefined;
  readonly allowed: readonly string[];
  readonly owner: { readonly name: string | undefined; readonly you: boolean } | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly saving: boolean;
  readonly change: (change: ManagerServerChange) => void;
}

export function useManagerConnections(agentId: string): ManagerConnections {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();
  const [saving, setSaving] = useState<ManagerServerChange | undefined>(undefined);
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  useLiveFollow(accountId, () => acts[ACT_KIND.INTEGRATIONS_FOLLOW]());
  const { data: integrations } = useQuery({ ...appStateQuery, select: selectIntegrations });
  const read = useManagerMembers(agentId);

  const queryKey = [MANAGER_CONNECTIONS_QUERY, accountId ?? "", agentId];

  const connections = useQuery({
    queryKey,
    queryFn: async () => {
      const answer = await acts[ACT_KIND.AGENTS_ALLOWED_SERVERS]({ agentId });

      if ("failure" in answer) throw new ConnectionsUnread(answer.failure);

      return answer.allowedServers;
    },
    enabled: agentId !== "" && accountId !== undefined,
    retry: false,
  });

  const ownerId = read.members?.find((member) => member.owner)?.userId;
  const you = ownerId !== undefined && ownerId === read.readerId;
  const standing = connections.data;
  const statuses = integrations?.rows;

  const allowed =
    standing === undefined || saving === undefined
      ? (standing ?? [])
      : managerServersChanged(standing, saving);

  const ownServers = (saved: readonly string[]): readonly ManagerServer[] | undefined => {
    if (statuses === undefined) return undefined;
    const standings = serverStandings(statuses);

    const usable = namedServers({
      statusOf: (server) => standings.get(server),
      accountsOf: (provider) =>
        (statuses.accounts ?? []).filter((each) => each.provider === provider),
      standing: (status) =>
        status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED,
    });

    return ownerManagerServers(usable, saved);
  };

  const save = async (change: ManagerServerChange): Promise<ManagerServersAnswerView> => {
    const latest = await acts[ACT_KIND.AGENTS_ALLOWED_SERVERS]({ agentId });

    if ("failure" in latest) return latest;

    const answer = await acts[ACT_KIND.AGENTS_ALLOW_SERVERS]({
      agentId,
      allowedServers: managerServersChanged(latest.allowedServers, change),
    });

    await client.invalidateQueries({ queryKey });

    return answer;
  };

  return {
    servers:
      standing === undefined || read.members === undefined || read.people === undefined
        ? undefined
        : you
          ? ownServers(standing)
          : standing.map(allowedManagerServer),
    allowed,
    owner:
      ownerId === undefined
        ? undefined
        : { name: read.people?.find((person) => person.userId === ownerId)?.name, you },
    failed:
      connections.isError ||
      read.failed ||
      (you && statuses === undefined && integrations?.failed === true),
    retry: () => {
      if (connections.isError) void connections.refetch();

      if (read.failed) read.retry();

      if (integrations?.failed === true) {
        acts[ACT_KIND.INTEGRATIONS_RETRY]().catch((cause: unknown) =>
          console.error("Failed to refetch the integrations.", cause),
        );
      }
    },
    saving: saving !== undefined,
    change: (change) => {
      if (!you || saving !== undefined) return;
      setSaving(change);
      void write(() => save(change), {
        refused: (answer) => ("failure" in answer ? MANAGER_CONNECTIONS_WORDS.UNSAVED : undefined),
        unanswered: MANAGER_CONNECTIONS_WORDS.UNSAVED,
        went: BUZZ.SELECTION,
      }).then(() => setSaving(undefined));
    },
  };
}
