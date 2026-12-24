import { BOOT_FAILURE } from "@repo/features/agent-boot";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { RUN_EVENT, type RunEvent } from "./run-event.js";
import {
  RUN_STATE,
  type RunDeadline,
  type RunFailure,
  type RunState,
  type RunWait,
} from "./run-state.js";

export const RUN_COMMAND = {
  PROVISION: "provision",
  LAUNCH: "launch",
  DELIVER: "deliver",
  STOP: "stop",
  RELEASE: "release",
  ARM_TIMER: "arm-timer",
  TELL: "tell",
} as const;

export const RUN_NEWS = {
  FINISHED: "finished",
  FAILED: "failed",
  WAITING: "waiting",
} as const;

type RunNews = (typeof RUN_NEWS)[keyof typeof RUN_NEWS];

export type RunCommand =
  | { readonly kind: typeof RUN_COMMAND.PROVISION }
  | { readonly kind: typeof RUN_COMMAND.LAUNCH }
  | { readonly kind: typeof RUN_COMMAND.DELIVER }
  | { readonly kind: typeof RUN_COMMAND.STOP; readonly turnId: string }
  | { readonly kind: typeof RUN_COMMAND.RELEASE }
  | { readonly kind: typeof RUN_COMMAND.ARM_TIMER; readonly deadline: RunDeadline }
  | { readonly kind: typeof RUN_COMMAND.TELL; readonly news: RunNews };

export interface RunStep {
  readonly run: RunState;
  readonly commands: readonly RunCommand[];
}

const PROVISION: RunCommand = { kind: RUN_COMMAND.PROVISION };
const LAUNCH: RunCommand = { kind: RUN_COMMAND.LAUNCH };
const DELIVER: RunCommand = { kind: RUN_COMMAND.DELIVER };
const RELEASE: RunCommand = { kind: RUN_COMMAND.RELEASE };

function armTimer(deadline: RunDeadline): RunCommand {
  return { kind: RUN_COMMAND.ARM_TIMER, deadline };
}

function tell(news: RunNews): RunCommand {
  return { kind: RUN_COMMAND.TELL, news };
}

function stopTurn(turnId: string): RunCommand {
  return { kind: RUN_COMMAND.STOP, turnId };
}

function stay(run: RunState, commands: readonly RunCommand[] = []): RunStep {
  return { run, commands };
}

function provision(): RunStep {
  const run = { state: RUN_STATE.PROVISIONING } as const;

  return { run, commands: [PROVISION, armTimer(run)] };
}

function launch(): RunStep {
  const run = { state: RUN_STATE.LAUNCHING } as const;

  return { run, commands: [LAUNCH, armTimer(run)] };
}

function start(turnId: string): RunStep {
  const run = { state: RUN_STATE.RUNNING, turnId } as const;

  return { run, commands: [DELIVER, armTimer(run)] };
}

function wait(reason: RunWait, until: number, held: readonly RunCommand[]): RunStep {
  return {
    run: { state: RUN_STATE.WAITING, reason, until },
    commands: [...held, armTimer({ state: RUN_STATE.WAITING, until }), tell(RUN_NEWS.WAITING)],
  };
}

function stop(turnId: string | null): RunStep {
  return {
    run: { state: RUN_STATE.STOPPING, turnId },
    commands: [
      ...(turnId === null ? [] : [stopTurn(turnId)]),
      armTimer({ state: RUN_STATE.STOPPING }),
    ],
  };
}

function rest(commands: readonly RunCommand[]): RunStep {
  return { run: { state: RUN_STATE.IDLE }, commands };
}

function fail(cause: RunFailure, commands: readonly RunCommand[]): RunStep {
  return {
    run: { state: RUN_STATE.FAILED, cause },
    commands: [...commands, tell(RUN_NEWS.FAILED)],
  };
}

function messagePosted(run: RunState): RunStep {
  switch (run.state) {
    case RUN_STATE.IDLE:
    case RUN_STATE.STOPPING:
    case RUN_STATE.FAILED:
      return provision();
    case RUN_STATE.RUNNING:
      return stay(run, [DELIVER]);
    case RUN_STATE.PROVISIONING:
    case RUN_STATE.LAUNCHING:
    case RUN_STATE.WAITING:
      return stay(run);
    default:
      return run satisfies never;
  }
}

function turnStarted(run: RunState, turnId: string): RunStep {
  if (run.state !== RUN_STATE.RUNNING && run.state !== RUN_STATE.STOPPING) return start(turnId);

  if (run.turnId === turnId) return stay(run);

  return run.state === RUN_STATE.STOPPING ? stop(turnId) : start(turnId);
}

