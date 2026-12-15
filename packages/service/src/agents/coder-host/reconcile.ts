import { RUNNER_EXIT } from "@repo/agent-runner/protocol";
import type { StoreFailure } from "@repo/database/core/query";
import {
  type LapsedTurnEnd,
  type LostTurnEnd,
  RUNNER_LOST_DETAIL,
  RUNNER_REPLACED_DETAIL,
  settleLapsedTurns,
  settleRunnerLostTurns,
  turnIdsLostWithDevice,
} from "@repo/database/models/abandoned-turns";
import {
  type AgentBootRow,
  agentBootOf,
  agentBootSettled,
  failLapsedAgentBoot,
  lapsedAgentBoot,
  lapsedAgentBoots,
} from "@repo/database/models/agent-boot-store";
import { AGENT_PLACE, agentPlaceOf } from "@repo/database/models/agent-place";
import { heldAgentSandboxes } from "@repo/database/models/agent-sandbox-holds";
import {
  type Agent,
  readAgent,
  readAgentStarter,
  recordAgentRunnerToken,
  runnerLaunchOf,
} from "@repo/database/models/agent-store";
import {
  latestDeviceAgentLaunch,
  settleLapsedDeviceAgentLine,
} from "@repo/database/models/device-agent-store";
import { devicesNamed } from "@repo/database/models/device-store";
import { readNativeProjection } from "@repo/database/models/native-projection-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { turnStarted, turnUnstarted } from "@repo/database/models/turn-standing";
import {
  hasOpenTurn,
  type LapsedTurn,
  lapsedTurnsOf,
  openTurnDeadline,
  overdueTurnDeadlines,
  pastCap,
  pastEnd,
  runningTurnSandboxes,
  unendedPersistentTurnSandboxes,
} from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import { BOOT_FAILURE, BOOT_STEP } from "@repo/features/agent-boot";
import { AGENT_MACHINE, DEVICE_LEASE } from "@repo/features/agent-wire";
import { redactCredentials } from "@repo/features/credential-redaction";
import { causeKind } from "@repo/runtime/effect";
import { COMMAND_GONE, type CommandExit, scrubbedOutput } from "@repo/sandbox";
import { Cause, Clock, Data, Duration, Effect, ErrorReporter, Exit, Option } from "effect";
import { RUN_STATUS, TURN_FAILURE } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
  type DueCheckHandler,
  type DueCheckServices,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import type { LateCatches } from "../../maintenance/late-catch.js";
import type { FoundPlace, MachineLifecycle, RecordedRunner } from "../machine/agent-machine.js";
import { RUNNER_ABSENCE, RUNNER_RECORD } from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import { heldProjection } from "../native-events/native-projection.js";
import { FAILURE_CHARS } from "../native-events/runner-moments.js";
import { onAgentSandbox, sessionPlacedSandbox } from "../sandbox-placement.js";
import { keptUpIfEnding, persistentTurnEndedBeforeCeiling } from "../sandbox-use.js";
import { agentLogIds } from "./agent-log.js";
import type { FailedBoot } from "./boot-failure-report.js";
import { CODER } from "./bounds.js";
import { holdingRunnerIfFree } from "./runner-lease.js";
import { HOST_VM_AWAY_DETAIL, hostAwayDetail } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export type ReconciledAgent = Pick<
  Agent,
  "id" | "userId" | "conversationId" | "machine" | "deviceId" | "sandboxProvider"
>;

const KEEP_UP_SWEEP = {
  SANDBOXES: 400,
  CONCURRENCY: 10,
  TOUCH: Duration.seconds(10),
  SWEEP: Duration.seconds(40),
  ENDING_WITHIN: Duration.minutes(3),
} as const;

const HELD_BOOT_RECHECK = Duration.minutes(1);

const LINE_UNTAKEN_DETAIL = "no runner took the turn's line before its pickup deadline";

const NO_PROGRESS_DETAIL = "the agent's runner made no progress on its turn before its deadline";

const PAST_CAP_DETAIL = "the turn ran past the longest a turn may run";

