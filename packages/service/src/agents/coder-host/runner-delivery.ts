import { INPUT_LINE } from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns, turnRunningIn } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  latestTurnOfReached,
  readAgentOfConversation,
  readAgentRouting,
  recordAgentRunnerToken,
  restoreAgentRunnerToken,
} from "@repo/database/models/agent-store";
import { underDispatchClaim } from "@repo/database/models/dispatch-claim";
import {
  holdingAgentLines,
  runnerLaunchOfferedAt,
  runnerLineWaitingSince,
} from "@repo/database/models/runner-line-store";
import { turnStarted } from "@repo/database/models/turn-standing";
import { storeWriter, unsentTurnLines } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { isRefusedForGood } from "@repo/sandbox";
import { Clock, Duration, Effect, Option, Result, Schedule } from "effect";
import { SERVER_HANDOFF_PATH } from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { type FoundPlace, LaunchRefused } from "../machine/agent-machine.js";
import { runsInSandbox } from "../machine/in-sandbox.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { onSessionSandbox } from "../sandbox-placement.js";
import { touchAgentSandbox } from "../sandbox-use.js";
import { PLAN_REFUSAL, RUNTIME_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { agentFailureSaid, agentLogIds, keptFailureWords } from "./agent-log.js";
import { CODER } from "./bounds.js";
import { CheckoutRefused } from "./checkout.js";
import { permissionModeOf } from "./permission-mode.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { handoffCounted, openedPlace, relaunched } from "./runner-boot.js";
import { agentOf, type RunnerContext } from "./runner-context.js";
import { credentialRenewed } from "./runner-credentials.js";
import {
  failureWords,
  launchRefusalsOf,
  launchRetriesFor,
  mayTakeAgain,
  namedOutcome,
  runtimeRefusalOf,
  sandboxEnding,
  sandboxFailed,
} from "./runner-failure.js";
import { holdingRunnerIfFree } from "./runner-lease.js";
import { deliveredTo } from "./runner-lines.js";
import { openSession } from "./runner-open.js";
import { letGo, onAnotherMode, placeOfHandle } from "./runner-place.js";
import { resumedSessionOf } from "./runner-resume.js";
import { sentTo } from "./runner-send.js";
import { frozenWoken } from "./runner-wake.js";
import { refusedLineEnd, TURN_HANDOVER, type TurnHandover } from "./runtime-sessions.js";
import { lostLineMessage } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

const RESUME_WHILE_ENDING = {
  schedule: Schedule.spaced(CODER.RESUME_WHILE_ENDING.SPACING),
  times: CODER.RESUME_WHILE_ENDING.TRIES,
  while: sandboxEnding,
};

const launchedWithoutMessage = (
  ctx: RunnerContext,
  sessionId: string,
  agent: Agent,
  standing?: Option.Option<FoundPlace>,
) =>
  Effect.gen(function* () {
    const found = standing ?? (yield* ctx.machine.findPlace(ctx.userId, sessionId));

    if (Option.isNone(found) || found.value.agentId !== agent.id) return undefined;

    if (found.value.runner !== undefined) return undefined;
    const layout = yield* ctx.machine.layout(agent);

    if (!layout.linesRead) return undefined;
    const wasUp = found.value.running !== undefined;

    const resumed = yield* relaunched(
      ctx,
      agent,
      sessionId,
      ctx.machine.resume(found.value, agent),
      found.value.machine,
      wasUp,
      layout,
      undefined,
    ).pipe(Effect.retry(RESUME_WHILE_ENDING));

    if (resumed.created) return SERVER_HANDOFF_PATH.FRESH;

    return wasUp ? SERVER_HANDOFF_PATH.RELAUNCHED : SERVER_HANDOFF_PATH.RESUMED;
  });

const openedForWaiting = (ctx: RunnerContext, sessionId: string, agent: Agent) =>
  Effect.gen(function* () {
    const layout = yield* ctx.machine.layout(agent);

    if (!layout.linesRead) return false;
    yield* openedPlace(
      ctx,
      agent,
      sessionId,
      layout,
      undefined,
      yield* ctx.harness.launch(agent, layout),
    );

    return true;
  });

const revokeBeforePickupRetry = (ctx: RunnerContext, agent: Agent) =>
  holdingAgentLines(
    agent.id,
    Effect.gen(function* () {
      const routing = yield* readAgentRouting(ctx.userId, agent.id);
      const bearer = Option.isSome(routing) ? routing.value.runnerTokenHash : null;
      yield* recordAgentRunnerToken(ctx.userId, agent.id, null);

      const waiting = yield* runnerLineWaitingSince(ctx.userId, agent.id);

      if (Option.isSome(waiting) && !(yield* turnRunningIn(agent.conversationId))) {
        return Option.some(bearer);
      }

      if (bearer !== null) yield* restoreAgentRunnerToken(ctx.userId, agent.id, bearer);

      return Option.none();
    }),
  );

const deliveredHolding = (ctx: RunnerContext, sessionId: string, delivered: Agent) =>
  Effect.gen(function* () {
    const waiting = yield* runnerLineWaitingSince(ctx.userId, delivered.id);

    if (Option.isNone(waiting)) return TURN_HANDOVER.HANDED;
    const read = yield* readAgentOfConversation(ctx.userId, delivered.conversationId);

    if (Option.isNone(read)) return TURN_HANDOVER.UNREACHED;
    const agent = read.value;
    const standing = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    const wakes =
      Option.isSome(standing) &&
      standing.value.agentId === agent.id &&
      standing.value.frozen !== undefined;

    const found = wakes ? yield* frozenWoken(ctx, sessionId, agent, standing.value) : standing;

    const checkPickup =
      HARNESS_SPEC[ctx.harness.harness].checksPickup && agent.machine === AGENT_MACHINE.VERCEL;

    if (Option.isNone(found)) {
      const opened = yield* openedForWaiting(ctx, sessionId, agent);

      if (opened && checkPickup) return TURN_HANDOVER.AWAITED;

      return yield* launchedHandover(ctx, agent);
    }

    const runner = found.value.agentId === agent.id ? found.value.runner : undefined;

    if (runner !== undefined) {
      const changedMode = onAnotherMode(runner.mark, agent);

      if (wakes && !changedMode) {
        yield* handoffCounted(
          ctx,
          agent,
          SERVER_HANDOFF_PATH.WARM,
          false,
          null,
          yield* Clock.currentTimeMillis,
        );
        yield* credentialRenewed(ctx, agent, placeOfHandle(runner.handle));

        return TURN_HANDOVER.AWAITED;
      }

      if (changedMode) {
        if (yield* turnRunningIn(agent.conversationId)) return TURN_HANDOVER.AWAITED;
      } else {
        const offered = yield* runnerLaunchOfferedAt(
          yield* memberDb(ctx.userId),
          agent.id,
          runner.mark.firstSequence,
        );

        const since = Math.max(
          waiting.value.getTime(),
          Option.match(offered, { onNone: () => 0, onSome: (at) => at.getTime() }),
        );

        const waited = (yield* Clock.currentTimeMillis) - since;

        if (waited < Duration.toMillis(TURN_DELIVERY.TAKE_GRACE)) return TURN_HANDOVER.AWAITED;
      }

      const retired =
        checkPickup && !changedMode
          ? yield* revokeBeforePickupRetry(ctx, agent)
          : Option.some(null);

      if (Option.isNone(retired)) return TURN_HANDOVER.AWAITED;
      const bearer = retired.value;

      yield* letGo(ctx, found.value, agent.id, runner.handle).pipe(
        Effect.onError(() =>
          bearer === null
            ? Effect.void
            : restoreAgentRunnerToken(ctx.userId, agent.id, bearer).pipe(
                Effect.tapError(logStoreFailure),
                Effect.ignore,
              ),
        ),
      );

      if (!changedMode) {
        yield* Effect.logWarning(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} runner left its line untaken past its grace and was stopped`,
        );
      }
    }

    const path = yield* launchedWithoutMessage(ctx, sessionId, agent);

    if (path !== undefined) {
      yield* handoffCounted(ctx, agent, path, false, null, yield* Clock.currentTimeMillis);

      if (checkPickup && runner === undefined) return TURN_HANDOVER.AWAITED;
    }

    return yield* launchedHandover(ctx, agent);
  });

const unsentLinesSent = (ctx: RunnerContext, sessionId: string, agent: Agent) =>
  Effect.gen(function* () {
    if (Option.isSome(yield* runnerLineWaitingSince(ctx.userId, agent.id))) {
      return Option.some(sessionId);
    }

    const target = { userId: ctx.userId, conversationId: agent.conversationId };

    if ((yield* unsentTurnLines(target, agent.id)).length === 0) return Option.some(sessionId);

    return yield* underDispatchClaim(
      agent.conversationId,
      Effect.gen(function* () {
        let session = sessionId;

        for (const line of yield* unsentTurnLines(target, agent.id)) {
          const message = yield* lostLineMessage(target, agent, line);
          const sent = yield* sentTo(ctx, agent, session, message);

          const taken =
            sent.outcome === SESSION_SEND_OUTCOME.RETIRED ? yield* openSession(ctx, message) : sent;

          if (taken.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return Option.none<string>();
          session = taken.sessionId;

          const mayGather =
            line.sender === MESSAGE_SENDER.AGENT &&
            agent.kind === AGENT_KIND.MANAGER &&
            runsInSandbox(agent);

          yield* mayGather
            ? Effect.logInfo("an agent's line to a Manager was sent at its turn's delivery")
            : Effect.logWarning("a queued turn's line had never been sent and was sent again");
        }

        return Option.some(session);
      }),
    ).pipe(Effect.catchTag(["DispatchClaimHeld", "RunnerLeaseBusy"], () => Effect.succeedNone));
  });

const launchedHandover = (ctx: RunnerContext, agent: Agent) =>
  Effect.map(readAgentOfConversation(ctx.userId, agent.conversationId), (now) =>
    Option.isSome(now) && permissionModeOf(now.value) !== permissionModeOf(agent)
      ? TURN_HANDOVER.AWAITED
      : TURN_HANDOVER.HANDED,
  );

const launchFailed =
  (ctx: RunnerContext, agent: Agent, sessionId: string) => (failure: { readonly _tag: string }) =>
    Effect.gen(function* () {
      const words = keptFailureWords(failureWords(failure));

      const refused = refusedLineEnd(launchRefusalsOf(failure))?.refused;

      const turnFailure =
        refused?.failure === TURN_FAILURE.PLAN_LIMIT
          ? TURN_FAILURE.PLAN_LIMIT
          : sandboxFailed(failure)
            ? TURN_FAILURE.SANDBOX
            : TURN_FAILURE.MODEL;

      yield* agentFailureSaid(
        `A ${HARNESS_SPEC[ctx.harness.harness].name} launch failed on a turn's delivery: ${words}`,
        failureKind(failure),
        !namedOutcome(failure),
        turnFailure,
      );
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

      const detail =
        refused !== undefined
          ? refused.failureDetail
          : failure instanceof CheckoutRefused
            ? words
            : failure instanceof LaunchRefused
              ? `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE}: ${failure.reason}`
              : isRefusedForGood(failure)
                ? `${REPOSITORY_REFUSAL.SANDBOX_REFUSED} ${words}`
                : `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} ${words}`;

      yield* settleRunnerLostTurns(
        writer,
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        turnFailure,
        detail,
      );
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning(`A failed launch's turn was not written: ${causeKind(cause)}`),
      ),
      Effect.annotateLogs(agentLogIds(agent, sessionId)),
    );

const launchRetriesLeft = (ctx: RunnerContext, agent: Agent, failure: { readonly _tag: string }) =>
  Effect.gen(function* () {
    if (!mayTakeAgain(failure)) return false;
    const waiting = yield* runnerLineWaitingSince(ctx.userId, agent.id);

    if (Option.isNone(waiting)) return true;
    const waited = (yield* Clock.currentTimeMillis) - waiting.value.getTime();

    return waited < Duration.toMillis(launchRetriesFor(agent, failure));
  }).pipe(
    Effect.catch((unread) =>
      Effect.as(
        Effect.logWarning(
          `a failed launch's wait was not read, so it is tried again: ${failureKind(unread)}`,
        ).pipe(Effect.annotateLogs(agentLogIds(agent))),
        true,
      ),
    ),
  );

const settledIfDeviceAway = <E>(agent: Agent, failure: E) =>
  agent.machine !== AGENT_MACHINE.DEVICE
    ? Effect.fail(failure)
    : Effect.flatMap(reconciledBeforeWrite(agent), (settled) =>
        settled.length > 0 ? Effect.succeed(TURN_HANDOVER.FAILED) : Effect.fail(failure),
      );

const unreachedIfDeleted = <E>(ctx: RunnerContext, agent: Agent, failure: E) =>
  Effect.flatMap(
    readAgentOfConversation(ctx.userId, agent.conversationId).pipe(
      Effect.tapError(logStoreFailure),
      Effect.option,
    ),
    (read) =>
      Option.isSome(read) && Option.isNone(read.value)
        ? Effect.succeed(TURN_HANDOVER.UNREACHED)
        : Effect.fail(failure),
  );

const heldForDevice = (ctx: RunnerContext, agent: Agent, failure: { readonly _tag: string }) =>
  Effect.gen(function* () {
    if (runtimeRefusalOf(failure) !== RUNTIME_REFUSAL.DEVICE_AWAY) return false;
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    const held = yield* writer.holdQueuedTurnsForDevice({
      userId: ctx.userId,
      conversationId: agent.conversationId,
    });

    return Result.isSuccess(held) && held.success.length > 0;
  });

const heldForReset = (ctx: RunnerContext, agent: Agent, failure: { readonly _tag: string }) =>
  Effect.gen(function* () {
    if (
      !(failure instanceof LaunchRefused) ||
      failure.planRefusal !== PLAN_REFUSAL.LIMIT_REACHED ||
      failure.planResetsAt === undefined
    ) {
      return false;
    }

    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    const held = yield* writer.holdQueuedTurns(
      { userId: ctx.userId, conversationId: agent.conversationId },
      new Date(failure.planResetsAt),
      Duration.toMillis(TURN_DELIVERY.WAITED_PICKUP_WITHIN),
      failure.planCapped === true,
    );

    return Result.isSuccess(held) && held.success.length > 0;
  });

export const deliverTurn = (ctx: RunnerContext, sessionId: string, conversationId: string) =>
  Effect.gen(function* () {
    const agent = yield* agentOf(ctx, conversationId).pipe(
      Effect.map(Option.some),
      Effect.catchIf(
        (failure) => failure instanceof LaunchRefused,
        () => Effect.succeed(Option.none<Agent>()),
      ),
    );

    if (Option.isNone(agent)) return TURN_HANDOVER.UNREACHED;

    return yield* unsentLinesSent(ctx, sessionId, agent.value).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed<TurnHandover>(TURN_HANDOVER.AWAITED),
          onSome: (standing) =>
            Effect.map(
              holdingRunnerIfFree(agent.value.id, deliveredHolding(ctx, standing, agent.value)),
              Option.getOrElse((): TurnHandover => TURN_HANDOVER.BUSY),
            ),
        }),
      ),
      Effect.catch((failure) => unreachedIfDeleted(ctx, agent.value, failure)),
      Effect.catch((failure) =>
        Effect.flatMap(heldForDevice(ctx, agent.value, failure), (held) =>
          held ? Effect.succeed(TURN_HANDOVER.WAITING) : settledIfDeviceAway(agent.value, failure),
        ),
      ),
      Effect.catch((failure) =>
        Effect.flatMap(launchRetriesLeft(ctx, agent.value, failure), (left) =>
          left
            ? Effect.fail(failure)
            : Effect.flatMap(heldForReset(ctx, agent.value, failure), (held) =>
                held
                  ? Effect.succeed(TURN_HANDOVER.WAITING)
                  : Effect.as(
                      launchFailed(ctx, agent.value, sessionId)(failure),
                      TURN_HANDOVER.FAILED,
                    ),
              ),
        ),
      ),
      Effect.annotateLogs(agentLogIds(agent.value, sessionId)),
    );
  }).pipe(
    Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
    Effect.provideContext(ctx.services),
  );

