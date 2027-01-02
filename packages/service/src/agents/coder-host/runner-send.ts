import type { InputLine } from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import { turnRunningIn } from "@repo/database/models/abandoned-turns";
import { sessionSandboxOf } from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  lastSettledTurnsOfReached,
  latestTurnOfReached,
  readAgentRouting,
  recordAgentNativeSession,
  recordAgentRunnerToken,
} from "@repo/database/models/agent-store";
import {
  ANY_LAUNCH,
  discardRunnerLine,
  requeueRunnerLine,
  runnerLineWaitingSince,
} from "@repo/database/models/runner-line-store";
import { turnStarted } from "@repo/database/models/turn-standing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Clock, Duration, Effect, Exit, Option } from "effect";
import { SERVER_HANDOFF_PATH } from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import type { FoundPlace, MachineLayout } from "../machine/agent-machine.js";
import { SESSION_SEND_OUTCOME, type SessionMessage } from "../sessions/agent-sessions.js";
import { agentLogIds, keptFailureWords } from "./agent-log.js";
import { CODER } from "./bounds.js";
import { type HandoffPath, handoffCounted, relaunched } from "./runner-boot.js";
import { agentForTurn, agentOf, type RunnerContext, withCallerServices } from "./runner-context.js";
import { credentialRenewed, signInRenewed } from "./runner-credentials.js";
import {
  cloudSandboxUnavailable,
  failed,
  failureWords,
  sandboxEnding,
  sandboxGone,
} from "./runner-failure.js";
import { filesWritten } from "./runner-files.js";
import { staleWarm } from "./runner-launch.js";
import { holdingRunner, holdingRunnerIfFree } from "./runner-lease.js";
import { line, queued, stopWritten } from "./runner-lines.js";
import { messageLine, messageMissed, type RunnerMessage } from "./runner-message.js";
import { openedLine } from "./runner-opening.js";
import { letGo, onAnotherMode, placeOfHandle, wokenInTime } from "./runner-place.js";
import { experimentsChanged, lostSessionMarked, queuedSessionOf } from "./runner-resume.js";
import { frozenWoken } from "./runner-wake.js";

const SEND_PLACE = {
  FOUND: "found",
  UNREACHED: "unreached",
  RETIRED: "retired",
} as const;

type SendPlace =
  | { readonly kind: typeof SEND_PLACE.FOUND; readonly found: Option.Option<FoundPlace> }
  | { readonly kind: typeof SEND_PLACE.UNREACHED }
  | { readonly kind: typeof SEND_PLACE.RETIRED };

const placeForSend = (
  ctx: RunnerContext,
  sessionId: string,
  agent: Agent,
  layout: MachineLayout,
  handsOn: boolean,
  wakes: boolean,
) =>
  Effect.gen(function* () {
    const find = ctx.machine.findPlace(ctx.userId, sessionId);
    const found = yield* handsOn ? wokenInTime(find) : find;

    if (
      !wakes ||
      Option.isNone(found) ||
      found.value.agentId !== agent.id ||
      found.value.frozen === undefined
    ) {
      return found;
    }

    yield* handsOn ? ctx.harness.ahead(agent) : ctx.harness.launch(agent, layout);

    return yield* frozenWoken(ctx, sessionId, agent, found.value);
  }).pipe(
    Effect.map((found): SendPlace => ({ kind: SEND_PLACE.FOUND, found })),
    Effect.catchIf(
      (failure) => handsOn && cloudSandboxUnavailable(failure),
      (failure) =>
        Effect.gen(function* () {
          const stored = yield* sessionSandboxOf(sessionId);

          if (Option.isNone(stored)) return yield* Effect.fail(failure);

          if (stored.value.agentId !== agent.id) {
            return { kind: SEND_PLACE.RETIRED } satisfies SendPlace;
          }

          yield* Effect.logWarning(
            `A ${HARNESS_SPEC[ctx.harness.harness].name} send could not reach its sandbox and queued the line for delivery: ${keptFailureWords(failureWords(failure))}`,
          );

          return { kind: SEND_PLACE.UNREACHED } satisfies SendPlace;
        }),
    ),
  );