function turnEnded(run: RunState, turnId: string, failure: RunFailure | null): RunStep {
  if (run.state !== RUN_STATE.RUNNING && run.state !== RUN_STATE.STOPPING) return stay(run);

  if (run.turnId !== turnId) return stay(run);

  if (run.state === RUN_STATE.STOPPING) return rest([RELEASE]);

  return failure === null ? rest([RELEASE, tell(RUN_NEWS.FINISHED)]) : fail(failure, [RELEASE]);
}

function stopAsked(run: RunState): RunStep {
  switch (run.state) {
    case RUN_STATE.PROVISIONING:
      return rest([RELEASE]);
    case RUN_STATE.LAUNCHING:
      return stop(null);
    case RUN_STATE.RUNNING:
      return stop(run.turnId);
    case RUN_STATE.WAITING:
      return rest([]);
    case RUN_STATE.IDLE:
    case RUN_STATE.STOPPING:
    case RUN_STATE.FAILED:
      return stay(run);
    default:
      return run satisfies never;
  }
}

function deadlinePassed(run: RunState, deadline: RunDeadline): RunStep {
  switch (deadline.state) {
    case RUN_STATE.PROVISIONING:
    case RUN_STATE.LAUNCHING:
      return run.state === deadline.state ? fail(BOOT_FAILURE.NO_RESPONSE, [RELEASE]) : stay(run);
    case RUN_STATE.RUNNING:
      return run.state === RUN_STATE.RUNNING && run.turnId === deadline.turnId
        ? fail(TURN_FAILURE.DEADLINE, [stopTurn(run.turnId), RELEASE])
        : stay(run);
    case RUN_STATE.WAITING:
      return run.state === RUN_STATE.WAITING && run.until === deadline.until
        ? provision()
        : stay(run);
    case RUN_STATE.STOPPING:
      return run.state === RUN_STATE.STOPPING ? rest([RELEASE]) : stay(run);
    default:
      return deadline satisfies never;
  }
}

function machineLost(run: RunState, cause: RunFailure): RunStep {
  switch (run.state) {
    case RUN_STATE.PROVISIONING:
    case RUN_STATE.LAUNCHING:
    case RUN_STATE.RUNNING:
      return fail(cause, []);
    case RUN_STATE.STOPPING:
      return rest([]);
    case RUN_STATE.IDLE:
    case RUN_STATE.WAITING:
    case RUN_STATE.FAILED:
      return stay(run);
    default:
      return run satisfies never;
  }
}

function capReached(run: RunState, reason: RunWait, until: number): RunStep {
  switch (run.state) {
    case RUN_STATE.PROVISIONING:
    case RUN_STATE.LAUNCHING:
    case RUN_STATE.RUNNING:
      return wait(reason, until, [RELEASE]);
    case RUN_STATE.WAITING:
      return run.reason === reason && run.until === until ? stay(run) : wait(reason, until, []);
    case RUN_STATE.IDLE:
    case RUN_STATE.STOPPING:
    case RUN_STATE.FAILED:
      return stay(run);
    default:
      return run satisfies never;
  }
}

export function step(run: RunState, event: RunEvent): RunStep {
  switch (event.kind) {
    case RUN_EVENT.MESSAGE_POSTED:
      return messagePosted(run);
    case RUN_EVENT.MACHINE_READY:
      return run.state === RUN_STATE.PROVISIONING ? launch() : stay(run);
    case RUN_EVENT.RUNNER_ATTACHED:
      return stay(run, run.state === RUN_STATE.LAUNCHING ? [DELIVER] : []);
    case RUN_EVENT.TURN_STARTED:
      return turnStarted(run, event.turnId);
    case RUN_EVENT.TURN_ENDED:
      return turnEnded(run, event.turnId, event.failure);
    case RUN_EVENT.STOP_ASKED:
      return stopAsked(run);
    case RUN_EVENT.DEADLINE_PASSED:
      return deadlinePassed(run, event.deadline);
    case RUN_EVENT.MACHINE_LOST:
      return machineLost(run, event.cause);
    case RUN_EVENT.CAP_REACHED:
      return capReached(run, event.reason, event.until);
    case RUN_EVENT.CAP_LIFTED:
      return run.state === RUN_STATE.WAITING && run.reason === event.reason
        ? provision()
        : stay(run);
    default:
      return event satisfies never;
  }
}