const PLAN_LIMIT_DETAIL =
  "the plan's usage limit cut the turn short, and no launch on the next payer took it up before its deadline";

class TurnDeadlineUnreaped extends Data.TaggedError("TurnDeadlineUnreaped")<{
  readonly turnId: string;
}> {}

class BootDeadlineUnfailed extends Data.TaggedError("BootDeadlineUnfailed")<{
  readonly agentId: string;
}> {}

class RunnerLost extends Data.TaggedError("RunnerLost")<{
  readonly agentId: string;
  readonly conversationId: string;
  readonly turnIds: readonly string[];
  readonly failure: string;
  readonly exitCode: string;
}> {
  override get message(): string {
    return RUNNER_LOST_DETAIL;
  }

  override readonly [ErrorReporter.attributes] = {
    agentId: this.agentId,
    conversationId: this.conversationId,
    turnIds: this.turnIds.join(","),
    failure: this.failure,
    exitCode: this.exitCode,
    reason: this._tag,
  };
}

const deviceLapse = (agent: ReconciledAgent, now: number) =>
  Effect.gen(function* () {
    const place = agentPlaceOf(agent);

    if (place.kind !== AGENT_PLACE.DEVICE) return undefined;
    const device = (yield* devicesNamed([place.deviceId])).get(place.deviceId);
    const seenBefore = new Date(now - DEVICE_LEASE.MS);

    if (device === undefined || device.lastSeenAt >= seenBefore) return undefined;

    return { deviceName: device.name, seenBefore };
  });

const placeOf = (machine: MachineLifecycle, agent: ReconciledAgent) =>
  Effect.gen(function* () {
    const sessionId = yield* recordedRuntimeSession({
      userId: agent.userId,
      conversationId: agent.conversationId,
    });

    if (sessionId === undefined) return undefined;
    const found = Option.getOrUndefined(yield* machine.findPlace(agent.userId, sessionId));

    return found?.agentId === agent.id ? found : undefined;
  });

const stderrOf = (runner: RecordedRunner) =>
  runner.handle.machine !== AGENT_MACHINE.VERCEL
    ? Effect.succeed(undefined)
    : Effect.flatMap(sessionPlacedSandbox(runner.handle.session), (sandbox) =>
        sandbox.commandStderrTail(
          { name: runner.handle.name, running: runner.handle.running },
          runner.handle.command,
        ),
      ).pipe(Effect.orElseSucceed(() => undefined));

function exitedDetail(exit: Exclude<CommandExit, null>, stderr: string | undefined): string {
  const ended = `exit ${exit === COMMAND_GONE ? "unknown" : String(exit)}, stderr: ${stderr === undefined ? "none" : scrubbedOutput(stderr)}`;

  return `${RUNNER_LOST_DETAIL}: ${redactCredentials(ended)}`.slice(0, FAILURE_CHARS);
}

const RUNNER = {
  UNREAD: "unread",
  NONE: "none",
  RUNNING: "running",
  EXITED: "exited",
  UNKNOWN: "unknown",
} as const;

const ABSENCE = { ...RUNNER_ABSENCE, NO_PLACE: "no_place" } as const;

type Absence = (typeof ABSENCE)[keyof typeof ABSENCE];

const ABSENCE_DETAIL = {
  [ABSENCE.NO_PLACE]: "its machine was not found",
  [ABSENCE.UNRECORDED]: "no runner was recorded on its machine",
  [ABSENCE.SANDBOX_STARTING]: "its sandbox was still starting",
  [ABSENCE.SANDBOX_DOWN]: "its sandbox was paused or stopped",
  [ABSENCE.SANDBOX_FAILED]: "its sandbox failed",
  [ABSENCE.SANDBOX_UNKNOWN]: "its sandbox's state was not known",
  [ABSENCE.SANDBOX_RESTARTED]: "its sandbox restarted",
} as const satisfies Record<Absence, string>;

