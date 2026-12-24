import { AGENT_SUGGESTION_READ, type AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { refusedFacts } from "@repo/features/failure-facts";
import type { LiveReadAnswer } from "@repo/features/live-read";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppAgentSuggestions, NO_AGENT_SUGGESTIONS } from "./app-state.js";
import { NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";

const readSuggestions = Schema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows.fields.suggestion);

interface SuggestionUnanswered {
  readonly failure: string;
}

export interface SuggestionFollowDependencies {
  readonly seal: (
    agentId: string,
    poll: boolean,
    userId: string,
    after?: string,
  ) => Effect.Effect<LiveReadAnswer<typeof AGENT_SUGGESTION_READ> | SuggestionUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppAgentSuggestions) => void;
}

function followSuggestion(
  dependencies: SuggestionFollowDependencies,
  agentId: string,
  answers: HeldAnswers<readonly AgentSuggestion[]>,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  let denied = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? Effect.map(dependencies.seal(agentId, poll, userId, after), (sealed) => {
            denied = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return "failure" in sealed ? pushedFailure(sealed, stands()) : sealed;
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: AGENT_SUGGESTION_READ.rows,
    decode: (parts, delta) =>
      Option.map(readSuggestions(parts.suggestion), (suggestions) => ({ suggestions, delta })),
    publish: (read, cause) =>
      Effect.sync(() => {
        if (read === undefined) {
          return denied
            ? answers.refused(refusedFacts(AGENT_CALL_FAILURE.NOT_FOUND, cause))
            : answers.unanswered();
        }

        if (read.delta) return;
        answers.answered(read.suggestions);
      }),
  });
}

export function heldAgentSuggestions(
  dependencies: SuggestionFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.AGENT_SUGGESTION, string>({
    kept: NOT_STORED,
    empty: NO_AGENT_SUGGESTIONS,
    path: (agentId) => [agentId],
    gate: dependencies.gate,
    follow: (agentId, answers) => followSuggestion(dependencies, agentId, answers),
    tell: dependencies.tell,
  });
}
