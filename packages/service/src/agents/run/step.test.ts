import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { Arbitrary, Effect, Record, Schema } from "effect";
import { describe, it } from "vitest";
import { RUN_EVENT, type RunEvent } from "./run-event.js";
import { RUN_STATE, RUN_WAIT, type RunDeadline, type RunState } from "./run-state.js";
import { RUN_COMMAND, RUN_NEWS, type RunCommand, step } from "./step.js";

const UNTIL = 1_000;
const LATER = 2_000;

const RUNS = {
  idle: { state: RUN_STATE.IDLE },
  provisioning: { state: RUN_STATE.PROVISIONING },
  launching: { state: RUN_STATE.LAUNCHING },
  running: { state: RUN_STATE.RUNNING, turnId: "a" },
  waiting: { state: RUN_STATE.WAITING, reason: RUN_WAIT.MEMBER_CAP, until: UNTIL },
  stopping: { state: RUN_STATE.STOPPING, turnId: "a" },
  stoppingLaunch: { state: RUN_STATE.STOPPING, turnId: null },
  failed: { state: RUN_STATE.FAILED, cause: TURN_FAILURE.MODEL },
} as const satisfies Readonly<{ [name: string]: RunState }>;

type RunName = keyof typeof RUNS;

const passed = (deadline: RunDeadline): RunEvent => ({
  kind: RUN_EVENT.DEADLINE_PASSED,
  deadline,
});

const EVENTS = {
  posted: { kind: RUN_EVENT.MESSAGE_POSTED },
  ready: { kind: RUN_EVENT.MACHINE_READY },
  attached: { kind: RUN_EVENT.RUNNER_ATTACHED },
  startedA: { kind: RUN_EVENT.TURN_STARTED, turnId: "a" },
  startedB: { kind: RUN_EVENT.TURN_STARTED, turnId: "b" },
  endedA: { kind: RUN_EVENT.TURN_ENDED, turnId: "a", failure: null },
  endedB: { kind: RUN_EVENT.TURN_ENDED, turnId: "b", failure: null },
  brokeA: { kind: RUN_EVENT.TURN_ENDED, turnId: "a", failure: TURN_FAILURE.REFUSAL },
  stop: { kind: RUN_EVENT.STOP_ASKED },
  provisioningPassed: passed(RUNS.provisioning),
  launchingPassed: passed(RUNS.launching),
  runningAPassed: passed(RUNS.running),
  runningBPassed: passed({ state: RUN_STATE.RUNNING, turnId: "b" }),
  waitingPassed: passed({ state: RUN_STATE.WAITING, until: UNTIL }),
  laterWaitingPassed: passed({ state: RUN_STATE.WAITING, until: LATER }),
  stoppingPassed: passed({ state: RUN_STATE.STOPPING }),
  lost: { kind: RUN_EVENT.MACHINE_LOST, cause: TURN_FAILURE.RUNNER_LOST },
  capped: { kind: RUN_EVENT.CAP_REACHED, reason: RUN_WAIT.MEMBER_CAP, until: UNTIL },
  limited: { kind: RUN_EVENT.CAP_REACHED, reason: RUN_WAIT.PLAN_LIMIT, until: LATER },
  capLifted: { kind: RUN_EVENT.CAP_LIFTED, reason: RUN_WAIT.MEMBER_CAP },
  limitLifted: { kind: RUN_EVENT.CAP_LIFTED, reason: RUN_WAIT.PLAN_LIMIT },
} as const satisfies Readonly<{ [name: string]: RunEvent }>;

type EventName = keyof typeof EVENTS;

type Expected = readonly [run: RunState, ...commands: RunCommand[]];

