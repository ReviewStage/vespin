import { RUNNER_EXIT } from "@repo/agent-runner/protocol";
import {
  type LapsedTurnEnd,
  type LostTurnEnd,
  RUNNER_LOST_DETAIL,
  runningTurnIds,
  settleLapsedTurns,
  settleRunnerLostTurns,
} from "@repo/database/models/abandoned-turns";
import {
  type AgentBootRow,
  agentBootOf,
  agentBootSettled,
  failAgentBoot,
  lapsedAgentBoot,
  lapsedAgentBoots,
} from "@repo/database/models/agent-boot-store";
import { heldAgentSandboxes } from "@repo/database/models/agent-sandbox-holds";
import {
  type Agent,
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
import {
  hasOpenTurn,
  type LapsedTurn,
  lapsedAgents,
  lapsedSince,
  lapsedTurnsOf,
  openTurnDeadline,
  overdueTurnDeadlines,
  pastCap,
  runningTurnSandboxes,
} from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { AGENT_MACHINE, DEVICE_LEASE } from "@repo/features/agent-wire";
import { redactCredentials } from "@repo/features/credential-redaction";
import { causeKind } from "@repo/runtime/effect";
import { COMMAND_GONE, type CommandExit, Sandbox } from "@repo/sandbox";
import { Cause, Clock, Data, Duration, Effect, ErrorReporter, Exit, Option } from "effect";
import { RUN_STATUS, TURN_FAILURE, TURN_STATUS } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
  type DueCheckHandler,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { type LateCatches, lateAmong } from "../../maintenance/late-catch.js";
import type { FoundPlace, MachineLifecycle, RecordedRunner } from "../machine/agent-machine.js";
import { RUNNER_RECORD } from "../machine/agent-machine.js";
import { deploymentLifecycle } from "../machine/agent-machines.js";
import { heldProjection } from "../native-events/native-projection.js";
import { FAILURE_CHARS } from "../native-events/runner-moments.js";
import { keptUpIfEnding } from "../sandbox-use.js";
import { agentLogIds } from "./agent-log.js";
import { CODER } from "./bounds.js";
import { holdingRunnerIfFree } from "./runner-lease.js";
import { hostAwayDetail } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export type ReconciledAgent = Pick<
  Agent,
  "id" | "userId" | "conversationId" | "machine" | "deviceId"
>;

const KEEP_UP_SWEEP = {
  SANDBOXES: 400,
  CONCURRENCY: 10,
  TOUCH: Duration.seconds(10),
  SWEEP: Duration.seconds(40),
  // Note that the sweep extends only a sandbox ending within 3 minutes, because events keep every
  // held or running one further out; the next sweep comes within a minute plus at most a minute of
  // the Schedule's jitter, so one found with more than 3 minutes left still has 1 when it comes.
  ENDING_WITHIN: Duration.minutes(3),
} as const;

const RECONCILE_SWEEP = { AGENTS: 20, CONCURRENCY: 5 } as const;

// Note that a lapsed first launch handing off a line its member is still editing is held, as the
// sweep holds it, and looked at again a minute on, the sweep's own cadence.
const HELD_BOOT_RECHECK = Duration.minutes(1);

const LINE_UNTAKEN_DETAIL = "no runner took the turn's line before its pickup deadline";

const NO_PROGRESS_DETAIL = "the agent's runner made no progress on its turn before its deadline";

const PAST_CAP_DETAIL = "the turn ran past the longest a turn may run";

const PLAN_LIMIT_DETAIL =
  "the plan's usage limit cut the turn short, and no launch on the next payer took it up before its deadline";

const REPLACED_DETAIL = "a newer launch replaced the runner the turn ran on";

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
    if (agent.machine !== AGENT_MACHINE.DEVICE || agent.deviceId == null) return undefined;
    const device = (yield* devicesNamed([agent.deviceId])).get(agent.deviceId);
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
    : Effect.flatMap(Sandbox, (sandbox) =>
        sandbox.commandStderrTail(
          { name: runner.handle.name, running: runner.handle.running },
          runner.handle.command,
        ),
      ).pipe(Effect.orElseSucceed(() => undefined));

function exitedDetail(exit: Exclude<CommandExit, null>, stderr: string | undefined): string {
  const ended = `exit ${exit === COMMAND_GONE ? "unknown" : String(exit)}, stderr: ${stderr ?? "none"}`;

  return `${RUNNER_LOST_DETAIL}: ${redactCredentials(ended)}`.slice(0, FAILURE_CHARS);
}

const RUNNER = {
  UNREAD: "unread",
  NONE: "none",
  RUNNING: "running",
  EXITED: "exited",
  UNKNOWN: "unknown",
} as const;

type RunnerStanding =
  | { readonly kind: typeof RUNNER.UNREAD }
  | { readonly kind: typeof RUNNER.NONE; readonly found: FoundPlace | undefined }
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

    if (found === undefined || runner === undefined) {
      return { kind: RUNNER.NONE, found } satisfies RunnerStanding;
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
  return turn.status === TURN_STATUS.QUEUED || turn.attempt === launch;
}

function endOf(
  turn: LapsedTurn,
  runner: RunnerStanding,
  launch: number,
  at: Date,
  retrying: string | undefined,
): LostTurnEnd {
  if (turn.cancelRequestedAt !== null) return { status: RUN_STATUS.CANCELED };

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

  if (turn.status === TURN_STATUS.QUEUED) {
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
      failureDetail: REPLACED_DETAIL,
    };
  }

  if (runner.kind === RUNNER.EXITED) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: runner.detail,
    };
  }

  if (runner.kind === RUNNER.NONE) {
    return {
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: RUNNER_LOST_DETAIL,
    };
  }

  return {
    status: RUN_STATUS.FAILED,
    failure: TURN_FAILURE.NO_PROGRESS,
    failureDetail: NO_PROGRESS_DETAIL,
  };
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
    yield* machine
      .recordRunner(place, { kind: RUNNER_RECORD.NONE })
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
    const turnIds = yield* runningTurnIds(agent.conversationId);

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
      hostAwayDetail(lapse.deviceName),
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

    const held = heldProjection(Option.getOrNull(projected)).turn;
    const retrying = held?.retrying === true ? held.id : undefined;

    const ends: readonly LapsedTurnEnd[] = lapsed.map((turn) => ({
      turn: {
        id: turn.id,
        attempt: turn.attempt,
        userId: agent.userId,
        conversationId: agent.conversationId,
      },
      end: endOf(turn, runner, launch, at, retrying),
    }));

    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const settled = new Set(yield* settleLapsedTurns(writer, agent.conversationId, ends, now, now));

    if (settled.size === 0) return [];
    const own = lapsed.filter((turn) => settled.has(turn.id) && ownedByLaunch(turn, launch));
    const ran = own.some((turn) => turn.status === TURN_STATUS.RUNNING);

    if (ran || (own.length > 0 && !(yield* hasOpenTurn(agent.conversationId)))) {
      yield* letGo(machine, agent, runner);
    }

    const failed = ends.flatMap(({ turn, end }) =>
      settled.has(turn.id) && end.status === RUN_STATUS.FAILED
        ? [{ id: turn.id, failure: end.failure }]
        : [],
    );

    yield* reportedLostTurns(
      agent,
      failed,
      runner.kind === RUNNER.EXITED ? String(runner.exit) : runner.kind,
    );

    return [...settled];
  });

