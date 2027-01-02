import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";

export function refusedWords(failure: AgentCallFailure): string {
  if (failure === AGENT_CALL_FAILURE.NOT_FOUND) return "This agent no longer exists.";

  if (failure === AGENT_CALL_FAILURE.UNANSWERED) return ACT_UNREACHED_WORDS;

  return "The message could not be sent. Try again.";
}
