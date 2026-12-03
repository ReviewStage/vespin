import { startRefusalNote } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type ReplyButtonPressParams } from "@repo/features/agent-view";
import {
  MESSAGE_SUGGESTION_REFUSAL,
  type SuggestionRefusal,
  type SuggestionSendResult,
  suggestionSendResult,
} from "@repo/features/suggestion-model";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { askAct, unreachedAs } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

function refusalOf(starts: boolean, taskId: string | null): SuggestionRefusal {
  return starts ? (refused) => startRefusalNote(refused, taskId) : MESSAGE_SUGGESTION_REFUSAL;
}

export const replyButtonQuery = (agentId: string, buttonId: string) =>
  queryOptions({
    queryKey: [QUERY_ROOT.REPLY_BUTTON, agentId, buttonId],
    queryFn: () => askAct(ACT_KIND.AGENTS_REPLY_BUTTON, { agentId, buttonId }),
    retry: false,
  });

const unanswered = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export function useSuggestionSender(): (
  params: ReplyButtonPressParams,
  starts: boolean,
  taskId: string | null,
) => Promise<SuggestionSendResult> {
  const queries = useQueryClient();

  return async (params, starts, taskId) => {
    const answer = await askAct(ACT_KIND.AGENTS_REPLY_BUTTON_PRESS, params).catch(unanswered);

    if (!("failure" in answer)) {
      queries.setQueryData(replyButtonQuery(params.agentId, params.buttonId).queryKey, answer);
    }

    return suggestionSendResult(answer, refusalOf(starts, taskId));
  };
}
