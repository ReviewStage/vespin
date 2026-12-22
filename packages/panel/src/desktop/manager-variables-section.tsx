import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  type AgentEnvironmentAnswerView,
  type AgentVariablesSaveAnswerView,
  agentVariablesRefusedWords,
} from "@repo/features/agent-environment-view";
import { CLOUD_ENVIRONMENT_HEAD } from "@repo/features/cloud-environment-words";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SECTION_FRAME, SettingsSection } from "@repo/ui";
import type { ActionResult } from "@repo/wire";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actFailureWords, askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED } from "../confirm-act.js";
import { QUERY_ROOT } from "../query-keys.js";
import {
  useVariablesSection,
  type VariablesSource,
  type VariablesWords,
} from "../settings/environment-variables-section.js";
import { rejectedWith } from "../settings/instant-writes.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

const MANAGER_VARIABLES_WORDS: VariablesWords = {
  saved: "Saved. The Manager picks it up from its next message.",
  secretDetail: "Its value is hidden once it's saved. The Manager still gets it.",
  configDetail: "Its value stays visible to this Manager's members.",
  sealBody:
    "Its value will be hidden from this Manager's members, for good. The Manager still gets it.",
};

const REFUSED_WORDS = {
  SAVE: "The variables weren't saved.",
  DELETE: "The variable wasn't deleted.",
} as const;

function agentEnvironmentQuery(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_ENVIRONMENT, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_ENVIRONMENT, { agentId }),
    refetchOnWindowFocus: true,
  });
}

function useManagerVariables(agentId: string): VariablesSource {
  const client = useQueryClient();
  const query = agentEnvironmentQuery(agentId);
  const { data, error, refetch } = useQuery(query);

  const { mutateAsync: saveVariables } = useMutation(actMutation(ACT_KIND.AGENTS_ENVIRONMENT_SAVE));

  const { mutateAsync: deleteVariable } = useMutation(
    actMutation(ACT_KIND.AGENTS_ENVIRONMENT_DELETE),
  );

  const written = async (
    sent: Promise<AgentEnvironmentAnswerView | AgentVariablesSaveAnswerView>,
    refused: string,
    landed?: () => void,
  ): Promise<ActionResult> => {
    try {
      const answer = await sent;

      if ("failure" in answer) return rejectedWith(agentVariablesRefusedWords(answer, refused));
      await client.invalidateQueries({ queryKey: query.queryKey });
      landed?.();

      return ANSWER_ACCEPTED;
    } catch (cause) {
      return rejectedWith(actFailureWords(cause));
    }
  };

  const read = data !== undefined && !("failure" in data) ? data.variables : undefined;
  const unread = data !== undefined && "failure" in data ? data : (error ?? undefined);

  return {
    variables: read,
    failure:
      read !== undefined || unread === undefined
        ? undefined
        : { error: unread, retry: () => void refetch() },
    manages: true,
    words: MANAGER_VARIABLES_WORDS,
    save: (request, landed) =>
      written(saveVariables({ agentId, ...request }), REFUSED_WORDS.SAVE, landed),
    remove: (name) => written(deleteVariable({ agentId, name }), REFUSED_WORDS.DELETE),
  };
}

export function ManagerVariablesSection({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string | undefined;
}): React.JSX.Element {
  const readerId = signedInAccountId(useAppStateSlice(selectAccount));
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === workspaceId);
  const section = useVariablesSection(useManagerVariables(agentId), workspace, readerId);

  return (
    <>
      <SettingsSection
        title={CLOUD_ENVIRONMENT_HEAD.VARIABLES}
        frame={SETTINGS_SECTION_FRAME.NONE}
        action={section.action}
      >
        {section.list}
      </SettingsSection>
      {section.dialog}
    </>
  );
}
