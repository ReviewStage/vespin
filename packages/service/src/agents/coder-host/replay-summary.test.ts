import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import {
  REPLAY_STEP_KIND,
  REPLAY_TOOL_STATE,
  type ReplayStep,
  stepsBytes,
} from "@repo/features/agent-replay";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { fitReplay, REPLAY_FIT, replayBudgetBytes, replayWindowTokens } from "./replay-summary.js";

const AGY_USER_STEP_BYTES = 192_000;

const LONG_WINDOW_TOKENS = 1_000_000;

const FIRST_MESSAGE_BYTES = 4_000;

const steps: readonly ReplayStep[] = Array.from({ length: 40 }, (_, index) => ({
  kind: REPLAY_STEP_KIND.TOOL,
  summary: `list_tasks ${index + 1}`,
  words: `task ${index + 1} `.repeat(6_000),
  tool: "list_tasks",
  state: REPLAY_TOOL_STATE.DONE,
}));

it.effect(
  "a takeover onto Gemini's 1M window keeps its replay, instructions, and first message within agy's user step, and Claude's 1M window keeps far more",
  () =>
    Effect.gen(function* () {
      const fittedOn = (harness: (typeof RUNNER_HARNESS)[keyof typeof RUNNER_HARNESS]) =>
        fitReplay(
          steps,
          undefined,
          replayBudgetBytes(
            replayWindowTokens(LONG_WINDOW_TOKENS, harness),
            REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS,
            FIRST_MESSAGE_BYTES,
          ),
          () => Effect.succeed(Option.none()),
        );

      const gemini = yield* fittedOn(RUNNER_HARNESS.GEMINI);
      const claude = yield* fittedOn(RUNNER_HARNESS.CLAUDE_CODE);

      const geminiBytes =
        stepsBytes(gemini.kept) + FIRST_MESSAGE_BYTES + REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS * 2;

      expect({
        geminiKeepsNewest: gemini.kept.at(-1) === steps.at(-1),
        geminiWithinAgyStep: geminiBytes <= AGY_USER_STEP_BYTES,
        claudeOverAgyStep: stepsBytes(claude.kept) > AGY_USER_STEP_BYTES,
      }).toEqual({ geminiKeepsNewest: true, geminiWithinAgyStep: true, claudeOverAgyStep: true });
    }),
);
