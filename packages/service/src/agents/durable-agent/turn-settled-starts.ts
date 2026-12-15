import type { DatabaseServices } from "@repo/database/core/query";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { runPostTurnSteps, startToken, WORKFLOW_KIND } from "@repo/durable-agent";
import { createInProcessEngine } from "@repo/durable-agent/in-process";
import { Context, Effect, Layer, Option } from "effect";
import {
  agentOfConversation,
  type SettledTurnAgentRead,
  type SettledTurnReach,
  vespinPostTurnSteps,
} from "./vespin-post-turn-steps.js";

export interface TurnSettledStartsService {
  readonly started: (
    turn: SettledAgentTurn,
    names: readonly string[],
  ) => Effect.Effect<boolean, unknown, DatabaseServices>;
}

export const TurnSettledWorkflowStarts = Context.Reference<Option.Option<TurnSettledStartsService>>(
  "@repo/service/TurnSettledWorkflowStarts",
  { defaultValue: () => Option.none() },
);

const TurnSettledStarts = Context.Reference<TurnSettledStartsService>(
  "@repo/service/TurnSettledStarts",
  {
    defaultValue: () => ({
      started: (turn) =>
        Effect.as(
          Effect.logError("no engine runs a settled turn's after-turn steps here").pipe(
            Effect.annotateLogs({ turnId: turn.turnId }),
          ),
          false,
        ),
    }),
  },
);

export const turnSettledToken = (turnId: string): string =>
  startToken(WORKFLOW_KIND.TURN_SETTLED, turnId);

export const turnSettledStarted = (turn: SettledAgentTurn, names: readonly string[]) =>
  Effect.gen(function* () {
    const workflow = yield* TurnSettledWorkflowStarts;

    if (Option.isSome(workflow)) return yield* workflow.value.started(turn, names);

    return yield* (yield* TurnSettledStarts).started(turn, names);
  });

const inProcessTurnSettledStartsReading = (
  agentOf: SettledTurnAgentRead,
): Layer.Layer<never, never, SettledTurnReach> =>
  Layer.effect(
    TurnSettledStarts,
    Effect.gen(function* () {
      const reach = yield* Effect.context<SettledTurnReach>();
      const waiting = new Map<string, () => Promise<void>>();

      const engine = createInProcessEngine({
        runTurn: async () => {},
        runTurnSettled: async (run) => {
          const work = waiting.get(run.token);
          waiting.delete(run.token);
          await work?.();
        },
      });

      const service: TurnSettledStartsService = {
        started: (turn, names) =>
          Effect.gen(function* () {
            const token = turnSettledToken(turn.turnId);
            const steps = yield* vespinPostTurnSteps(agentOf).pipe(Effect.provideContext(reach));
            const named = steps.filter((step) => names.includes(step.name));
            const work = async () => void (await runPostTurnSteps(named, turn));

            if (!waiting.has(token)) waiting.set(token, work);

            const started = yield* Effect.promise(() =>
              engine.startTurnSettled(turn.turnId, token),
            );

            if (!started && waiting.get(token) === work) waiting.delete(token);

            return started;
          }),
      };

      return service;
    }),
  );

export const inProcessTurnSettledStarts = inProcessTurnSettledStartsReading(agentOfConversation);