const PROVISION: RunCommand = { kind: RUN_COMMAND.PROVISION };
const LAUNCH: RunCommand = { kind: RUN_COMMAND.LAUNCH };
const DELIVER: RunCommand = { kind: RUN_COMMAND.DELIVER };
const RELEASE: RunCommand = { kind: RUN_COMMAND.RELEASE };
const STOP_A: RunCommand = { kind: RUN_COMMAND.STOP, turnId: "a" };
const STOP_B: RunCommand = { kind: RUN_COMMAND.STOP, turnId: "b" };
const TELL_FINISHED: RunCommand = { kind: RUN_COMMAND.TELL, news: RUN_NEWS.FINISHED };
const TELL_FAILED: RunCommand = { kind: RUN_COMMAND.TELL, news: RUN_NEWS.FAILED };
const TELL_WAITING: RunCommand = { kind: RUN_COMMAND.TELL, news: RUN_NEWS.WAITING };
const arm = (deadline: RunDeadline): RunCommand => ({ kind: RUN_COMMAND.ARM_TIMER, deadline });

const RUNNING_B = { state: RUN_STATE.RUNNING, turnId: "b" } as const;
const LIMITED = { state: RUN_STATE.WAITING, reason: RUN_WAIT.PLAN_LIMIT, until: LATER } as const;
const UNANSWERED = { state: RUN_STATE.FAILED, cause: BOOT_FAILURE.NO_RESPONSE } as const;
const LOST: RunState = { state: RUN_STATE.FAILED, cause: TURN_FAILURE.RUNNER_LOST };

const PROVISIONS: Expected = [RUNS.provisioning, PROVISION, arm(RUNS.provisioning)];
const STARTS_A: Expected = [RUNS.running, DELIVER, arm(RUNS.running)];
const STARTS_B: Expected = [RUNNING_B, DELIVER, arm(RUNNING_B)];

const CAPS: Expected = [
  RUNS.waiting,
  RELEASE,
  arm({ state: RUN_STATE.WAITING, until: UNTIL }),
  TELL_WAITING,
];

const LIMITS: Expected = [
  LIMITED,
  RELEASE,
  arm({ state: RUN_STATE.WAITING, until: LATER }),
  TELL_WAITING,
];

const RESTS: Expected = [RUNS.idle, RELEASE];
const ARM_STOPPING = arm({ state: RUN_STATE.STOPPING });
const STOPS_A: Expected = [RUNS.stopping, STOP_A, ARM_STOPPING];
const STOPS_B: Expected = [{ state: RUN_STATE.STOPPING, turnId: "b" }, STOP_B, ARM_STOPPING];

type Moves = { readonly [Name in RunName]: { readonly [Event in EventName]?: Expected } };

const MOVES: Moves = {
  idle: { posted: PROVISIONS, startedA: STARTS_A, startedB: STARTS_B },
  provisioning: {
    ready: [RUNS.launching, LAUNCH, arm(RUNS.launching)],
    startedA: STARTS_A,
    startedB: STARTS_B,
    stop: RESTS,
    provisioningPassed: [UNANSWERED, RELEASE, TELL_FAILED],
    lost: [LOST, TELL_FAILED],
    capped: CAPS,
    limited: LIMITS,
  },
  launching: {
    attached: [RUNS.launching, DELIVER],
    startedA: STARTS_A,
    startedB: STARTS_B,
    stop: [RUNS.stoppingLaunch, ARM_STOPPING],
    launchingPassed: [UNANSWERED, RELEASE, TELL_FAILED],
    lost: [LOST, TELL_FAILED],
    capped: CAPS,
    limited: LIMITS,
  },
  running: {
    posted: [RUNS.running, DELIVER],
    startedB: STARTS_B,
    endedA: [RUNS.idle, RELEASE, TELL_FINISHED],
    brokeA: [{ state: RUN_STATE.FAILED, cause: TURN_FAILURE.REFUSAL }, RELEASE, TELL_FAILED],
    stop: STOPS_A,
    runningAPassed: [
      { state: RUN_STATE.FAILED, cause: TURN_FAILURE.DEADLINE },
      STOP_A,
      RELEASE,
      TELL_FAILED,
    ],
    lost: [LOST, TELL_FAILED],
    capped: CAPS,
    limited: LIMITS,
  },
  waiting: {
    startedA: STARTS_A,
    startedB: STARTS_B,
    stop: [RUNS.idle],
    waitingPassed: PROVISIONS,
    limited: [LIMITED, arm({ state: RUN_STATE.WAITING, until: LATER }), TELL_WAITING],
    capLifted: PROVISIONS,
  },
  stopping: {
    posted: PROVISIONS,
    startedB: STOPS_B,
    endedA: RESTS,
    brokeA: RESTS,
    stoppingPassed: RESTS,
    lost: [RUNS.idle],
  },
  stoppingLaunch: {
    posted: PROVISIONS,
    startedA: STOPS_A,
    startedB: STOPS_B,
    stoppingPassed: RESTS,
    lost: [RUNS.idle],
  },
  failed: { posted: PROVISIONS, startedA: STARTS_A, startedB: STARTS_B },
};

