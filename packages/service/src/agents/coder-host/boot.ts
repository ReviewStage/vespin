import type { DatabaseServices } from "@repo/database/core/query";
import {
  agentBootRunnerUp,
  beginAgentBoot,
  failAgentBoot,
  rebootAgent,
} from "@repo/database/models/agent-boot-store";
import type { QueuedLine } from "@repo/database/models/agent-queue-store";
import type { Agent } from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import type { SandboxRegistry } from "@repo/sandbox";
import { DateTime, Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  type AgentSessions,
  describeUnreachable,
  MACHINE_UP,
  type MachineBoot,
  type MachineUp,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { agentFailureSaid, agentLogIds } from "./agent-log.js";
import { queueAtTouch } from "./agent-queue.js";
import { type FailedBoot, reportBootFailureToStarter } from "./boot-failure-report.js";
import { outsideTransaction } from "./outside-transaction.js";
import { type QueueSessions, routedSessions } from "./runtime-sessions.js";

const FIRST_ATTEMPT = 1;

export interface FirstLine {
  readonly id: string;
  readonly sendKey: string;
  readonly text: string;
  readonly attachments: readonly HandedFile[];
  readonly line: QueuedLine;
}

const booted = (sessions: AgentSessions, agent: Agent): Effect.Effect<MachineBoot | undefined> =>
  sessions.boot(agent.conversationId).pipe(
    Effect.catchTag("SessionUnreachable", (failure) =>
      Effect.as(
        agentFailureSaid(
          `the agent's runtime could not be reached to boot its machine: ${describeUnreachable(failure)}`,
          failure._tag,
          true,
        ),
        undefined,
      ),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );

const claimedFor = (agent: Agent, sessionId: string) =>
  Effect.flatMap(DateTime.nowAsDate, (now) =>
    hostedStoreOrUnavailable(
      claimRuntimeSession(
        { userId: agent.userId, conversationId: agent.conversationId },
        sessionId,
        now,
      ),
    ),
  );

export const bootBecameReady = Effect.fn("web/bootBecameReady")(function* (
  agent: Agent,
  attempt: number,
  sessionsFor: QueueSessions = routedSessions,
) {
  const moved = yield* agentBootRunnerUp(agent.id, yield* DateTime.nowAsDate, attempt);

  if (Option.isNone(moved)) return;
  yield* queueAtTouch(sessionsFor, agent);
});

const RETRIED_BOOT_FAILURES: ReadonlySet<BootFailure> = new Set([
  BOOT_FAILURE.MACHINE_UNAVAILABLE,
  BOOT_FAILURE.NO_RESPONSE,
]);

const retriedOrReported = (agent: Agent, boot: FailedBoot, sessionsFor: QueueSessions) =>
  Effect.gen(function* () {
    if (boot.attempt === FIRST_ATTEMPT && RETRIED_BOOT_FAILURES.has(boot.failure)) {
      const rebooted = yield* rebootAgent(agent.id, yield* DateTime.nowAsDate);

      if (Option.isSome(rebooted)) {
        yield* Effect.logInfo("an agent's failed first launch was retried by itself").pipe(
          Effect.annotateLogs({ failure: boot.failure, attempt: rebooted.value.attempt }),
        );

        return yield* machineBootedUnder(agent, rebooted.value.attempt, sessionsFor);
      }
    }

    yield* reportBootFailureToStarter(sessionsFor, agent, boot);
  }).pipe(Effect.annotateLogs(agentLogIds(agent)));

export const bootFailureReported = (
  agent: Agent,
  boot: FailedBoot,
  sessionsFor: QueueSessions = routedSessions,
): Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | SandboxRegistry> =>
  Effect.flatMap(Effect.context<HttpClient.HttpClient | SandboxRegistry>(), (reach) =>
    afterResponse(
      "a started agent's boot failure",
      outsideTransaction(
        retriedOrReported(agent, boot, sessionsFor).pipe(Effect.provideContext(reach)),
      ),
    ),
  );

const bootFailed = (
  agent: Agent,
  failure: BootFailure,
  attempt: number,
  sessionsFor: QueueSessions,
) =>
  Effect.gen(function* () {
    const failed = yield* failAgentBoot(agent.id, failure, yield* DateTime.nowAsDate, attempt);
    yield* Effect.logWarning(`an agent's first launch failed to boot: ${failure}`);

    if (Option.isSome(failed)) yield* bootFailureReported(agent, { attempt, failure }, sessionsFor);
  });

const machineCameUp = (
  agent: Agent,
  up: Effect.Effect<BootFailure | MachineUp>,
  attempt: number,
  sessionsFor: QueueSessions,
) =>
  afterResponse(
    "an agent's first launch's machine",
    Effect.gen(function* () {
      const came = yield* up;

      if (came === MACHINE_UP.AWAITS_HOST) return;

      if (came !== MACHINE_UP.READY) return yield* bootFailed(agent, came, attempt, sessionsFor);
      yield* bootBecameReady(agent, attempt, sessionsFor);
    }).pipe(Effect.annotateLogs(agentLogIds(agent))),
  );

const machineBootedUnder = (agent: Agent, attempt: number, sessionsFor: QueueSessions) =>
  Effect.gen(function* () {
    const boot = yield* booted(yield* sessionsFor(agent.userId), agent);

    if (boot === undefined || boot.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
      yield* hostedStoreOrUnavailable(
        bootFailed(agent, BOOT_FAILURE.MACHINE_UNAVAILABLE, attempt, sessionsFor),
      );

      return;
    }

    yield* claimedFor(agent, boot.sessionId);
    yield* machineCameUp(agent, boot.up, attempt, sessionsFor);
  });

export const startBoot = Effect.fn("web/startBoot")(function* (
  sessions: AgentSessions,
  agent: Agent,
  first: FirstLine,
) {
  yield* hostedStoreOrUnavailable(
    beginAgentBoot(agent.id, agent.createdAt, { userId: agent.userId, ...first }),
  );
  const boot = yield* booted(sessions, agent);

  if (boot === undefined || boot.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return boot;
  yield* claimedFor(agent, boot.sessionId);
  yield* machineCameUp(agent, boot.up, FIRST_ATTEMPT, () => Effect.succeed(sessions));

  return { outcome: boot.outcome, sessionId: boot.sessionId } as const;
});

export const retryBoot = Effect.fn("web/retryBoot")(function* (agent: Agent) {
  const rebooted = yield* hostedStoreOrUnavailable(
    rebootAgent(agent.id, yield* DateTime.nowAsDate),
  );

  if (Option.isNone(rebooted)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  yield* machineBootedUnder(agent, rebooted.value.attempt, routedSessions);
});
