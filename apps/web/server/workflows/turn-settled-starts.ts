import { startWorkflowOnce } from "@repo/durable-agent/vercel-workflow";
import {
  TurnSettledWorkflowStarts,
  turnSettledToken,
} from "@repo/service/agents/durable-agent/turn-settled-starts";
import { Duration, Effect, Layer, Option } from "effect";
import { WORKFLOW_ID } from "./workflow-ids.js";

const TURN_SETTLED_TOKEN_HELD = Duration.days(1);

export const turnSettledStartsLayer = Layer.succeed(
  TurnSettledWorkflowStarts,
  Option.some({
    started: (turn, names) =>
      Effect.tryPromise(() =>
        startWorkflowOnce({
          workflowId: WORKFLOW_ID.TURN_SETTLED,
          args: [turn, names],
          token: turnSettledToken(turn.turnId),
          heldMs: Duration.toMillis(TURN_SETTLED_TOKEN_HELD),
        }),
      ).pipe(
        Effect.tap((started) =>
          started
            ? Effect.logInfo("a settled turn's after-turn workflow started")
            : Effect.logDebug("a settled turn's after-turn workflow runs already"),
        ),
        Effect.annotateLogs({ turnId: turn.turnId }),
      ),
  }),
);
