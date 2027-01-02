import { AGENT_SUGGESTION_READ, type AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { refusedFacts } from "@repo/features/failure-facts";
import type { LiveReadAnswer } from "@repo/features/live-read";
import { LIVE_READ } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppAgentSuggestions, NO_AGENT_SUGGESTIONS } from "./app-state.js";
import { NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { accountSeal, pushLive } from "./live-push.js";

const readSuggestions = Schema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows.fields.suggestion);

interface SuggestionUnanswered {
  readonly failure: string;
}

export interface SuggestionFollowDependencies {
  readonly seal: (
    agentId: string,
    poll: boolean,
    userId: string,
    after: string | undefined,
    sync: string,
  ) => Effect.Effect<LiveReadAnswer<typeof AGENT_SUGGESTION_READ> | SuggestionUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppAgentSuggestions) => void;
}

function suggestionsAfter(
  held: readonly AgentSuggestion[],
  moved: readonly AgentSuggestion[],
  gone: readonly string[],
): readonly AgentSuggestion[] {
  const replaced = new Set([...gone, ...moved.map((row) => row.threadRoot)]);

  return [...held.filter((row) => !replaced.has(row.threadRoot)), ...moved];
}

function followSuggestion(
  dependencies: SuggestionFollowDependencies,
  agentId: string,
  answers: HeldAnswers<readonly AgentSuggestion[]>,
): Effect.Effect<void> {
  let denied = false;
  let held: readonly AgentSuggestion[] = [];

  return pushLive({
    seal: accountSeal(dependencies, (userId, poll, after, sync) =>
      Effect.map(dependencies.seal(agentId, poll, userId, after, sync ?? ""), (sealed) => {
        denied = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

        return sealed;
      }),
    ),
    rows: AGENT_SUGGESTION_READ.rows,
    decode: (parts, moved) =>
      Option.map(readSuggestions(parts.suggestion), (rows) => {
        held = moved === undefined ? rows : suggestionsAfter(held, rows, moved.gone);

        return held;
      }),
    publish: (read, cause) =>
      Effect.sync(() => {
        if (read === undefined) {
          return denied
            ? answers.refused(refusedFacts(AGENT_CALL_FAILURE.NOT_FOUND, cause))
            : answers.unanswered();
        }

        answers.answered(read);
      }),
  });
}

export function heldAgentSuggestions(
  dependencies: SuggestionFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.AGENT_SUGGESTION, string>({
    slice: LIVE_READ.AGENT_SUGGESTION,
    kept: NOT_STORED,
    empty: NO_AGENT_SUGGESTIONS,
    path: (agentId) => [agentId],
    gate: dependencies.gate,
    follow: (agentId, answers) => followSuggestion(dependencies, agentId, answers),
    tell: dependencies.tell,
  });
}
