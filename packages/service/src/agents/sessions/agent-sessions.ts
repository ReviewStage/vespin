import type { BootFailure } from "@repo/features/agent-boot";
import { failureKind } from "@repo/runtime/effect";
import type { UserContent } from "ai";
import { Data, type Effect, Schema as EffectSchema } from "effect";
import type * as HttpClientError from "effect/http/HttpClientError";
import { RUN_TURN_ORIGIN, type RunTurnOrigin, TURN_TRIGGER, type TurnTrigger } from "../../core.js";

export const SESSION_TURN = {
  TYPED: "typed",
} as const;

export type SessionTurn = (typeof SESSION_TURN)[keyof typeof SESSION_TURN];

export const SESSION_TURN_KIND = {
  [SESSION_TURN.TYPED]: {
    origin: RUN_TURN_ORIGIN.TYPED,
    trigger: TURN_TRIGGER.ASK,
  },
} as const satisfies Record<
  SessionTurn,
  { readonly origin: RunTurnOrigin; readonly trigger: TurnTrigger }
>;

export type TypedTurn = typeof SESSION_TURN.TYPED;

export class SessionUnreachable extends Data.TaggedError("SessionUnreachable")<{
  readonly cause: HttpClientError.HttpClientError;
}> {}

export function describeUnreachable(failure: SessionUnreachable): string {
  const kind = failureKind(failure.cause);
  const status = failure.cause.response?.status;

  return status === undefined ? kind : `${kind} ${status}`;
}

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
} as const;

export type RuntimeRefusal = (typeof RUNTIME_REFUSAL)[keyof typeof RUNTIME_REFUSAL];

const SessionFailedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SESSION_SEND_OUTCOME.FAILED),
  status: EffectSchema.Number,
  planRefusal: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(PLAN_REFUSAL))),
  planResetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  planCapped: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  keyRefusal: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(KEY_REFUSAL))),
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

export interface SessionMessage<Turn extends SessionTurn = SessionTurn> {
  readonly conversationId: string;
  readonly turn: Turn;
  readonly spoken?: boolean;
  readonly message: string | UserContent;
  readonly timeZone?: string;
  readonly lineId?: string;
  readonly thread?: string;
}

export const MACHINE_UP = {
  READY: "ready",
  AWAITS_HOST: "awaits-host",
} as const;

export type MachineUp = (typeof MACHINE_UP)[keyof typeof MACHINE_UP];

export type MachineBoot =
  | SessionFailed
  | {
      readonly outcome: typeof SESSION_SEND_OUTCOME.ACCEPTED;
      readonly sessionId: string;
      readonly up: Effect.Effect<BootFailure | MachineUp>;
    };

export interface AgentSessions<Turn extends SessionTurn = SessionTurn> {
  readonly boot: (conversationId: string) => Effect.Effect<MachineBoot, SessionUnreachable>;
  readonly open: (
    message: SessionMessage<Turn>,
  ) => Effect.Effect<SessionOpened, SessionUnreachable>;
  readonly send: (
    sessionId: string,
    message: SessionMessage<Turn>,
  ) => Effect.Effect<SessionSent, SessionUnreachable>;
  cancel(sessionId: string, turnId: string): Effect.Effect<SessionCanceled, SessionUnreachable>;
  reset(sessionId: string): Effect.Effect<SessionReset, SessionUnreachable>;
}
