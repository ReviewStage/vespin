import { INPUT_LINE } from "@repo/agent-runner/protocol";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Effect, Option } from "effect";
import { agentLogIds, keptFailureWords } from "./agent-log.js";
import { agentOf, type RunnerContext } from "./runner-context.js";
import { failureWords, sandboxGone } from "./runner-failure.js";
import { holdingRunner } from "./runner-lease.js";
import { delivered } from "./runner-lines.js";
import { type ApprovalLine, RUNNER_ANSWER, RUNNER_CHOICE } from "./runtime-sessions.js";

const answerHolding = (
  ctx: RunnerContext,
  sessionId: string,
  conversationId: string,
  line: ApprovalLine,
) =>
  Effect.gen(function* () {
    const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isNone(found)) return RUNNER_ANSWER.NOT_LIVE;
    const agent = yield* agentOf(ctx, conversationId);
    const live = found.value.runner;

    if (found.value.agentId !== agent.id || live === undefined) return RUNNER_ANSWER.NOT_LIVE;

    return yield* delivered(ctx, agent, live, [line]).pipe(
      Effect.as(RUNNER_ANSWER.WRITTEN),
      Effect.catchIf(sandboxGone, () => Effect.succeed(RUNNER_ANSWER.NOT_LIVE)),
    );
  });

export const answerApproval = (
  ctx: RunnerContext,
  sessionId: string,
  conversationId: string,
  line: ApprovalLine,
) =>
  Effect.gen(function* () {
    const { id } = yield* agentOf(ctx, conversationId);

    return yield* holdingRunner(id, answerHolding(ctx, sessionId, conversationId, line));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} answer to an ask failed: ${keptFailureWords(failureWords(failure))}`,
        ),
        RUNNER_ANSWER.FAILED,
      ),
    ),
    Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
    Effect.provideContext(ctx.services),
  );

const retuneHolding = (ctx: RunnerContext, sessionId: string, conversationId: string) =>
  Effect.gen(function* () {
    const found = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isNone(found)) return RUNNER_CHOICE.NOT_LIVE;
    const agent = yield* agentOf(ctx, conversationId);

    if (found.value.agentId !== agent.id) return RUNNER_CHOICE.NOT_LIVE;
    const live = found.value.runner;

    if (live === undefined) return RUNNER_CHOICE.NOT_LIVE;
    const ahead = yield* ctx.harness.ahead(agent);
    const model = ahead.lines.filter((each) => each.type === INPUT_LINE.MODEL);

    if (model.length === 0) return RUNNER_CHOICE.NOT_LIVE;
    yield* delivered(ctx, agent, live, model);

    return RUNNER_CHOICE.WRITTEN;
  });

export const retuneRunner = (ctx: RunnerContext, sessionId: string, conversationId: string) =>
  Effect.gen(function* () {
    const { id } = yield* agentOf(ctx, conversationId);

    return yield* holdingRunner(id, retuneHolding(ctx, sessionId, conversationId));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} model change failed: ${keptFailureWords(failureWords(failure))}`,
        ),
        RUNNER_CHOICE.FAILED,
      ),
    ),
    Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
    Effect.provideContext(ctx.services),
  );