function pastWarmWindow(turnRunning: boolean, lastEndedAt: Date | undefined, now: number) {
  if (turnRunning || lastEndedAt === undefined) return false;

  return now - lastEndedAt.getTime() > Duration.toMillis(CODER.RUNNER_WARM);
}

const sendHolding = (
  ctx: RunnerContext,
  sessionId: string,
  message: SessionMessage,
  layout: MachineLayout,
  sent: RunnerMessage,
  handsOn: boolean,
  relaunch = false,
  replayed = false,
) =>
  Effect.gen(function* () {
    const agentRead = yield* Effect.exit(agentOf(ctx, message.conversationId));

    const turn = Exit.isSuccess(agentRead)
      ? yield* latestTurnOfReached(agentRead.value.conversationId)
      : undefined;

    const turnRunning = turn !== undefined && turnStarted(turn);

    const lookup = Exit.isSuccess(agentRead)
      ? yield* placeForSend(
          ctx,
          sessionId,
          agentRead.value,
          layout,
          handsOn,
          !handsOn || turnRunning,
        )
      : ({
          kind: SEND_PLACE.FOUND,
          found: yield* ctx.machine.findPlace(ctx.userId, sessionId),
        } satisfies SendPlace);

    if (lookup.kind === SEND_PLACE.RETIRED) {
      return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
    }

    const standing =
      lookup.kind === SEND_PLACE.FOUND ? Option.getOrUndefined(lookup.found) : undefined;

    const unreached = lookup.kind === SEND_PLACE.UNREACHED;

    const opening =
      !unreached &&
      standing === undefined &&
      handsOn &&
      Exit.isSuccess(agentRead) &&
      Option.isSome(yield* runnerLineWaitingSince(ctx.userId, agentRead.value.id));

    if (!unreached && standing === undefined && !opening) {
      return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
    }

    const agent = yield* agentRead;

    if (standing !== undefined && standing.agentId !== agent.id) {
      return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
    }

    const accepted = {
      outcome: SESSION_SEND_OUTCOME.ACCEPTED,
      sessionId,
      deliveryId: sent.line.uuid,
    } as const;

    const { conversationId } = agent;
    const frozen = handsOn ? standing?.frozen : undefined;
    const aheadOfFrozen = frozen === undefined ? [] : (yield* ctx.harness.ahead(agent)).lines;
    const restart = replayed || (yield* experimentsChanged(ctx, agent, turnRunning));

    if (replayed) yield* lostSessionMarked(ctx, agent);
    else if (restart) yield* recordAgentNativeSession(ctx.userId, agent.id, null);

    const restartLine = restart
      ? yield* openedLine(ctx, agent, sessionId, sent, true, true)
      : undefined;

    const handedAt = yield* Clock.currentTimeMillis;

    const handed = (path: HandoffPath) =>
      handoffCounted(ctx, agent, path, turnRunning, turn?.settledAt ?? null, handedAt);

    const queuedForDelivery = Effect.fnUntraced(function* (
      launch: number,
      ahead: readonly InputLine[],
    ) {
      const from = yield* queuedSessionOf(ctx, agent, layout, standing !== undefined || unreached);

      const opened =
        restartLine ??
        (yield* openedLine(
          ctx,
          agent,
          sessionId,
          sent,
          from.resume === undefined,
          from.replay === true,
        ));

      yield* queued(ctx, agent, launch, [...ahead, opened.line], {
        files: sent.files,
        handed: opened.handed,
      });

      return accepted;
    });

    if (standing !== undefined && frozen !== undefined) {
      if (restart) yield* recordAgentRunnerToken(ctx.userId, agent.id, null);

      return yield* queuedForDelivery(frozen.mark.firstSequence, aheadOfFrozen);
    }

    const running = standing?.runner;

    if (standing !== undefined && running !== undefined) {
      const runnerPlace = placeOfHandle(running.handle);

      if (
        restart ||
        relaunch ||
        (standing.machine === AGENT_MACHINE.DEVICE &&
          pastWarmWindow(
            turnRunning,
            (yield* lastSettledTurnsOfReached([conversationId])).get(conversationId),
            handedAt,
          )) ||
        (yield* stopWritten(ctx.machine, running)) ||
        (yield* staleWarm(ctx, agent, layout, standing.machine, running.mark, turnRunning))
      ) {
        if (handsOn) {
          yield* letGo(ctx, standing, agent.id, running.handle);

          return yield* queuedForDelivery(ANY_LAUNCH, []);
        }

        yield* ctx.machine.kill(running.handle);
        yield* relaunched(
          ctx,
          agent,
          sessionId,
          Effect.succeed({ place: runnerPlace, created: false }),
          runnerPlace.machine,
          true,
          layout,
          sent,
          restartLine,
          replayed,
        );
        yield* handed(SERVER_HANDOFF_PATH.RELAUNCHED);

        return accepted;
      }

      const reads = running.mark.linesRead === true;

      const [ahead, landed] = yield* Effect.all(
        [
          ctx.harness.ahead(agent),
          filesWritten(ctx, runnerPlace, sent).pipe(
            Effect.map(Option.some),
            Effect.catchIf(
              (failure) => sandboxGone(failure) || sandboxEnding(failure),
              () => Effect.succeedNone,
            ),
          ),
          signInRenewed(ctx, agent, runnerPlace),
        ],
        { concurrency: "unbounded" },
      );

      const uploaded = Option.isSome(landed);

      const opened = yield* openedLine(
        ctx,
        agent,
        sessionId,
        messageMissed(
          sent,
          Option.getOrElse(landed, () => []),
        ),
        false,
      );

      const lines = [...ahead.lines, opened.line];

      const wrote =
        uploaded &&
        (reads
          ? yield* Effect.as(
              queued(ctx, agent, running.mark.firstSequence, lines, {
                files: sent.files,
                handed: opened.handed,
              }),
              true,
            )
          : yield* ctx.machine.writeLine(running.handle, lines.map(line).join("")).pipe(
              Effect.as(true),
              Effect.catchIf(
                (failure) => sandboxGone(failure) || sandboxEnding(failure),
                () => Effect.succeed(false),
              ),
            ));

      if (wrote) {
        if (!reads) yield* opened.taken;
        yield* afterResponse(
          `A ${HARNESS_SPEC[ctx.harness.harness].name} runner's credential renewal`,
          credentialRenewed(ctx, agent, runnerPlace),
        );
        yield* handed(SERVER_HANDOFF_PATH.WARM);

        return accepted;
      }
    }

    if (handsOn || standing === undefined) return yield* queuedForDelivery(ANY_LAUNCH, []);
    const wasUp = standing.running !== undefined;
    yield* relaunched(
      ctx,
      agent,
      sessionId,
      ctx.machine.resume(standing, agent),
      standing.machine,
      wasUp,
      layout,
      sent,
      restartLine,
      replayed,
    );
    yield* handed(wasUp ? SERVER_HANDOFF_PATH.RELAUNCHED : SERVER_HANDOFF_PATH.RESUMED);

    return accepted;
  }).pipe(Effect.withSpan("web/runnerSend", { attributes: { harness: ctx.harness.harness } }));

