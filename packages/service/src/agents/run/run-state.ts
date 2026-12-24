import type { BootFailure } from "@repo/features/agent-boot";
import type { TurnFailure } from "@repo/features/turn-run";

export const RUN_STATE = {
  IDLE: "idle",
  PROVISIONING: "provisioning",
  LAUNCHING: "launching",
  RUNNING: "running",
  WAITING: "waiting",
  STOPPING: "stopping",
  FAILED: "failed",
} as const;

export const RUN_WAIT = {
  MEMBER_CAP: "member-cap",
  PLAN_LIMIT: "plan-limit",
} as const;

export type RunWait = (typeof RUN_WAIT)[keyof typeof RUN_WAIT];

export type RunFailure = BootFailure | TurnFailure;

export type RunState =
  | { readonly state: typeof RUN_STATE.IDLE }
  | { readonly state: typeof RUN_STATE.PROVISIONING }
  | { readonly state: typeof RUN_STATE.LAUNCHING }
  | { readonly state: typeof RUN_STATE.RUNNING; readonly turnId: string }
  | {
      readonly state: typeof RUN_STATE.WAITING;
      readonly reason: RunWait;
      readonly until: number;
    }
  | { readonly state: typeof RUN_STATE.STOPPING; readonly turnId: string | null }
  | { readonly state: typeof RUN_STATE.FAILED; readonly cause: RunFailure };

export type RunDeadline =
  | { readonly state: typeof RUN_STATE.PROVISIONING }
  | { readonly state: typeof RUN_STATE.LAUNCHING }
  | { readonly state: typeof RUN_STATE.RUNNING; readonly turnId: string }
  | { readonly state: typeof RUN_STATE.WAITING; readonly until: number }
  | { readonly state: typeof RUN_STATE.STOPPING };