type RunnerStanding =
  | { readonly kind: typeof RUNNER.UNREAD }
  | {
      readonly kind: typeof RUNNER.NONE;
      readonly found: FoundPlace | undefined;
      readonly absence: Absence;
    }
  | {
      readonly kind: typeof RUNNER.RUNNING | typeof RUNNER.UNKNOWN;
      readonly found: FoundPlace;
      readonly runner: RecordedRunner;
    }
  | {
      readonly kind: typeof RUNNER.EXITED;
      readonly found: FoundPlace;
      readonly exit: Exclude<CommandExit, null>;
      readonly detail: string;
    };

const unread = (what: string, cause: Cause.Cause<unknown>) =>
  Effect.logWarning(`a lapsed turn's runner ${what} could not be read: ${causeKind(cause)}`);

const unmade = (what: string) => (cause: Cause.Cause<unknown>) =>
  Effect.logWarning(`a lapsed turn's runner could not be ${what}: ${causeKind(cause)}`);

const runnerStanding = (machine: MachineLifecycle, agent: ReconciledAgent) =>
  Effect.gen(function* () {
    const place = yield* Effect.exit(placeOf(machine, agent));

    if (Exit.isFailure(place)) {
      yield* unread("place", place.cause);

      return { kind: RUNNER.UNREAD } satisfies RunnerStanding;
    }

    const found = place.value;
    const runner = found?.runner;

    if (found === undefined) {
      return { kind: RUNNER.NONE, found, absence: ABSENCE.NO_PLACE } satisfies RunnerStanding;
    }

    if (runner === undefined) {
      const absence = found.runnerAbsence ?? ABSENCE.UNRECORDED;

      return { kind: RUNNER.NONE, found, absence } satisfies RunnerStanding;
    }

    const exit = yield* Effect.exit(machine.runnerExit(runner.handle, CODER.RUNNER_EXIT_READ));

    if (Exit.isFailure(exit)) {
      yield* unread("exit", exit.cause);

      return { kind: RUNNER.UNKNOWN, found, runner } satisfies RunnerStanding;
    }

    if (exit.value === null)
      return { kind: RUNNER.RUNNING, found, runner } satisfies RunnerStanding;
    const detail = exitedDetail(exit.value, yield* stderrOf(runner));

    return { kind: RUNNER.EXITED, found, exit: exit.value, detail } satisfies RunnerStanding;
  });

function ownedByLaunch(turn: LapsedTurn, launch: number): boolean {
  return turnUnstarted(turn) || turn.attempt === launch;
}

const HOST_VM_EXIT = { STOPPED: 143 } as const;

export function exitedRunnerEnd(
  exit: Exclude<CommandExit, null>,
  detail: string,
  onHostVm: boolean,
): LostTurnEnd {
  if (onHostVm && exit === HOST_VM_EXIT.STOPPED) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.MODEL,
      failureDetail: HOST_VM_AWAY_DETAIL,
    };
  }

  return { status: RUN_STATUS.FAILED, failure: TURN_FAILURE.RUNNER_LOST, failureDetail: detail };
}

function endOf(
  turn: LapsedTurn,
  runner: RunnerStanding,
  launch: number,
  at: Date,
  retrying: string | undefined,
  onHostVm: boolean,
): LostTurnEnd {
  if (turn.cancelRequestedAt !== null) return { status: RUN_STATUS.CANCELED };

  if (pastEnd(turn, at)) return { status: RUN_STATUS.SUCCEEDED };

  if (pastCap(turn, at)) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.DEADLINE,
      failureDetail: PAST_CAP_DETAIL,
    };
  }

  if (turn.id === retrying) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.PLAN_LIMIT,
      failureDetail: PLAN_LIMIT_DETAIL,
    };
  }

  if (turnUnstarted(turn)) {
    return runner.kind === RUNNER.EXITED && runner.exit !== RUNNER_EXIT.ENDED
      ? {
          status: RUN_STATUS.FAILED,
          failure: TURN_FAILURE.RUNNER_LOST,
          failureDetail: runner.detail,
        }
      : {
          status: RUN_STATUS.FAILED,
          failure: TURN_FAILURE.LINE_UNTAKEN,
          failureDetail: LINE_UNTAKEN_DETAIL,
        };
  }

  if (!ownedByLaunch(turn, launch)) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: RUNNER_REPLACED_DETAIL,
    };
  }

  if (runner.kind === RUNNER.EXITED) return exitedRunnerEnd(runner.exit, runner.detail, onHostVm);

  if (runner.kind === RUNNER.NONE) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: `${RUNNER_LOST_DETAIL}: ${ABSENCE_DETAIL[runner.absence]}`,
    };
  }

  return {
    status: RUN_STATUS.FAILED,
    failure: TURN_FAILURE.NO_PROGRESS,
    failureDetail: NO_PROGRESS_DETAIL,
  };
}