export const sentTo = (
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  message: SessionMessage,
) =>
  Effect.gen(function* () {
    const layout = yield* ctx.machine.layout(agent);
    const sent = messageLine(ctx, message, layout);
    const handsOn = layout.linesRead;

    const handed = yield* handsOn
      ? holdingRunnerIfFree(agent.id, sendHolding(ctx, sessionId, message, layout, sent, handsOn))
      : Effect.map(
          holdingRunner(
            agent.id,
            sendHolding(ctx, sessionId, message, layout, sent, handsOn),
            CODER.RUNNER_LEASE.SEND_WAIT,
          ),
          Option.some,
        );

    if (Option.isSome(handed)) return handed.value;
    const lookup = yield* placeForSend(ctx, sessionId, agent, layout, handsOn, false);

    if (lookup.kind === SEND_PLACE.RETIRED) {
      return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
    }

    const found = lookup.kind === SEND_PLACE.FOUND ? lookup.found : Option.none<FoundPlace>();
    const unreached = lookup.kind === SEND_PLACE.UNREACHED;

    if (Option.isSome(found) && found.value.agentId !== agent.id) {
      return { outcome: SESSION_SEND_OUTCOME.RETIRED } as const;
    }

    const recorded = Option.isSome(found) ? found.value.runner : undefined;
    const frozen = Option.isSome(found) ? found.value.frozen : undefined;
    const wakesForTurn = frozen !== undefined && (yield* turnRunningIn(agent.conversationId));

    const waitsForFiles =
      sent.files.length > 0 &&
      (recorded !== undefined ||
        Option.exists(
          yield* readAgentRouting(ctx.userId, agent.id),
          (routing) => routing.runnerTokenHash !== null,
        ));

    if (
      (recorded !== undefined && onAnotherMode(recorded.mark, agent)) ||
      waitsForFiles ||
      wakesForTurn
    ) {
      return yield* holdingRunner(
        agent.id,
        sendHolding(ctx, sessionId, message, layout, sent, handsOn),
        CODER.RUNNER_LEASE.SEND_WAIT,
      );
    }

    const ahead = yield* ctx.harness.ahead(agent);

    const from =
      recorded === undefined
        ? yield* queuedSessionOf(ctx, agent, layout, Option.isSome(found) || unreached)
        : undefined;

    const opened = yield* openedLine(
      ctx,
      agent,
      sessionId,
      sent,
      from !== undefined && from.resume === undefined,
      from?.replay === true,
    );

    const carried = { files: sent.files, handed: opened.handed };
    const reader = recorded ?? frozen;
    yield* reader === undefined
      ? queued(ctx, agent, ANY_LAUNCH, [opened.line], carried)
      : queued(ctx, agent, reader.mark.firstSequence, [...ahead.lines, opened.line], carried);

    return {
      outcome: SESSION_SEND_OUTCOME.ACCEPTED,
      sessionId,
      deliveryId: sent.line.uuid,
    } as const;
  });