const reconcileAgent = /* @__PURE__ */ Effect.fn("web/reconcileAgent")(function* (
  agent: ReconciledAgent,
  late?: LateCatches,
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

    const settled = Option.getOrElse(reaped, (): readonly string[] => []);

    late?.add(lateAmong(lapsed.filter((turn) => settled.includes(turn.id)).map(lapsedSince), now));

    return settled;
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

const failedLapsedBoot = (boot: AgentBootRow, now: Date) =>
  Effect.gen(function* () {
    if (!(yield* failAgentBoot(boot.agentId, BOOT_FAILURE.NO_RESPONSE, now, boot.attempt))) {
      return false;
    }

    yield* Effect.logWarning("an agent's first launch was failed past its deadline").pipe(
      Effect.annotateLogs({ agentId: boot.agentId, phase: boot.phase }),
    );

    return true;
  });

const reapLapsedBoots = (now: Date, late?: LateCatches) =>
  Effect.gen(function* () {
    const boots = yield* lapsedAgentBoots(now, RECONCILE_SWEEP.AGENTS);
    let failed = 0;

    for (const boot of boots) {
      if (yield* failedLapsedBoot(boot, now)) {
        failed += 1;
        late?.add(lateAmong([boot.deadlineAt.getTime()], yield* Clock.currentTimeMillis));
      }
    }

    return failed;
  });

export const reconcileAgents = /* @__PURE__ */ Effect.fn("web/reconcileAgents")(function* (
  now: number,
  late?: LateCatches,
) {
  const boots = yield* reapLapsedBoots(new Date(now), late).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError(`lapsed first launches were not failed: ${causeKind(cause)}`), 0),
    ),
  );

  const agents = yield* lapsedAgents(new Date(now), RECONCILE_SWEEP.AGENTS);

  const exits = yield* Effect.forEach(agents, (agent) => Effect.exit(reconcileAgent(agent, late)), {
    concurrency: RECONCILE_SWEEP.CONCURRENCY,
  });

  let settled = 0;
  let failures = 0;

  for (const [index, exit] of exits.entries()) {
    if (Exit.isSuccess(exit)) {
      settled += exit.value.length;
      continue;
    }

    failures += 1;
    const agent = agents[index];
    yield* Effect.logError(
      `an agent's lapsed turns were not reaped: ${causeKind(exit.cause)}`,
    ).pipe(Effect.annotateLogs(agent === undefined ? {} : agentLogIds(agent)));
  }

  if (failures > 0) return yield* new ReapsFailed({ failures, settled: settled + boots });

  return settled + boots;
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

/**
 * A turn's deadline timer: a turn still open past its deadline is reaped as
 * the sweep reaps it, through the same compare-and-set, and one whose
 * deadline moved later (a progress renew, a hold) is armed again for it. A
 * reap that settled nothing is read again, since a renew or an end may have
 * raced it, and fails, for the queue to deliver it again, only while the
 * turn still stands lapsed, as under a runner lease another holds.
 */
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

/** A first launch's deadline timer, failing it as the sweep does once it lapses, and read again as the turn's is where that failed nothing. */
export const agentBootChecks: DueCheckHandler = {
  handle: (agentId) =>
    Effect.gen(function* () {
      const before = yield* bootStanding(agentId);

      if ("answer" in before) return before.answer;

      if (yield* failedLapsedBoot(before.lapsed, new Date(before.now))) return DUE_CHECK_ACTED;
      const after = yield* bootStanding(agentId);

      if ("answer" in after) return after.answer;

      return yield* new BootDeadlineUnfailed({ agentId });
    }).pipe(Effect.annotateLogs({ agentId })),
  overdue: (now, graceMs, limit) =>
    Effect.map(lapsedAgentBoots(new Date(now - graceMs), limit), (boots) =>
      boots.map((boot) => ({ id: boot.agentId, dueAt: boot.deadlineAt.getTime() })),
    ),
};

export const keepRunningSandboxesUp = /* @__PURE__ */ Effect.fn("web/keepRunningSandboxesUp")(
  function* (now: number, late?: LateCatches) {
    const [running, held] = yield* Effect.all([
      runningTurnSandboxes(new Date(now), KEEP_UP_SWEEP.SANDBOXES),
      heldAgentSandboxes(new Date(now), KEEP_UP_SWEEP.SANDBOXES),
    ]);

    const names = [...new Set([...running, ...held])];
    let missedByEvents = 0;
    let unconfirmed = 0;

    const touched = (name: string) =>
      keptUpIfEnding(name, KEEP_UP_SWEEP.ENDING_WITHIN).pipe(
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

    const swept = yield* Effect.forEach(names, touched, {
      concurrency: KEEP_UP_SWEEP.CONCURRENCY,
      discard: true,
    }).pipe(Effect.timeoutOption(KEEP_UP_SWEEP.SWEEP));

    if (Option.isNone(swept)) {
      yield* Effect.logWarning(
        "the running turns' and held sandboxes were not all touched in time",
      );
    }

    late?.add(missedByEvents);

    yield* Effect.logInfo("the sweep kept sandboxes up").pipe(
      Effect.annotateLogs({ sandboxes: names.length, missedByEvents, unconfirmed }),
    );

    return names.length;
  },
);

class ReapsFailed extends Data.TaggedError("ReapsFailed")<{
  readonly failures: number;
  readonly settled: number;
}> {}
