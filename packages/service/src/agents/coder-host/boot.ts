import type { DatabaseServices } from "@repo/database/core/query";
import {
  agentBootAwaitsImage,
  agentBootAwaitsStart,
  agentBootRunnerUp,
  beginAgentBoot,
  failAgentBoot,
  rebootAgent,
  resumeAgentBoot,
} from "@repo/database/models/agent-boot-store";
import type { QueuedLine } from "@repo/database/models/agent-queue-store";
import type { Agent } from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import type { SandboxRegistry } from "@repo/sandbox";
import { DateTime, Effect, Option, Predicate } from "effect";
import type { HttpClient } from "effect/http";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  type AgentSessions,
  MACHINE_UP,
  type MachineBoot,
  type MachineUp,
  SESSION_SEND_OUTCOME,
  type StartLimited,
} from "../sessions/agent-sessions.js";
import { agentFailureSaid, agentLogIds } from "./agent-log.js";
import { queueAtTouch } from "./agent-queue.js";
import { type FailedBoot, reportBootFailureToStarter } from "./boot-failure-report.js";
import { outsideTransaction } from "./outside-transaction.js";
import { bootRetriedByItself, FIRST_BOOT_ATTEMPT } from "./runner-failure.js";
import { type QueueSessions, routedSessions } from "./runtime-sessions.js";

const START_LIMITED = "SandboxStartLimited";

export interface FirstLine {
  readonly id: string;
  readonly sendKey: string;
  readonly text: string;
  readonly attachments: readonly HandedFile[];
  readonly line: QueuedLine;
}

const booted = (
  sessions: AgentSessions,
  agent: Agent,
  attempt: number,
): Effect.Effect<MachineBoot> =>
  sessions.boot(agent.conversationId, attempt).pipe(Effect.annotateLogs(agentLogIds(agent)));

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

const retriedOrReported = (agent: Agent, boot: FailedBoot, sessionsFor: QueueSessions) =>
  Effect.gen(function* () {
    if (bootRetriedByItself(boot)) {
      const rebooted = yield* rebootAgent(agent.id, yield* DateTime.nowAsDate);

      if (Option.isNone(rebooted)) return;
      yield* Effect.logInfo("an agent's failed first launch was retried by itself").pipe(
        Effect.annotateLogs({ failure: boot.failure, attempt: rebooted.value.attempt }),
      );

      return yield* machineBootedUnder(agent, rebooted.value.attempt, sessionsFor);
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

    if (Option.isNone(failed)) return false;
    yield* bootFailureReported(agent, { attempt, failure }, sessionsFor);

    return true;
  });

const startAwaited = (
  agent: Agent,
  { retryAfterSeconds, said }: StartLimited,
  attempt: number,
  sessionsFor: QueueSessions,
) =>
  Effect.gen(function* () {
    const startAt = DateTime.add(yield* DateTime.now, { seconds: retryAfterSeconds });

    if (yield* agentBootAwaitsStart({ agentId: agent.id, attempt }, DateTime.toDate(startAt)))
      return;

    if (yield* bootFailed(agent, BOOT_FAILURE.SANDBOX_REFUSED, attempt, sessionsFor)) {
      yield* agentFailureSaid(said, START_LIMITED, true);
    }
  });

const machineCameUp = (
  agent: Agent,
  up: Effect.Effect<BootFailure | MachineUp | StartLimited>,
  attempt: number,
  sessionsFor: QueueSessions,
) =>
  afterResponse(
    "an agent's first launch's machine",
    Effect.gen(function* () {
      const came = yield* up;

      if (!Predicate.isString(came)) return yield* startAwaited(agent, came, attempt, sessionsFor);

      if (came === MACHINE_UP.AWAITS_HOST || came === MACHINE_UP.BOOT_ENDED) return;

      if (came === MACHINE_UP.AWAITS_IMAGE) {
        return yield* agentBootAwaitsImage(agent.id, yield* DateTime.nowAsDate, attempt);
      }

      if (came !== MACHINE_UP.READY) return yield* bootFailed(agent, came, attempt, sessionsFor);
      yield* bootBecameReady(agent, attempt, sessionsFor);
    }).pipe(Effect.annotateLogs(agentLogIds(agent))),
  );

const machineBootedUnder = (agent: Agent, attempt: number, sessionsFor: QueueSessions) =>
  Effect.gen(function* () {
    const boot = yield* booted(yield* sessionsFor(agent.userId), agent, attempt);

    if (boot.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
      yield* hostedStoreOrUnavailable(
        bootFailed(agent, BOOT_FAILURE.MACHINE_UNAVAILABLE, attempt, sessionsFor),
      );

      return;
    }

    yield* claimedFor(agent, boot.sessionId);
    yield* machineCameUp(agent, boot.up, attempt, sessionsFor);
  });

export const bootAskedAgain = (
  agent: Agent,
  attempt: number,
  sessionsFor: QueueSessions = routedSessions,
) =>
  Effect.gen(function* () {
    const resumed = yield* resumeAgentBoot(agent.id, yield* DateTime.nowAsDate, attempt);

    if (Option.isNone(resumed)) return false;
    const reach = yield* Effect.context<HttpClient.HttpClient | SandboxRegistry>();

    yield* afterResponse(
      "a boot that waited for its image or a sandbox start",
      outsideTransaction(
        machineBootedUnder(agent, attempt, sessionsFor).pipe(
          Effect.annotateLogs(agentLogIds(agent)),
          Effect.provideContext(reach),
        ),
      ),
    );

    return true;
  });

export const startBoot = Effect.fn("web/startBoot")(function* (
  sessions: AgentSessions,
  agent: Agent,
  first: FirstLine,
) {
  yield* hostedStoreOrUnavailable(
    beginAgentBoot(agent.id, agent.createdAt, { userId: agent.userId, ...first }),
  );
  const boot = yield* booted(sessions, agent, FIRST_BOOT_ATTEMPT);

  if (boot.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return boot;
  yield* claimedFor(agent, boot.sessionId);
  yield* machineCameUp(agent, boot.up, FIRST_BOOT_ATTEMPT, () => Effect.succeed(sessions));

  return { outcome: boot.outcome, sessionId: boot.sessionId } as const;
});

export const retryBoot = Effect.fn("web/retryBoot")(function* (agent: Agent) {
  const rebooted = yield* hostedStoreOrUnavailable(
    rebootAgent(agent.id, yield* DateTime.nowAsDate),
  );

  if (Option.isNone(rebooted)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  yield* machineBootedUnder(agent, rebooted.value.attempt, routedSessions);
});