export const sendToSession = (ctx: RunnerContext, sessionId: string, message: SessionMessage) =>
  Effect.gen(function* () {
    const agent = yield* agentForTurn(ctx, message.conversationId);

    return yield* sentTo(ctx, agent, sessionId, message).pipe(
      Effect.catch(failed(ctx, "send")),
      Effect.annotateLogs(agentLogIds(agent, sessionId)),
    );
  }).pipe(
    Effect.catch(failed(ctx, "send")),
    Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId }, sessionId)),
    withCallerServices(ctx),
  );

export const retrySend = (
  ctx: RunnerContext,
  sessionId: string,
  message: SessionMessage,
  replayed = false,
) =>
  Effect.gen(function* () {
    const agent = yield* agentForTurn(ctx, message.conversationId);
    const layout = yield* ctx.machine.layout(agent);
    const first = messageLine(ctx, message, layout);
    const sent = { ...first, line: { ...first.line, resent: true } };

    const lineFreed = replayed
      ? discardRunnerLine(yield* memberDb(ctx.userId), agent.id, sent.line.uuid)
      : requeueRunnerLine(ctx.userId, agent.id, sent.line.uuid);

    return yield* holdingRunner(
      agent.id,
      Effect.andThen(
        layout.linesRead ? lineFreed : Effect.void,
        sendHolding(ctx, sessionId, message, layout, sent, false, true, replayed),
      ),
      CODER.RUNNER_LEASE.SEND_WAIT,
    ).pipe(Effect.catch(failed(ctx, "retry")), Effect.annotateLogs(agentLogIds(agent, sessionId)));
  }).pipe(
    Effect.catch(failed(ctx, "retry")),
    Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId }, sessionId)),
    withCallerServices(ctx),
  );
