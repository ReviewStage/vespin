import { INPUT_LINE, type InputLine, type RunnerEnd } from "@repo/agent-runner/protocol";
import { isFork, retireIdleFork } from "@repo/database/models/agent-forks";
import {
  forgetAgentRunnerRecord,
  readAgentRunnerRecord,
} from "@repo/database/models/agent-runner-record";
import {
  agentSandboxBeatsOf,
  agentSandboxHeld,
  agentSandboxHolds,
  WORK_BEATS,
} from "@repo/database/models/agent-sandbox-holds";
import { agentSandboxRelease } from "@repo/database/models/agent-sandboxes";
import {
  latestTurnOf,
  RUNNING_TURN_STATUSES,
  readAgent,
  readNativeRunStanding,
  restoreAgentRunnerToken,
  runnerLaunchOf,
} from "@repo/database/models/agent-store";
import { deviceAgentAwaitsUpdate } from "@repo/database/models/device-agent-store";
import { turnTookMemberLine } from "@repo/database/models/from-message";
import {
  IDLE_RUNNER_TOKEN,
  RUNNER_RETIRE_HOLD,
  retireIdleRunner,
  runnerLineWaitingSince,
} from "@repo/database/models/runner-line-store";
import { hasOpenTurn, hasTurnAtWork } from "@repo/database/models/turn-state";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_SANDBOX_BEAT_KIND,
  type AgentSandboxBeatKind,
} from "@repo/database/schemas/agent-sandbox";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import { SANDBOX_LEASE_TTL, Sandbox } from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Clock, Duration, Effect, Exit, Option, Schedule } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { logStoreFailure, logStoreFailureAmong } from "../../http/store-failure.js";
import {
  agentSandboxOf,
  recordedSandboxName,
  recordedSessionSandboxPaused,
} from "../agent-sandbox-open.js";
import { AgentMachine, type MachineLifecycle, RUNNER_RECORD } from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import { hasEnded } from "../machine/sandbox-state.js";
import { onSessionSandbox, sessionPlacedSandbox } from "../sandbox-placement.js";
import { agentSandboxUsed, recordedSandboxStopped } from "../sandbox-use.js";
import { releasedAtNextSweep } from "../session-sandboxes.js";
import { CODER } from "./bounds.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { answerApproval, retuneRunner } from "./runner-answer.js";
import type { RunnerContext, RunnerServices, RunnerSessionsOptions } from "./runner-context.js";
import { deliverTurn, warmRunner } from "./runner-delivery.js";
import { holdingRunner } from "./runner-lease.js";
import { deliveredTo } from "./runner-lines.js";
import { bootSession, openSession } from "./runner-open.js";
import { foundAwake, recordOf } from "./runner-place.js";
import { retrySend, sendToSession } from "./runner-send.js";
import { cancelTurn, haltRunner, resetSession } from "./runner-stop.js";
import type { NativeSessions } from "./runtime-sessions.js";
import type { SandboxResized } from "./turn-context.js";
import { readNativeTurnHanded, recordNativeTurnHanded } from "./turn-message.js";

export type {
  HarnessAhead,
  HarnessLaunch,
  LaunchConfig,
  LaunchInstructions,
  PaidLaunch,
  RunnerServices,
  RunnerSessionsOptions,
} from "./runner-context.js";

export { runnerContent } from "./runner-message.js";