const warmHolding = (ctx: RunnerContext, sessionId: string, agent: Agent) =>
  Effect.gen(function* () {
    const { conversationId } = agent;
    const turn = yield* latestTurnOfReached(conversationId);

    if (turn !== undefined && turnStarted(turn)) return;
    const standing = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (Option.isNone(standing) || standing.value.agentId !== agent.id) return;

    if (standing.value.frozen !== undefined) yield* ctx.harness.ahead(agent);
    const found = yield* frozenWoken(ctx, sessionId, agent, standing.value);

    if (Option.isNone(found)) return;

    if (found.value.machine === AGENT_MACHINE.VERCEL && found.value.running !== undefined) {
      yield* onSessionSandbox(sessionId, touchAgentSandbox(found.value.name));
    }

    const live = found.value.runner;

    if (live !== undefined) {
      return yield* deliveredTo(ctx.machine, ctx.userId, agent.id, live, [
        { type: INPUT_LINE.WARM },
      ]);
    }

    if ((yield* resumedSessionOf(ctx, agent, yield* ctx.machine.layout(agent), false)).replay)
      return;
    yield* launchedWithoutMessage(ctx, sessionId, agent, found);
  });

export const warmRunner = (ctx: RunnerContext, sessionId: string, conversationId: string) =>
  Effect.gen(function* () {
    const agent = yield* agentOf(ctx, conversationId);
    yield* afterResponse(
      `A ${HARNESS_SPEC[ctx.harness.harness].name} warm launch`,
      holdingRunnerIfFree(agent.id, warmHolding(ctx, sessionId, agent)).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `A ${HARNESS_SPEC[ctx.harness.harness].name} warm launch failed: ${keptFailureWords(failureWords(failure))}`,
          ),
        ),
        Effect.annotateLogs(agentLogIds(agent, sessionId)),
      ),
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `A ${HARNESS_SPEC[ctx.harness.harness].name} warm call failed: ${keptFailureWords(failureWords(failure))}`,
      ),
    ),
    Effect.annotateLogs(agentLogIds({ conversationId }, sessionId)),
    Effect.provideContext(ctx.services),
  );