function exitCodeOf(runner: RunnerStanding): string {
  switch (runner.kind) {
    case RUNNER.EXITED:
      return String(runner.exit);
    case RUNNER.NONE:
      return runner.absence;
    default:
      return runner.kind;
  }
}

const letGo = (machine: MachineLifecycle, agent: ReconciledAgent, runner: RunnerStanding) =>
  Effect.gen(function* () {
    if (runner.kind === RUNNER.UNREAD) return;
    yield* recordAgentRunnerToken(agent.userId, agent.id, null);

    if (runner.kind === RUNNER.RUNNING || runner.kind === RUNNER.UNKNOWN) {
      yield* machine.kill(runner.runner.handle).pipe(Effect.catchCause(unmade("ended")));
    }

    if (runner.found === undefined) return;
    const place = { ...runner.found, userId: agent.userId, agentId: agent.id };
    const { launch } = runner.found;
    yield* machine
      .recordRunner(
        place,
        runner.kind === RUNNER.NONE && launch !== undefined
          ? { kind: RUNNER_RECORD.LAUNCHED, mark: launch }
          : { kind: RUNNER_RECORD.NONE },
      )
      .pipe(Effect.catchCause(unmade("cleared from its place's record")));
  });

export const reportedLostTurns = (
  agent: Pick<ReconciledAgent, "id" | "conversationId">,
  failed: readonly { readonly id: string; readonly failure: string }[],
  exitCode: string,
) =>
  Effect.forEach(
    new Set(failed.map((turn) => turn.failure)),
    (failure) => {
      const turnIds = failed.flatMap((turn) => (turn.failure === failure ? [turn.id] : []));

      const report = new RunnerLost({
        agentId: agent.id,
        conversationId: agent.conversationId,
        turnIds,
        failure,
        exitCode,
      });

      return Effect.andThen(
        Effect.logError(`a lapsed turn was failed: ${failure}`).pipe(
          Effect.annotateLogs({ turnId: turnIds.join(","), failure, exitCode }),
        ),
        ErrorReporter.report(Cause.fail(report)),
      );
    },
    { discard: true },
  );

const deviceRunTaken = (
  agent: ReconciledAgent,
  lapse: { readonly deviceName: string; readonly seenBefore: Date },
  now: number,
) =>
  Effect.gen(function* () {
    const turnIds = yield* turnIdsLostWithDevice(agent.conversationId, new Date(now));

    if (turnIds.length === 0) return [];
    const launch = yield* latestDeviceAgentLaunch(agent.userId, agent.id);

    if (Option.isSome(launch)) {
      const taken = yield* settleLapsedDeviceAgentLine(
        agent.userId,
        launch.value.id,
        lapse.seenBefore,
      );

      if (Option.isNone(taken) && (yield* deviceLapse(agent, now)) === undefined) return [];
    }

    yield* recordAgentRunnerToken(agent.userId, agent.id, null);
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    const failed = yield* settleRunnerLostTurns(
      writer,
      agent.conversationId,
      now,
      runsOnHostVm(agent) ? HOST_VM_AWAY_DETAIL : hostAwayDetail(lapse.deviceName),
      new Set(turnIds),
    );

    yield* reportedLostTurns(
      agent,
      failed.map((id) => ({ id, failure: TURN_FAILURE.MODEL })),
      "device",
    );

    return failed;
  });

