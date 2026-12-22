import {
  type AgentEnvironmentAnswerView,
  agentVariablesRefusedWords,
  MANAGER_VARIABLES_WORDS,
} from "@repo/features/agent-environment-view";
import type { WorkspaceEnvironmentAnswer } from "@repo/features/workspace-environment-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { BUZZ } from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";
import type { SectionRead } from "../variables-section.js";

const MANAGER_ENVIRONMENT_QUERY = "manager-environment";

class EnvironmentUnread extends Error {}

function refusedAs(otherwise: string): (answer: AgentEnvironmentAnswerView) => string | undefined {
  return (answer) =>
    "failure" in answer ? agentVariablesRefusedWords(answer, otherwise) : undefined;
}

export interface ManagerVariableWrites {
  readonly add: (name: string, value: string) => void;
  readonly remove: (name: string) => void;
}

export function useManagerVariableWrites(agentId: string): ManagerVariableWrites {
  const acts = useHostActs();
  const write = useWrite();
  const client = useQueryClient();

  const send = (act: () => PromiseLike<AgentEnvironmentAnswerView>, unsent: string) =>
    void write(act, {
      refused: refusedAs(unsent),
      unanswered: unsent,
      went: BUZZ.SUCCESS,
      done: () => void client.invalidateQueries({ queryKey: [MANAGER_ENVIRONMENT_QUERY, agentId] }),
    });

  return {
    add: (name, value) =>
      send(
        () =>
          acts[ACT_KIND.AGENTS_ENVIRONMENT_SAVE]({
            agentId,
            secret: true,
            variables: [{ name, value }],
          }),
        MANAGER_VARIABLES_WORDS.UNSAVED,
      ),
    remove: (name) =>
      send(
        () => acts[ACT_KIND.AGENTS_ENVIRONMENT_DELETE]({ agentId, name }),
        MANAGER_VARIABLES_WORDS.UNDELETED,
      ),
  };
}

export function useManagerEnvironment(agentId: string): SectionRead<WorkspaceEnvironmentAnswer> {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const read = useQuery({
    queryKey: [MANAGER_ENVIRONMENT_QUERY, agentId, accountId ?? ""],
    queryFn: async () => {
      const answer = await acts[ACT_KIND.AGENTS_ENVIRONMENT]({ agentId });

      if ("failure" in answer) throw new EnvironmentUnread(answer.failure);

      return answer;
    },
    enabled: agentId !== "" && accountId !== undefined,
    retry: false,
  });

  return {
    data: read.data,
    failed: read.data === undefined && read.isError,
    retry: () => void read.refetch(),
  };
}
