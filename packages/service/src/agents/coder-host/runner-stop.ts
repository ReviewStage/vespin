import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  latestTurnOfReached,
  RUNNING_TURN_STATUSES,
  readAgent,
  recordAgentRunnerToken,
} from "@repo/database/models/agent-store";
import { storeWriter } from "@repo/database/models/writer";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Clock, Effect, Option } from "effect";
import { TURN_FAILURE } from "../../core.js";
import { AfterResponse, afterResponse } from "../../http/after-response.js";
import { RUNNER_RECORD } from "../machine/agent-machine.js";
import { SESSION_CANCEL_OUTCOME, SESSION_RESET_OUTCOME } from "../sessions/agent-sessions.js";
import { agentLogIds, keptFailureWords } from "./agent-log.js";
import { CODER } from "./bounds.js";
import { agentOf, ownsPlace, type RunnerContext, withCallerServices } from "./runner-context.js";
import { failureWords, sandboxGone, unavailable } from "./runner-failure.js";
import { holdingRunner } from "./runner-lease.js";
import { delivered, stopLine } from "./runner-lines.js";
import { foundAwake, letGo, recordOf } from "./runner-place.js";
import { HALT_BEARER } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const cancelHolding = (ctx: RunnerContext, sessionId: string, turnId: string, agent: Agent) =>
  Effect.gen(function* () {
    const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isNone(found) || found.value.agentId !== agent.id) {
      return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
    }

    const { conversationId } = agent;
    const turn = yield* latestTurnOfReached(conversationId);

    if (turn?.id !== turnId || !RUNNING_TURN_STATUSES.has(turn.status)) {
      return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
    }

    const live = found.value.runner;

    if (live === undefined) return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED } as const;
    yield* delivered(ctx, agent, live, [stopLine(live.mark.firstSequence)]).pipe(
      Effect.catchIf(sandboxGone, () => Effect.void),
    );

    return {
      outcome: SESSION_CANCEL_OUTCOME.ACCEPTED,
      launch: live.mark.firstSequence,
    } as const;
  });

const forcedStop = (
  ctx: RunnerContext,
  sessionId: string,
  turnId: string,
  agent: Agent,
  launch: number | undefined,
) =>
  Effect.andThen(
    Effect.sleep(CODER.STOP_CONFIRM),
    holdingRunner(
      agent.id,
      Effect.gen(function* () {
        const { conversationId } = agent;
        const turn = yield* latestTurnOfReached(conversationId);

        if (turn?.id !== turnId || !RUNNING_TURN_STATUSES.has(turn.status)) return;

        if (turn.cancelRequestedAt === null) return;
        const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

        const live =
          Option.isSome(found) && found.value.agentId === agent.id ? found.value.runner : undefined;

        if (Option.isSome(found) && live !== undefined && live.mark.firstSequence === launch) {
          yield* Effect.logWarning(
            `A ${HARNESS_SPEC[ctx.harness.harness].name} runner did not end its turn on a Stop, and was ended`,
          );
          yield* letGo(ctx, found.value, agent.id, live.handle);
        }

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const now = yield* Clock.currentTimeMillis;
        yield* settleRunnerLostTurns(
          writer,
          conversationId,
          now,
          TURN_FAILURE.RUNNER_LOST,
          undefined,
          new Set([turnId]),
        );
      }),
    ),
  );

export const cancelTurn = (ctx: RunnerContext, sessionId: string, turnId: string) =>
  Effect.gen(function* () {
    const after = yield* Effect.serviceOption(AfterResponse);

    return yield* Effect.gen(function* () {
      const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);
      const agentId = Option.isSome(found) ? found.value.agentId : undefined;
      const agent = agentId === undefined ? Option.none() : yield* readAgent(ctx.userId, agentId);

      if (Option.isNone(agent)) {
        return { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;
      }

      const canceled = yield* holdingRunner(
        agent.value.id,
        cancelHolding(ctx, sessionId, turnId, agent.value),
      );

      if (canceled.outcome !== SESSION_CANCEL_OUTCOME.ACCEPTED || Option.isNone(after)) {
        return { outcome: canceled.outcome } as const;
      }

      const launch = "launch" in canceled ? canceled.launch : undefined;
      yield* afterResponse(
        `A ${HARNESS_SPEC[ctx.harness.harness].name} Stop's force`,
        forcedStop(ctx, sessionId, turnId, agent.value, launch).pipe(
          Effect.annotateLogs(agentLogIds(agent.value, sessionId)),
        ),
      );

      return { outcome: canceled.outcome } as const;
    }).pipe(
      Effect.catch(unavailable(ctx, "cancel")),
      Effect.annotateLogs(agentLogIds({}, sessionId)),
      withCallerServices(ctx),
    );
  });

const haltHolding = (
  ctx: RunnerContext,
  sessionId: string,
  conversationId: string,
  bearer: typeof HALT_BEARER.KEEP | undefined,
) =>
  Effect.gen(function* () {
    const found = yield* foundAwake(ctx.machine, ctx.userId, sessionId, Effect.void);

    if (Option.isNone(found)) return;
    const agent = yield* agentOf(ctx, conversationId);

    if (found.value.agentId !== agent.id) return;
    const live = found.value.runner;

    if (live === undefined) return;
    const { handle } = live;
    yield* delivered(ctx, agent, live, [stopLine(live.mark.firstSequence)]);
    const exited = ctx.machine.runnerExit(handle, CODER.RUNNER_HALT);
    const stopped = yield* exited;

    if (stopped === null) {
      yield* ctx.machine.kill(handle);
      yield* exited;
    }

    if (bearer !== HALT_BEARER.KEEP) yield* recordAgentRunnerToken(ctx.userId, agent.id, null);
    yield* ctx.machine.recordRunner(recordOf(found.value, ctx.userId, agent.id), {
      kind: RUNNER_RECORD.NONE,
    });
  });

export const haltRunner = (
  ctx: RunnerContext,
  sessionId: string,
  conversationId: string,
  bearer: typeof HALT_BEARER.KEEP | undefined,
) =>
  Effect.gen(function* () {
    const { id } = yield* agentOf(ctx, conversationId);
    yield* holdingRunner(id, haltHolding(ctx, sessionId, conversationId, bearer));

    return true;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} halt failed: ${keptFailureWords(failureWords(failure))}`,
        ),
        false,
      ),
    ),
    Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
    Effect.provideContext(ctx.services),
  );

export const resetSession = (ctx: RunnerContext, sessionId: string) =>
  Effect.gen(function* () {
    const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isNone(found) || !(yield* ownsPlace(ctx, found.value))) {
      return { outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION } as const;
    }

    const { agentId } = found.value;

    const discard = Effect.gen(function* () {
      const latest = yield* ctx.machine.findPlace(ctx.userId, sessionId);

      if (Option.isNone(latest) || !(yield* ownsPlace(ctx, latest.value))) {
        return { outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION } as const;
      }

      if (agentId !== undefined) yield* recordAgentRunnerToken(ctx.userId, agentId, null);
      yield* ctx.machine.discard(latest.value);

      return { outcome: SESSION_RESET_OUTCOME.RESET } as const;
    });

    return agentId === undefined
      ? yield* discard
      : yield* holdingRunner(agentId, discard, CODER.RUNNER_LEASE.SEND_WAIT);
  }).pipe(
    Effect.catch(unavailable(ctx, "reset")),
    Effect.annotateLogs(agentLogIds({}, sessionId)),
    Effect.provideContext(ctx.services),
  );