export const runnerSessions = (
  harness: LaunchAdapter,
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions, never, RunnerServices> =>
  Effect.gen(function* () {
    const ctx: RunnerContext = {
      harness,
      options,
      machine: yield* AgentMachine,
      userId: options.userId,
      services: yield* Effect.context<RunnerServices>(),
    };

    const sessions: NativeSessions = {
      open: (message) => openSession(ctx, message),
      boot: (conversationId, attempt) => bootSession(ctx, conversationId, attempt),
      send: (sessionId, message) => sendToSession(ctx, sessionId, message),
      retry: (sessionId, message, replayed) => retrySend(ctx, sessionId, message, replayed),
      cancel: (sessionId, turnId) => cancelTurn(ctx, sessionId, turnId),
      reset: (sessionId) => resetSession(ctx, sessionId),
      halt: (sessionId, conversationId, bearer) =>
        haltRunner(ctx, sessionId, conversationId, bearer),
      deliverTurn: (sessionId, conversationId) => deliverTurn(ctx, sessionId, conversationId),
      warm: (sessionId, conversationId) => warmRunner(ctx, sessionId, conversationId),
      answer: (sessionId, conversationId, line) =>
        answerApproval(ctx, sessionId, conversationId, line),
      retune: (sessionId, conversationId) => retuneRunner(ctx, sessionId, conversationId),
    };

    return sessions;
  });

export interface RunnerEnding {
  readonly target: ConversationTarget;
  readonly sessionId: string;
  readonly sequence: number;
  readonly reason?: RunnerEnd | undefined;
  readonly launch: number;
}

const runnerMayBeAtWork = (agentId: string) =>
  Effect.gen(function* () {
    const standing = yield* readNativeRunStanding(agentId);

    if (Option.isNone(standing)) return false;

    if (!standing.value.ended) return true;

    return yield* hasOpenTurn(standing.value.conversationId);
  });

const turnCameToWork = (agentId: string) =>
  Effect.flatMap(readNativeRunStanding(agentId), (standing) =>
    Option.isNone(standing) ? Effect.succeed(false) : hasTurnAtWork(standing.value.conversationId),
  );

interface WarmRunner {
  readonly sessionId: string;
  readonly userId: string;
  readonly agentId: string;
  readonly running: string;
}

const retiredHolding = (machine: MachineLifecycle, retiring: WarmRunner) =>
  Effect.gen(function* () {
    if (yield* runnerMayBeAtWork(retiring.agentId)) return false;
    const found = yield* machine.findPlace(retiring.userId, retiring.sessionId);

    if (Option.isNone(found)) return false;
    const live = found.value.runner;

    if (live === undefined || live.handle.running !== retiring.running) return false;
    const retire: InputLine = { type: INPUT_LINE.RETIRE };
    yield* deliveredTo(machine, retiring.userId, retiring.agentId, live, [retire]);
    const { launch } = found.value;
    yield* machine.recordRunner(
      recordOf(found.value, retiring.userId, found.value.agentId ?? retiring.agentId),
      launch === undefined
        ? { kind: RUNNER_RECORD.NONE }
        : { kind: RUNNER_RECORD.LAUNCHED, mark: launch },
    );

    return true;
  });

const retireWarmRunner = Effect.fn("web/retireWarmRunner")(function* (retiring: WarmRunner) {
  const machine = yield* deploymentLifecycle;

  return yield* holdingRunner(retiring.agentId, retiredHolding(machine, retiring));
});

export interface UnheldSandbox {
  readonly userId: string;
  readonly agentId: string;
  readonly sessionId: string;
}

const STOP_HELD_BY = {
  ...AGENT_SANDBOX_BEAT_KIND,
  ...RUNNER_RETIRE_HOLD,
} as const;

type StopHeldBy = (typeof STOP_HELD_BY)[keyof typeof STOP_HELD_BY];

const stopDeclined = (sandboxName: string, heldBy: readonly StopHeldBy[]) =>
  Effect.logInfo(`a sandbox stop was declined: held by ${heldBy.join(", ")}`).pipe(
    Effect.annotateLogs({ sandbox: sandboxName }),
  );

const runnerRetiredIfIdle = (
  userId: string,
  agentId: string,
  token: (typeof IDLE_RUNNER_TOKEN)[keyof typeof IDLE_RUNNER_TOKEN],
  declined: (heldBy: readonly StopHeldBy[]) => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    const retirement = yield* retireIdleRunner(userId, agentId, token);

    if (!retirement.retired) {
      yield* declined([retirement.heldBy]);

      return Option.none<string | null>();
    }

    return Option.some(retirement.bearer);
  });

const putAwayHoldLogged = (sandboxName: string, now: Date, held: boolean) =>
  agentSandboxBeatsOf(sandboxName).pipe(
    Effect.flatMap((stored) => {
      const beatAgesMs: Partial<Record<AgentSandboxBeatKind, number>> = {};

      for (const each of stored) {
        const age = now.getTime() - each.beatAt.getTime();
        beatAgesMs[each.kind] = Math.min(beatAgesMs[each.kind] ?? age, age);
      }

      const ages = Object.entries(beatAgesMs)
        .map(([kind, age]) => `${kind} ${age} ms`)
        .join(", ");

      return Effect.logInfo(
        `a put-away's beats ${held ? "hold its sandbox up" : "hold nothing"}: newest beats ${ages || "none"}`,
      ).pipe(Effect.annotateLogs({ sandboxName, held, beatAgesMs }));
    }),
    Effect.catch((failure) =>
      Effect.logWarning(`a put-away's beats were not read: ${failure._tag}`),
    ),
  );

