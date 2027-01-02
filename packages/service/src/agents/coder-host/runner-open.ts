import { randomUUID } from "node:crypto";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import type { Agent } from "@repo/database/models/agent-store";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import { ANY_LAUNCH } from "@repo/database/models/runner-line-store";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { failureKind } from "@repo/runtime/effect";
import { isStartLimited } from "@repo/sandbox";
import { Clock, Effect, Option } from "effect";
import {
  MACHINE_UP,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { agentFailureSaid, agentLogIds, keptFailureWords } from "./agent-log.js";
import { CODER } from "./bounds.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { openedPlace } from "./runner-boot.js";
import { agentForTurn, agentOf, type RunnerContext } from "./runner-context.js";
import {
  bootFailureOf,
  bootRetriedByItself,
  FAILED_STATUS,
  failed,
  failureWords,
  imageDownloading,
  namedOutcome,
} from "./runner-failure.js";
import { holdingRunner } from "./runner-lease.js";
import { queued } from "./runner-lines.js";
import { messageLine } from "./runner-message.js";
import { openedLine } from "./runner-opening.js";
import { movedSinceSession } from "./runner-resume.js";
import { sentTo } from "./runner-send.js";

const MINTED_AT_DIGITS = 12;

function sessionIdOf(prefix: string, mintedAt: number): string {
  return `${prefix}${mintedAt.toString(16).padStart(MINTED_AT_DIGITS, "0")}-${randomUUID()}`;
}

const recordClaimed = (agent: Agent, sessionId: string) =>
  Effect.gen(function* () {
    const target = { userId: agent.userId, conversationId: agent.conversationId };
    const now = yield* Clock.currentTimeMillis;

    if (yield* claimRuntimeSession(target, sessionId, new Date(now))) return sessionId;

    return yield* recordedRuntimeSession(target);
  });

const deferredTo = (
  ctx: RunnerContext,
  agent: Agent,
  recorded: string | undefined,
  message: SessionMessage,
) =>
  Effect.gen(function* () {
    yield* Effect.logInfo("a native session found its record held by a later session");

    const unavailable = {
      outcome: SESSION_SEND_OUTCOME.FAILED,
      status: FAILED_STATUS.UNAVAILABLE,
    } as const;

    if (recorded === undefined) return unavailable;
    const sent = yield* sentTo(ctx, agent, recorded, message);

    return sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED
      ? ({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: recorded } as const)
      : unavailable;
  });

export const openSession = (ctx: RunnerContext, message: SessionMessage) =>
  Effect.gen(function* () {
    const agent = yield* agentForTurn(ctx, message.conversationId);

    const sessionId = sessionIdOf(
      NATIVE_SESSION_PREFIX[ctx.harness.harness],
      yield* Clock.currentTimeMillis,
    );

    return yield* Effect.gen(function* () {
      const layout = yield* ctx.machine.layout(agent);
      const credential = yield* ctx.harness.launch(agent, layout);
      const recorded = yield* recordClaimed(agent, sessionId);

      if (recorded !== sessionId) return yield* deferredTo(ctx, agent, recorded, message);
      const first = messageLine(ctx, message, layout);

      if (layout.linesRead) {
        const replayed = yield* movedSinceSession(ctx, agent);
        const opened = yield* openedLine(ctx, agent, sessionId, first, true, replayed);
        yield* queued(ctx, agent, ANY_LAUNCH, [opened.line], {
          files: first.files,
          handed: opened.handed,
        });
      } else {
        yield* holdingRunner(
          agent.id,
          openedPlace(ctx, agent, sessionId, layout, first, credential),
          CODER.RUNNER_LEASE.SEND_WAIT,
        );
      }

      return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId } as const;
    }).pipe(Effect.catch(failed(ctx, "open")), Effect.annotateLogs(agentLogIds(agent, sessionId)));
  }).pipe(
    Effect.catch(failed(ctx, "open")),
    Effect.annotateLogs(agentLogIds({ conversationId: message.conversationId })),
    Effect.provideContext(ctx.services),
  );

export const bootSession = (ctx: RunnerContext, conversationId: string, attempt: number) =>
  Effect.gen(function* () {
    const agent = yield* agentOf(ctx, conversationId);

    const sessionId = sessionIdOf(
      NATIVE_SESSION_PREFIX[ctx.harness.harness],
      yield* Clock.currentTimeMillis,
    );

    return yield* Effect.gen(function* () {
      const layout = yield* ctx.machine.layout(agent);
      const credential = yield* ctx.harness.launch(agent, layout);
      const recorded = yield* recordClaimed(agent, sessionId);

      if (recorded !== sessionId) {
        return {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          status: FAILED_STATUS.UNAVAILABLE,
        } as const;
      }

      const up = holdingRunner(
        agent.id,
        Effect.gen(function* () {
          const boot = Option.getOrUndefined(yield* agentBootOf(agent.id));

          if (boot?.phase === BOOT_PHASE.READY) return MACHINE_UP.BOOT_ENDED;
          yield* openedPlace(ctx, agent, sessionId, layout, undefined, credential);

          return layout.linesRead ? MACHINE_UP.READY : MACHINE_UP.AWAITS_HOST;
        }),
        CODER.RUNNER_LEASE.SEND_WAIT,
      ).pipe(
        Effect.catchIf(imageDownloading, () => Effect.succeed(MACHINE_UP.AWAITS_IMAGE)),
        Effect.catchIf(isStartLimited, (failure) => {
          const said = `A ${HARNESS_SPEC[ctx.harness.harness].name} boot waits for a sandbox start: ${keptFailureWords(failure.message)}`;

          return Effect.as(Effect.logWarning(said), {
            retryAfterSeconds: failure.retryAfterSeconds,
            said,
          });
        }),
        Effect.catch((failure) => {
          const bootFailure = bootFailureOf(failure);

          return Effect.as(
            agentFailureSaid(
              `A ${HARNESS_SPEC[ctx.harness.harness].name} boot failed: ${keptFailureWords(failureWords(failure))}`,
              failureKind(failure),
              !namedOutcome(failure) && !bootRetriedByItself({ attempt, failure: bootFailure }),
            ),
            bootFailure,
          );
        }),
        Effect.annotateLogs(agentLogIds(agent, sessionId)),
        Effect.provideContext(ctx.services),
      );

      return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, up } as const;
    }).pipe(Effect.catch(failed(ctx, "boot")), Effect.annotateLogs(agentLogIds(agent, sessionId)));
  }).pipe(
    Effect.catch(failed(ctx, "boot")),
    Effect.annotateLogs(agentLogIds({ conversationId })),
    Effect.provideContext(ctx.services),
  );
