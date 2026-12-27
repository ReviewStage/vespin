import type { TurnFailure } from "@repo/features/turn-run";
import type { RunDeadline, RunFailure, RunWait } from "./run-state.js";

export const RUN_EVENT = {
  MESSAGE_POSTED: "message-posted",
  MACHINE_READY: "machine-ready",
  RUNNER_ATTACHED: "runner-attached",
  TURN_STARTED: "turn-started",
  TURN_ENDED: "turn-ended",
  STOP_ASKED: "stop-asked",
  DEADLINE_PASSED: "deadline-passed",
  MACHINE_LOST: "machine-lost",
  CAP_REACHED: "cap-reached",
  CAP_LIFTED: "cap-lifted",
} as const;

export type RunEvent =
  | { readonly kind: typeof RUN_EVENT.MESSAGE_POSTED }
  | { readonly kind: typeof RUN_EVENT.MACHINE_READY }
  | { readonly kind: typeof RUN_EVENT.RUNNER_ATTACHED }
  | { readonly kind: typeof RUN_EVENT.TURN_STARTED; readonly turnId: string }
  | {
      readonly kind: typeof RUN_EVENT.TURN_ENDED;
      readonly turnId: string;
      readonly failure: TurnFailure | null;
    }
  | { readonly kind: typeof RUN_EVENT.STOP_ASKED }
  | { readonly kind: typeof RUN_EVENT.DEADLINE_PASSED; readonly deadline: RunDeadline }
  | { readonly kind: typeof RUN_EVENT.MACHINE_LOST; readonly cause: RunFailure }
  | {
      readonly kind: typeof RUN_EVENT.CAP_REACHED;
      readonly reason: RunWait;
      readonly until: number;
    }
  | { readonly kind: typeof RUN_EVENT.CAP_LIFTED; readonly reason: RunWait };
