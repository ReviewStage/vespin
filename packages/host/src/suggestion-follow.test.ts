import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { AppAgentSuggestions } from "./app-state.js";
import { heldAgentSuggestions } from "./suggestion-follow.js";

const USER = "user-dana";

const MANAGER = "agent-manager";

const SUGGESTION = { threadRoot: "message-root", text: "Ship it once CI is green." };

function sealed(rows: readonly object[], sync: { readonly past?: string; readonly next: string }) {
  return {
    url: LIVE_POLL_URL,
    queries: {
      suggestion: {
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        rows,
        sync,
      },
    },
  };
}

it.effect("a suggestion stays drawn when a poll answers that nothing moved", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const told: AppAgentSuggestions[] = [];
      let polls = 0;

      const suggestions = yield* heldAgentSuggestions({
        seal: (_agentId, poll) =>
          Effect.sync(() => {
            if (!poll) return sealed([SUGGESTION], { next: "1" });
            polls += 1;

            return sealed([], { past: "1", next: "1" });
          }),
        accountId: () => USER,
        gate: () => true,
        tell: (held) => {
          told.push(held);
        },
      });

      yield* suggestions.open;
      yield* suggestions.hold(MANAGER);
      yield* TestClock.adjust("10 seconds");

      expect(polls).toBeGreaterThan(0);
      expect(told.at(-1)?.[MANAGER]?.rows).toEqual([SUGGESTION]);
    }),
  ),
);