const keptForChat = (machine: MachineLifecycle, unheld: UnheldSandbox, sandboxName: string) =>
  Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);

    if (!(yield* agentSandboxHeld(sandboxName, now, [AGENT_SANDBOX_BEAT_KIND.CHAT]))) return false;
    const after = yield* machine.findPlace(unheld.userId, unheld.sessionId);

    return (
      Option.isSome(after) && after.value.name === sandboxName && after.value.running !== undefined
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `a put-away sandbox's chat hold was not read, so it is not recorded as put away: ${failureKind(failure)}`,
        ).pipe(Effect.annotateLogs({ sandboxName })),
        true,
      ),
    ),
  );

const retiredIfIdleFork = (unheld: UnheldSandbox) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const quietSince = new Date(now - Duration.toMillis(CODER.FORK_QUIET));

    if (yield* retireIdleFork(unheld, quietSince)) yield* releasedAtNextSweep(unheld.agentId, now);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.ignore,
    Effect.withSpan("web/retiredIfIdleFork"),
  );

const stoppedHolding = (
  machine: MachineLifecycle,
  unheld: UnheldSandbox,
  beats?: readonly AgentSandboxBeatKind[],
  claimedSandboxName?: string,
) =>
  Effect.gen(function* () {
    const { userId, agentId, sessionId } = unheld;
    const found = yield* machine.findPlace(userId, sessionId);

    if (Option.isNone(found)) {
      if (claimedSandboxName !== undefined) {
        yield* recordedSessionSandboxPaused(sessionId, claimedSandboxName);
      }

      return false;
    }

    if (found.value.machine !== AGENT_MACHINE.VERCEL) return false;
    const { running, launch, runner } = found.value;

    if (running === undefined) {
      if (found.value.ended) {
        yield* recordedSessionSandboxPaused(sessionId, found.value.name);
      }

      return false;
    }

    const sandboxName = found.value.name;
    const recorded = yield* recordedSandboxName(sessionId);
    const now = new Date(yield* Clock.currentTimeMillis);

    const onHostVm = found.value.sandboxProvider === SANDBOX_PROVIDER.HOST;
    const holding = beats ?? (onHostVm ? undefined : WORK_BEATS);
    const freezes = runner !== undefined && found.value.pauseKeepsRunner === true;

    for (const held of new Set([sandboxName, recorded ?? sandboxName])) {
      const holds = yield* agentSandboxHeld(held, now, holding);
      yield* putAwayHoldLogged(held, now, holds);

      if (holds) {
        if (onHostVm) {
          yield* stopDeclined(sandboxName, yield* agentSandboxHolds(held, now, holding));
        }

        return false;
      }
    }

    const place = recordOf(found.value, userId, agentId);

    const stopped = yield* Effect.uninterruptibleMask((interruptible) =>
      Effect.gen(function* () {
        const retired = yield* runnerRetiredIfIdle(
          userId,
          agentId,
          freezes ? IDLE_RUNNER_TOKEN.KEPT : IDLE_RUNNER_TOKEN.CLEARED,
          (heldBy) => stopDeclined(sandboxName, heldBy),
        );

        if (Option.isNone(retired)) return false;
        const bearer = retired.value;

        if (freezes) {
          yield* interruptible(machine.stop(running));

          if (!(yield* turnCameToWork(agentId))) return true;

          yield* foundAwake(machine, userId, sessionId);

          return false;
        }

        const runnerRestored = Effect.andThen(
          runner === undefined
            ? Effect.void
            : machine
                .recordRunner(place, { kind: RUNNER_RECORD.RUNNING, runner })
                .pipe(Effect.tapError(logStoreFailureAmong), Effect.ignore),
          bearer === null
            ? Effect.void
            : restoreAgentRunnerToken(userId, agentId, bearer).pipe(
                Effect.tapError(logStoreFailure),
                Effect.ignore,
              ),
        );

        const killed = onHostVm ? undefined : runner;

        yield* interruptible(
          Effect.andThen(
            machine.recordRunner(
              place,
              launch === undefined
                ? { kind: RUNNER_RECORD.NONE }
                : { kind: RUNNER_RECORD.LAUNCHED, mark: launch },
            ),
            Effect.andThen(
              killed === undefined ? Effect.void : Effect.ignore(machine.kill(killed.handle)),
              machine.stop(running),
            ),
          ),
        ).pipe(Effect.onError(() => (killed === undefined ? runnerRestored : Effect.void)));

        if (!onHostVm || !(yield* keptForChat(machine, unheld, sandboxName))) return true;
        yield* runnerRestored;

        return false;
      }),
    );

    if (!stopped) return false;
    yield* recordedSandboxStopped(sandboxName);
    yield* retiredIfIdleFork(unheld);

    return true;
  });