const RUN_NAMES = Record.keys(RUNS);
const EVENT_NAMES = Record.keys(EVENTS);

describe.each(RUN_NAMES)("a run that is %s", (name) => {
  it.each(EVENT_NAMES)("steps on %s", (event) => {
    const [run, ...commands] = MOVES[name][event] ?? [RUNS[name]];

    assert.deepEqual(step(RUNS[name], EVENTS[event]), { run, commands });
  });
});

const AT_WORK: ReadonlySet<RunState["state"]> = new Set([
  RUN_STATE.PROVISIONING,
  RUN_STATE.LAUNCHING,
  RUN_STATE.RUNNING,
  RUN_STATE.STOPPING,
]);

const NEWS_STATE = {
  [RUN_NEWS.FINISHED]: RUN_STATE.IDLE,
  [RUN_NEWS.FAILED]: RUN_STATE.FAILED,
  [RUN_NEWS.WAITING]: RUN_STATE.WAITING,
} as const;

function askedFor(command: RunCommand, before: RunState, event: RunEvent, after: RunState) {
  const changed = !isDeepStrictEqual(before, after);

  switch (command.kind) {
    case RUN_COMMAND.PROVISION:
      return changed && after.state === RUN_STATE.PROVISIONING;
    case RUN_COMMAND.LAUNCH:
      return changed && after.state === RUN_STATE.LAUNCHING;
    case RUN_COMMAND.DELIVER:
      return (
        (after.state === RUN_STATE.RUNNING &&
          (changed || event.kind === RUN_EVENT.MESSAGE_POSTED)) ||
        (after.state === RUN_STATE.LAUNCHING && event.kind === RUN_EVENT.RUNNER_ATTACHED)
      );
    case RUN_COMMAND.STOP:
      return before.state === RUN_STATE.RUNNING
        ? changed && command.turnId === before.turnId
        : changed && after.state === RUN_STATE.STOPPING && command.turnId === after.turnId;
    case RUN_COMMAND.RELEASE:
      return AT_WORK.has(before.state) && !AT_WORK.has(after.state);
    case RUN_COMMAND.ARM_TIMER:
      return changed && command.deadline.state === after.state;
    case RUN_COMMAND.TELL:
      return changed && after.state === NEWS_STATE[command.news];
    default:
      return command satisfies never;
  }
}

it("holds one open turn at most and asks only for what its state change needs", async () => {
  const orders = Arbitrary.array(Arbitrary.schema(Schema.Literals(EVENT_NAMES)), {
    maxLength: 60,
  });

  const result = await Effect.runPromise(
    Arbitrary.checkEffect(
      orders,
      (names) => {
        let run: RunState = RUNS.idle;
        let open: string | undefined;

        return names.every((name) => {
          const event = EVENTS[name];
          const before = run;
          const stepped = step(before, event);
          run = stepped.run;

          if (event.kind === RUN_EVENT.TURN_STARTED) open = event.turnId;

          if (event.kind === RUN_EVENT.TURN_ENDED && event.turnId === open) open = undefined;

          return (
            (run.state !== RUN_STATE.RUNNING || run.turnId === open) &&
            (run.state !== RUN_STATE.STOPPING || run.turnId === null || run.turnId === open) &&
            stepped.commands.every((command) => askedFor(command, before, event, stepped.run))
          );
        });
      },
      { runs: 2_000, size: 60, seed: "run-step" },
    ),
  );

  assert.equal(Arbitrary.formatCheckFailure(result), undefined);
});