const reapedHolding = (agent: ReconciledAgent, readFirst: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const device = yield* deviceLapse(agent, now);

    if (device !== undefined) return yield* deviceRunTaken(agent, device, now);
    const at = new Date(now);

    const lapsed = (yield* lapsedTurnsOf(agent.conversationId, at)).filter((turn) =>
      readFirst.has(turn.id),
    );

    if (lapsed.length === 0) return [];
    const machine = yield* deploymentLifecycle;
    const launch = yield* runnerLaunchOf(agent.id);
    const runner = yield* runnerStanding(machine, agent);

    const projected = yield* readNativeProjection({
      userId: agent.userId,
      conversationId: agent.conversationId,
    });

    const held = (yield* heldProjection(Option.getOrNull(projected))).turn;
    const retrying = held?.retrying === true ? held.id : undefined;

    const ends: readonly LapsedTurnEnd[] = lapsed.map((turn) => ({
      turn: {
        id: turn.id,
        attempt: turn.attempt,
        userId: agent.userId,
        conversationId: agent.conversationId,
      },
      end: endOf(turn, runner, launch, at, retrying, runsOnHostVm(agent)),
    }));

    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const settled = new Set(yield* settleLapsedTurns(writer, agent.conversationId, ends, now, now));

    if (settled.size === 0) return [];
    const own = lapsed.filter((turn) => settled.has(turn.id) && ownedByLaunch(turn, launch));
    const ran = own.some(turnStarted);

    if (ran || (own.length > 0 && !(yield* hasOpenTurn(agent.conversationId)))) {
      yield* letGo(machine, agent, runner);
    }

    const failed = ends.flatMap(({ turn, end }) =>
      settled.has(turn.id) && end.status === RUN_STATUS.FAILED
        ? [{ id: turn.id, failure: end.failure }]
        : [],
    );

    yield* reportedLostTurns(agent, failed, exitCodeOf(runner));

    return [...settled];
  });

const reconcileAgent = /* @__PURE__ */ Effect.fn("web/reconcileAgent")(function* (
  agent: ReconciledAgent,
) {
  return yield* Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const lapsed = yield* lapsedTurnsOf(agent.conversationId, new Date(now));
    const device = yield* deviceLapse(agent, now);

    if (lapsed.length === 0 && device === undefined) return [];

    const reaped = yield* holdingRunnerIfFree(
      agent.id,
      reapedHolding(agent, new Set(lapsed.map((turn) => turn.id))),
    );

    return Option.getOrElse(reaped, (): readonly string[] => []);
  }).pipe(Effect.annotateLogs(agentLogIds(agent)));
});

export const reconciledBeforeWrite = (agent: ReconciledAgent) =>
  reconcileAgent(agent).pipe(
    Effect.catchCause((cause) =>
      Effect.map(
        Effect.logError(`an agent was not reconciled before a write: ${causeKind(cause)}`).pipe(
          Effect.annotateLogs(agentLogIds(agent)),
        ),
        (): readonly string[] => [],
      ),
    ),
  );

function runnerSaid(stderr: string | undefined): string {
  return redactCredentials(stderr === undefined ? "none" : scrubbedOutput(stderr)).slice(
    0,
    FAILURE_CHARS,
  );
}

const agentOfBoot = (agentId: string) =>
  Effect.gen(function* () {
    const starter = yield* readAgentStarter(agentId);

    return Option.isNone(starter) ? Option.none<Agent>() : yield* readAgent(starter.value, agentId);
  });

