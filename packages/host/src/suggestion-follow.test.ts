import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { AppAgentSuggestions } from "./app-state.js";
import { heldAgentSuggestions } from "./suggestion-follow.js";

const USER = "user-dana";

const MANAGER = "agent-manager";

const SUGGESTION = { threadRoot: "message-root", text: "Ship it once CI is green." };

const OTHER = { threadRoot: "message-other", text: "Yes, merge it." };

function sealed(
  rows: readonly object[],
  sync: { readonly past?: string; readonly next: string },
  gone: readonly string[] = [],
) {
  return {
    url: LIVE_POLL_URL,
    queries: {
      suggestion: {
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        rows,
        sync,
        gone,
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

it.effect("a suggestion made joins the ones drawn, and one a reply retired leaves alone", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const told: AppAgentSuggestions[] = [];

      const answers = new Map([
        ["", sealed([SUGGESTION], { next: "1" })],
        ["1", sealed([OTHER], { past: "1", next: "2" })],
        ["2", sealed([], { past: "2", next: "3" }, [SUGGESTION.threadRoot, "message-reply"])],
      ]);

      const suggestions = yield* heldAgentSuggestions({
        seal: (_agentId, _poll, _userId, _after, sync) => {
          const answer = answers.get(sync);

          return answer === undefined ? Effect.never : Effect.succeed(answer);
        },
        accountId: () => USER,
        gate: () => true,
        tell: (held) => {
          told.push(held);
        },
      });

      yield* suggestions.open;
      yield* suggestions.hold(MANAGER);
      yield* TestClock.adjust("5 seconds");

      const drawn = told.flatMap((held) => {
        const rows = held[MANAGER]?.rows;

        return rows === undefined ? [] : [rows];
      });

      expect(drawn).toEqual([[SUGGESTION], [SUGGESTION, OTHER], [OTHER]]);
    }),
  ),
);
