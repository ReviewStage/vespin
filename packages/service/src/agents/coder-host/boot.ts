import {
  agentBootBuilding,
  agentBootBuilt,
  agentBootRunnerUp,
  beginAgentBoot,
  failAgentBoot,
  rebootAgent,
} from "@repo/database/models/agent-boot-store";
import type { QueuedLine } from "@repo/database/models/agent-queue-store";
import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { workspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import { AGENT_KIND, AGENT_MACHINE, type AgentAttachment } from "@repo/features/agent-wire";
import { DateTime, Effect, Layer, Option } from "effect";
import { GitHubApp } from "../../github/github-app.js";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { controlsAgent } from "../agent-reach.js";
import {
  type AgentSessions,
  describeUnreachable,
  MACHINE_UP,
  type MachineBoot,
  type MachineUp,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import {
  WorkspaceDriveFills,
  workspaceDriveWanted,
  workspaceFolderOf,
} from "../workspace-drive.js";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { workspaceDriveBuildPublished } from "../workspace-drive-builds.js";
import { agentFailureSaid, agentLogIds } from "./agent-log.js";
import { queueAtTouch } from "./agent-queue.js";
import { ManagerDriveFill } from "./manager-drive-fill.js";
import { type QueueSessions, routedSessions } from "./runtime-sessions.js";

const FIRST_ATTEMPT = 1;

export interface FirstLine {
  readonly id: string;
  readonly sendKey: string;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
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

const bootFailed = (agent: Agent, failure: BootFailure, attempt: number) =>
  Effect.gen(function* () {
    yield* failAgentBoot(agent.id, failure, yield* DateTime.nowAsDate, attempt);
    yield* Effect.logWarning(`an agent's first launch failed to boot: ${failure}`);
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

      if (came !== MACHINE_UP.READY) return yield* bootFailed(agent, came, attempt);
      yield* bootBecameReady(agent, attempt, sessionsFor);
    }).pipe(Effect.annotateLogs(agentLogIds(agent))),
  );

const machineBootedUnder = (agent: Agent, attempt: number, sessionsFor: QueueSessions) =>
  Effect.gen(function* () {
    const boot = yield* booted(yield* sessionsFor(agent.userId), agent);

    if (boot === undefined || boot.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
      yield* hostedStoreOrUnavailable(bootFailed(agent, BOOT_FAILURE.MACHINE_UNAVAILABLE, attempt));

      return;
    }

    yield* claimedFor(agent, boot.sessionId);
    yield* machineCameUp(agent, boot.up, attempt, sessionsFor);
  });

const managerMissesAny = (agent: Agent, held: readonly string[]) =>
  workspaceDriveWanted(agent.organizationId).pipe(
    Effect.map((wanted) => wanted.some((folder) => !held.includes(folder))),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a Manager's workspace repositories were not read: ${failure._tag}`),
        false,
      ),
    ),
  );

const forksDriveFor = (agent: Agent) =>
  Effect.gen(function* () {
    if ((agent.machine ?? AGENT_MACHINE.VERCEL) !== AGENT_MACHINE.VERCEL) return false;

    if (agent.startedFrom?.sandbox !== undefined) return false;

    return Option.isSome(yield* Effect.serviceOption(WorkspaceDriveFills));
  });

const waitsForDrive = (agent: Agent) =>
  Effect.gen(function* () {
    if (!hasRepository(agent) || !(yield* forksDriveFor(agent))) return false;
    const held = yield* hostedStoreOrUnavailable(workspaceDriveRepositories(agent.organizationId));

    return !held.includes(workspaceFolderOf(agent.repository));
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

  if (yield* waitsForDrive(agent)) {
    const building = yield* hostedStoreOrUnavailable(
      agentBootBuilding(agent.id, yield* DateTime.nowAsDate, FIRST_ATTEMPT),
    );

    if (Option.isSome(building)) yield* workspaceDriveBuildPublished(agent.organizationId);

    return { outcome: boot.outcome, sessionId: boot.sessionId } as const;
  }

  yield* machineCameUp(agent, boot.up, FIRST_ATTEMPT, () => Effect.succeed(sessions));

  return { outcome: boot.outcome, sessionId: boot.sessionId } as const;
});

const managerDriveFilled = Effect.fn("web/managerDriveFilled")(function* (agent: Agent) {
  if (agent.kind !== AGENT_KIND.MANAGER || hasRepository(agent)) return;
  const app = yield* Effect.serviceOption(GitHubApp);

  if (Option.isNone(app)) return;
  yield* afterResponse(
    "a Manager's workspace drive fill",
    Effect.gen(function* () {
      if (!(yield* forksDriveFor(agent))) return;
      const held = yield* workspaceDriveRepositories(agent.organizationId);

      if (yield* managerMissesAny(agent, held)) {
        yield* workspaceDriveBuildPublished(agent.organizationId, { everyRepository: true });
      }
    }).pipe(Effect.provideService(GitHubApp, app.value)),
  );
});

export const managerDriveFillLayer = Layer.succeed(ManagerDriveFill, {
  filled: managerDriveFilled,
});

export const retryBoot = Effect.fn("web/retryBoot")(function* (userId: string, agent: Agent) {
  if (!controlsAgent(userId, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

  const rebooted = yield* hostedStoreOrUnavailable(
    rebootAgent(agent.id, yield* DateTime.nowAsDate),
  );

  if (Option.isNone(rebooted)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  yield* machineBootedUnder(agent, rebooted.value.attempt, routedSessions);
});

export const builtBootResumed = Effect.fn("web/builtBootResumed")(function* (
  agent: Agent,
  attempt: number,
  sessionsFor: QueueSessions = routedSessions,
) {
  const moved = yield* hostedStoreOrUnavailable(
    agentBootBuilt(agent.id, yield* DateTime.nowAsDate, attempt),
  );

  if (Option.isNone(moved)) return;
  yield* machineBootedUnder(agent, attempt, sessionsFor);
});