const bootRunnerFacts = (agentId: string) =>
  Effect.gen(function* () {
    const agent = yield* agentOfBoot(agentId);

    if (Option.isNone(agent)) return { runner: RUNNER.NONE, sandbox: "no agent" };
    const runner = yield* runnerStanding(yield* deploymentLifecycle, agent.value);

    switch (runner.kind) {
      case RUNNER.EXITED:
        return { runner: runner.kind, runnerEnd: runner.detail };
      case RUNNER.RUNNING:
      case RUNNER.UNKNOWN:
        return { runner: runner.kind, runnerStderr: runnerSaid(yield* stderrOf(runner.runner)) };
      case RUNNER.NONE:
        return { runner: runner.kind, absence: runner.absence };
      case RUNNER.UNREAD:
        return { runner: runner.kind };
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.succeed({ runner: RUNNER.UNREAD, unread: causeKind(cause) }),
    ),
  );

export type BootFailureReport = (
  agent: Agent,
  boot: FailedBoot,
) => Effect.Effect<void, never, DueCheckServices>;

export type BootAskedAgain = (
  agent: Agent,
  attempt: number,
) => Effect.Effect<boolean, StoreFailure, DueCheckServices>;

const lapsedBootAskedAgain = (boot: AgentBootRow, askedAgain: BootAskedAgain) =>
  Effect.gen(function* () {
    if (boot.step !== BOOT_STEP.IMAGE && boot.step !== BOOT_STEP.SANDBOX_LIMIT) return false;
    const agent = yield* agentOfBoot(boot.agentId);

    return Option.isSome(agent) && (yield* askedAgain(agent.value, boot.attempt));
  });

const failedLapsedBoot = (boot: AgentBootRow, now: Date, reported: BootFailureReport) =>
  Effect.gen(function* () {
    const agent = yield* agentOfBoot(boot.agentId);

    if (!(yield* failLapsedAgentBoot(boot.agentId, now, boot.attempt))) {
      return false;
    }

    const runner = yield* bootRunnerFacts(boot.agentId);

    yield* Effect.logWarning("an agent's first launch was failed past its deadline").pipe(
      Effect.annotateLogs({ agentId: boot.agentId, phase: boot.phase, ...runner }),
    );

    if (Option.isSome(agent)) {
      yield* reported(agent.value, {
        attempt: boot.attempt,
        failure: BOOT_FAILURE.NO_RESPONSE,
      });
    }

    return true;
  });

type DueStanding<Lapsed> =
  | { readonly answer: DueCheckAnswer }
  | { readonly lapsed: Lapsed; readonly now: number };

const turnStanding = (turnId: string) =>
  Effect.gen(function* () {
    const open = yield* openTurnDeadline(turnId);
    const now = yield* Clock.currentTimeMillis;

    if (Option.isNone(open)) return { answer: DUE_CHECK_SETTLED } satisfies DueStanding<never>;

    if (open.value.dueAt > now) {
      return { answer: dueCheckMoved(open.value.dueAt) } satisfies DueStanding<never>;
    }

    return { lapsed: open.value.agent, now } satisfies DueStanding<ReconciledAgent>;
  });

const bootStanding = (agentId: string) =>
  Effect.gen(function* () {
    const boot = yield* agentBootOf(agentId);
    const now = yield* Clock.currentTimeMillis;

    if (Option.isNone(boot) || agentBootSettled(boot.value)) {
      return { answer: DUE_CHECK_SETTLED } satisfies DueStanding<never>;
    }

    if (boot.value.deadlineAt.getTime() > now) {
      return {
        answer: dueCheckMoved(boot.value.deadlineAt.getTime()),
      } satisfies DueStanding<never>;
    }

    const lapsed = yield* lapsedAgentBoot(agentId, new Date(now));

    if (Option.isNone(lapsed)) {
      return {
        answer: dueCheckMoved(now + Duration.toMillis(HELD_BOOT_RECHECK)),
      } satisfies DueStanding<never>;
    }

    return { lapsed: lapsed.value, now } satisfies DueStanding<AgentBootRow>;
  });

export const turnDeadlineChecks: DueCheckHandler = {
  handle: (turnId) =>
    Effect.gen(function* () {
      const before = yield* turnStanding(turnId);

      if ("answer" in before) return before.answer;

      if ((yield* reconcileAgent(before.lapsed)).includes(turnId)) return DUE_CHECK_ACTED;
      const after = yield* turnStanding(turnId);

      if ("answer" in after) return after.answer;

      return yield* new TurnDeadlineUnreaped({ turnId });
    }).pipe(Effect.annotateLogs({ turnId })),
  overdue: (now, graceMs, limit) => overdueTurnDeadlines(new Date(now - graceMs), limit),
};

export const agentBootChecks = (
  reported: BootFailureReport,
  askedAgain: BootAskedAgain,
): DueCheckHandler => ({
  handle: (agentId) =>
    Effect.gen(function* () {
      const before = yield* bootStanding(agentId);

      if ("answer" in before) return before.answer;

      if (yield* lapsedBootAskedAgain(before.lapsed, askedAgain)) return DUE_CHECK_ACTED;

      if (yield* failedLapsedBoot(before.lapsed, new Date(before.now), reported)) {
        return DUE_CHECK_ACTED;
      }

      const after = yield* bootStanding(agentId);

      if ("answer" in after) return after.answer;

      return yield* new BootDeadlineUnfailed({ agentId });
    }).pipe(Effect.annotateLogs({ agentId })),
  overdue: (now, graceMs, limit) =>
    Effect.map(lapsedAgentBoots(new Date(now - graceMs), limit), (boots) =>
      boots.map((boot) => ({ id: boot.agentId, dueAt: boot.deadlineAt.getTime() })),
    ),
});

const persistentTurnsEndedBeforeCeiling = (now: number) =>
  Effect.gen(function* () {
    const unended = yield* unendedPersistentTurnSandboxes(new Date(now), KEEP_UP_SWEEP.SANDBOXES);

    const ended = ({ turnId, sandboxName, agentId }: (typeof unended)[number]) =>
      onAgentSandbox(agentId, persistentTurnEndedBeforeCeiling(turnId, sandboxName)).pipe(
        Effect.timeoutOption(KEEP_UP_SWEEP.TOUCH),
        Effect.catch((failure) =>
          Effect.logWarning(`a persistent turn's sandbox ceiling was not read: ${failure._tag}`),
        ),
      );

    const swept = yield* Effect.forEach(unended, ended, {
      concurrency: KEEP_UP_SWEEP.CONCURRENCY,
      discard: true,
    }).pipe(Effect.timeoutOption(KEEP_UP_SWEEP.SWEEP));

    if (Option.isNone(swept)) {
      yield* Effect.logWarning("the persistent turns' sandbox ceilings were not all read in time");
    }
  });

export const keepRunningSandboxesUp = /* @__PURE__ */ Effect.fn("web/keepRunningSandboxesUp")(
  function* (now: number, late?: LateCatches) {
    const [running, held] = yield* Effect.all([
      runningTurnSandboxes(new Date(now), KEEP_UP_SWEEP.SANDBOXES),
      heldAgentSandboxes(new Date(now), KEEP_UP_SWEEP.SANDBOXES),
    ]);

    const agentOf = new Map([...running, ...held].map((each) => [each.sandboxName, each.agentId]));
    let missedByEvents = 0;
    let unconfirmed = 0;

    const touched = ([name, agentId]: readonly [string, string]) =>
      onAgentSandbox(agentId, keptUpIfEnding(name, KEEP_UP_SWEEP.ENDING_WITHIN)).pipe(
        Effect.timeoutOption(KEEP_UP_SWEEP.TOUCH),
        Effect.flatMap((done) => {
          if (Option.isNone(done)) {
            unconfirmed += 1;

            return Effect.logWarning("a running turn's or held sandbox was not touched in time");
          }

          if (done.value) missedByEvents += 1;

          return Effect.void;
        }),
        Effect.catch((failure) => {
          unconfirmed += 1;

          return Effect.logWarning(`a sandbox was not touched: ${failure.message}`);
        }),
      );

    const swept = yield* Effect.forEach(agentOf, touched, {
      concurrency: KEEP_UP_SWEEP.CONCURRENCY,
      discard: true,
    }).pipe(Effect.timeoutOption(KEEP_UP_SWEEP.SWEEP));

    if (Option.isNone(swept)) {
      yield* Effect.logWarning(
        "the running turns' and held sandboxes were not all touched in time",
      );
    }

    late?.add(missedByEvents);

    yield* persistentTurnsEndedBeforeCeiling(now);

    yield* Effect.logInfo("the sweep kept sandboxes up").pipe(
      Effect.annotateLogs({ sandboxes: agentOf.size, missedByEvents, unconfirmed }),
    );

    return agentOf.size;
  },
);
