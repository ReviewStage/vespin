import type { BootFailure } from "@repo/features/agent-boot";
import { modelProviderSchema } from "@repo/features/models-wire";
import type { UserContent } from "ai";
import { type Effect, Schema as EffectSchema } from "effect";

export const SESSION_SEND_OUTCOME = {
  ACCEPTED: "accepted",
  RETIRED: "retired",
  NOT_READY: "not_ready",
  FAILED: "failed",
} as const;

export const PLAN_REFUSAL = {
  NONE: "none",
  SIGNED_OUT: "signed_out",
  UNREADABLE: "unreadable",
  UNREACHABLE: "unreachable",
  LIMIT_REACHED: "limit_reached",
  INELIGIBLE: "ineligible",
} as const;

export type PlanRefusal = (typeof PLAN_REFUSAL)[keyof typeof PLAN_REFUSAL];

export const KEY_REFUSAL = {
  MISSING: "missing",
  UNREADABLE: "unreadable",
  GATEWAY_UNREACHED: "gateway_unreached",
} as const;

export type KeyRefusal = (typeof KEY_REFUSAL)[keyof typeof KEY_REFUSAL];

export const RUNTIME_REFUSAL = {
  NOT_HERE: "not_here",
  ENDED: "ended",
  DEVICE_REMOVED: "device_removed",
  DEVICE_AWAY: "device_away",
  MODES_UNSUPPORTED: "modes_unsupported",
  MODE_REFUSED: "mode_refused",
  HARNESS_MISSING: "harness_missing",
} as const;

export type RuntimeRefusal = (typeof RUNTIME_REFUSAL)[keyof typeof RUNTIME_REFUSAL];

const SessionFailedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SESSION_SEND_OUTCOME.FAILED),
  status: EffectSchema.Number,
  planRefusal: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(PLAN_REFUSAL))),
  planResetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  planCapped: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  keyRefusal: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(KEY_REFUSAL))),
  provider: EffectSchema.optionalKey(modelProviderSchema),
  runtimeRefusal: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(RUNTIME_REFUSAL))),
});

type SessionFailed = typeof SessionFailedSchema.Type;

type SessionOpened =
  | { readonly outcome: typeof SESSION_SEND_OUTCOME.ACCEPTED; readonly sessionId: string }
  | SessionFailed;

type SessionSent =
  | {
      readonly outcome: typeof SESSION_SEND_OUTCOME.ACCEPTED;
      readonly sessionId: string;
      readonly deliveryId: string;
    }
  | { readonly outcome: typeof SESSION_SEND_OUTCOME.RETIRED }
  | { readonly outcome: typeof SESSION_SEND_OUTCOME.NOT_READY }
  | SessionFailed;

export const SESSION_CANCEL_OUTCOME = {
  ACCEPTED: "accepted",
  NO_ACTIVE_TURN: "no_active_turn",
  FAILED: "failed",
} as const;

type SessionCanceled =
  | { readonly outcome: typeof SESSION_CANCEL_OUTCOME.ACCEPTED }
  | { readonly outcome: typeof SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN }
  | {
      readonly outcome: typeof SESSION_CANCEL_OUTCOME.FAILED;
      readonly status: number;
      readonly runtimeRefusal?: RuntimeRefusal;
    };

export const SESSION_RESET_OUTCOME = {
  RESET: "reset",
  NO_ACTIVE_SESSION: "no_active_session",
  FAILED: "failed",
} as const;

type SessionReset =
  | { readonly outcome: typeof SESSION_RESET_OUTCOME.RESET }
  | { readonly outcome: typeof SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION }
  | {
      readonly outcome: typeof SESSION_RESET_OUTCOME.FAILED;
      readonly status: number;
      readonly runtimeRefusal?: RuntimeRefusal;
    };

export interface SessionMessage {
  readonly conversationId: string;
  readonly spoken?: boolean;
  readonly message: string | UserContent;
  readonly timeZone?: string;
  readonly lineId?: string;
  readonly turnId?: string;
}

export const MACHINE_UP = {
  READY: "ready",
  AWAITS_HOST: "awaits-host",
  AWAITS_IMAGE: "awaits-image",
  BOOT_ENDED: "boot-ended",
} as const;

export type MachineUp = (typeof MACHINE_UP)[keyof typeof MACHINE_UP];

export interface StartLimited {
  readonly retryAfterSeconds: number;
  readonly said: string;
}

export type MachineBoot =
  | SessionFailed
  | {
      readonly outcome: typeof SESSION_SEND_OUTCOME.ACCEPTED;
      readonly sessionId: string;
      readonly up: Effect.Effect<BootFailure | MachineUp | StartLimited>;
    };

export interface AgentSessions {
  readonly boot: (conversationId: string, attempt: number) => Effect.Effect<MachineBoot>;
  readonly open: (message: SessionMessage) => Effect.Effect<SessionOpened>;
  readonly send: (sessionId: string, message: SessionMessage) => Effect.Effect<SessionSent>;
  cancel(sessionId: string, turnId: string): Effect.Effect<SessionCanceled>;
  reset(sessionId: string): Effect.Effect<SessionReset>;
}