export const sandboxStoppedIfUnheld = Effect.fn("web/sandboxStoppedIfUnheld")(function* (
  unheld: UnheldSandbox,
) {
  const machine = yield* deploymentLifecycle;

  return yield* holdingRunner(unheld.agentId, stoppedHolding(machine, unheld));
});

export const sandboxPutAwayClaimed = Effect.fn("web/sandboxPutAwayClaimed")(function* (
  unheld: UnheldSandbox & { readonly sandboxName?: string | undefined },
) {
  const machine = yield* deploymentLifecycle;

  return yield* stoppedHolding(machine, unheld, undefined, unheld.sandboxName);
});

export const pausedRunnerRetired = <A, E, R>(
  paused: UnheldSandbox & { readonly sandboxName: string },
  killed: (command: string | undefined) => Effect.Effect<A | undefined, E, R>,
) => {
  const { userId, agentId, sessionId, sandboxName } = paused;

  return Effect.acquireUseRelease(
    runnerRetiredIfIdle(userId, agentId, IDLE_RUNNER_TOKEN.CLEARED, (heldBy) =>
      stopDeclined(sandboxName, heldBy),
    ),
    (retired) =>
      Effect.gen(function* () {
        if (Option.isNone(retired)) return undefined;
        const record = Option.getOrUndefined(yield* readAgentRunnerRecord(userId, sessionId));
        const own = record?.sandboxName === sandboxName ? record : undefined;
        const done = yield* killed(own?.commandId ?? undefined);

        return done === undefined ? undefined : { done, own };
      }),
    (retired, exit) =>
      Option.isNone(retired) ||
      retired.value === null ||
      (Exit.isSuccess(exit) && exit.value !== undefined)
        ? Effect.void
        : restoreAgentRunnerToken(userId, agentId, retired.value).pipe(
            Effect.tapError(logStoreFailure),
            Effect.ignore,
          ),
  ).pipe(
    Effect.tap((retired) =>
      retired?.own === undefined
        ? Effect.void
        : forgetAgentRunnerRecord(userId, sessionId, sandboxName),
    ),
    Effect.map((retired) => retired?.done),
    Effect.withSpan("web/pausedRunnerRetired"),
  );
};

const settledStopped = (sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* agentSandboxOf(yield* sessionPlacedSandbox(sessionId), sessionId);

    return standing !== undefined && hasEnded(standing.state);
  }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(CODER.RESUME_WHILE_ENDING.SPACING),
      times: CODER.RESUME_WHILE_ENDING.TRIES,
      until: (stopped) => stopped,
    }),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `a resized sandbox's state was not read, so it is taken as still up: ${failureKind(failure)}`,
        ).pipe(Effect.annotateLogs({ sessionId })),
        false,
      ),
    ),
  );

export interface ResizedSandbox extends UnheldSandbox {
  readonly conversationId: string;
}

export const sandboxStoppedForSize = Effect.fn("web/sandboxStoppedForSize")(function* (
  resized: ResizedSandbox,
  size: SandboxResized,
) {
  const machine = yield* deploymentLifecycle;

  const target: ConversationTarget = {
    userId: resized.userId,
    conversationId: resized.conversationId,
  };

  return yield* holdingRunner(
    resized.agentId,
    Effect.gen(function* () {
      if (!(yield* stoppedHolding(machine, resized, WORK_BEATS))) return false;

      if (yield* settledStopped(resized.sessionId)) {
        const handed = yield* readNativeTurnHanded(target);
        yield* recordNativeTurnHanded(target, { ...handed, resized: size });
      }

      return true;
    }),
  );
});

export const sandboxLetGo = (sessionId: string) =>
  afterResponse(
    "a sandbox let go",
    Effect.gen(function* () {
      const sandboxName = yield* recordedSandboxName(sessionId);

      if (sandboxName === undefined) return;
      const row = yield* agentSandboxRelease(sandboxName);

      if (Option.isNone(row)) return;
      const { userId, agentId } = row.value;

      if (userId === null) return;
      yield* sandboxStoppedIfUnheld({ userId, agentId, sessionId });
    }),
  );

export const RUNNER_ENDED = {
  LEFT: "left",
  STALE: "stale",
  LINES_WAITING: "lines_waiting",
} as const;

export const runnerEnded = Effect.fn("web/runnerEnded")(function* (ending: RunnerEnding) {
  const machine = yield* deploymentLifecycle;
  const found = yield* machine.findPlace(ending.target.userId, ending.sessionId);

  if (Option.isNone(found)) return RUNNER_ENDED.STALE;
  const { agentId } = found.value;

  if (agentId === undefined) return yield* leftAtEnd(machine, ending);
  const unheld = { userId: ending.target.userId, agentId, sessionId: ending.sessionId };

  return yield* holdingRunner(
    agentId,
    Effect.tap(leftAtEnd(machine, ending), (left) =>
      left === RUNNER_ENDED.LEFT ? stoppedHolding(machine, unheld) : Effect.void,
    ),
  );
});

const keptWarmForMember = Effect.fn("web/keptWarmForMember")(function* (
  target: ConversationTarget,
  sessionId: string,
  agentId: string,
  sandboxName: string,
) {
  const agent = yield* readAgent(target.userId, agentId);

  if (Option.isNone(agent) || agent.value.kind !== AGENT_KIND.MANAGER) return false;

  const turn = yield* latestTurnOf(target.userId, target.conversationId);

  if (turn === undefined || RUNNING_TURN_STATUSES.has(turn.status)) return false;

  const fork = isFork(agent.value);

  const waitsForMember =
    fork ||
    (yield* turnTookMemberLine(
      { userId: target.userId, agentId, conversationId: target.conversationId },
      turn.id,
    ));

  if (!waitsForMember) return false;
  const now = yield* Clock.currentTimeMillis;

  const kept = Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const until = now + Duration.toMillis(fork ? CODER.FORK_WARM : CODER.MANAGER_WARM);
    const at = new Date(until - Duration.toMillis(SANDBOX_LEASE_TTL));
    yield* sandbox.touch(sandboxName, { until });
    yield* agentSandboxUsed({ sandboxName, at, writtenBefore: at });
  });

  return yield* onSessionSandbox(sessionId, kept).pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`a Manager's sandbox was not kept warm: ${failure._tag}`), false),
    ),
  );
});

export const runnerIdled = Effect.fn("web/runnerIdled")(function* (
  idle: Pick<RunnerEnding, "target" | "sessionId" | "sequence">,
) {
  const machine = yield* deploymentLifecycle;
  const found = yield* machine.findPlace(idle.target.userId, idle.sessionId);

  if (Option.isNone(found)) return false;
  const { agentId, launch, running } = found.value;

  if (agentId === undefined || running === undefined) return false;

  if (launch !== undefined && idle.sequence < launch.firstSequence) return false;

  if (found.value.machine === AGENT_MACHINE.VERCEL) {
    if (yield* keptWarmForMember(idle.target, idle.sessionId, agentId, found.value.name))
      return false;

    return yield* sandboxStoppedIfUnheld({
      userId: idle.target.userId,
      agentId,
      sessionId: idle.sessionId,
    });
  }

  if (!(yield* deviceAgentAwaitsUpdate(idle.target.userId, agentId))) return false;

  return yield* retireWarmRunner({
    sessionId: idle.sessionId,
    userId: idle.target.userId,
    agentId,
    running: running.running,
  });
});

const leftAtEnd = Effect.fn("web/leftAtEnd")(function* (
  machine: MachineLifecycle,
  ending: RunnerEnding,
) {
  const found = yield* machine.findPlace(ending.target.userId, ending.sessionId);

  if (Option.isNone(found)) return RUNNER_ENDED.STALE;
  const { launch, running, agentId } = found.value;

  if (agentId !== undefined && ending.launch !== (yield* runnerLaunchOf(agentId))) {
    return RUNNER_ENDED.STALE;
  }

  if (running === undefined) return RUNNER_ENDED.STALE;

  if (launch?.linesRead === true && agentId !== undefined) {
    const place = recordOf(found.value, ending.target.userId, agentId);
    yield* machine.recordRunner(place, { kind: RUNNER_RECORD.LAUNCHED, mark: launch });
  }

  if (
    launch?.linesRead === true &&
    agentId !== undefined &&
    Option.isSome(yield* runnerLineWaitingSince(ending.target.userId, agentId))
  ) {
    return RUNNER_ENDED.LINES_WAITING;
  }

  return RUNNER_ENDED.LEFT;
});
