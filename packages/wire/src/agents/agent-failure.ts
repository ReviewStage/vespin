import { literalsReadingUnknown } from "../lenient-read.js";

export const AGENT_FAILURE = {
  MODEL: "model",
  SANDBOX: "sandbox",
  GITHUB: "github",
  ABANDONED: "abandoned",
  PROVIDER_KEY: "provider_key",
  MACHINE_SIGN_IN: "machine_sign_in",
  NOT_STARTED: "not_started",
  FAST_ON_OWN_KEY: "fast_own_key",
  FAST_NOT_ENABLED: "fast_not_enabled",
  CONTEXT_OVERFLOW: "context_overflow",
  SESSION_ENDED: "session_ended",
  RUNNER_LOST: "runner_lost",
  NO_PROGRESS: "no_progress",
  LINE_UNTAKEN: "line_untaken",
  PLAN_LIMIT: "plan_limit",
  REFUSAL: "refusal",
  CONNECTION_LOST: "connection_lost",
  PLAN_MISSING: "plan_missing",
  PLAN_SIGNED_OUT: "plan_signed_out",
  PLAN_UNREADABLE: "plan_unreadable",
  PLAN_UNREACHABLE: "plan_unreachable",
  PLAN_INELIGIBLE: "plan_ineligible",
  MODEL_NOT_IN_PLAN: "model_not_in_plan",
  CREDENTIAL_MISSING: "credential_missing",
  MACHINE_REMOVED: "machine_removed",
  MACHINE_AWAY: "machine_away",
  NOT_REACHED_HERE: "not_reached_here",
  MODES_UNSUPPORTED: "modes_unsupported",
  MODE_REFUSED: "mode_refused",
  HARNESS_MISSING: "harness_missing",
  DISK_FULL: "disk_full",
  OTHER: "other",
} as const;

export type AgentFailure = (typeof AGENT_FAILURE)[keyof typeof AGENT_FAILURE];

export const agentFailureSchema = literalsReadingUnknown(
  Object.values(AGENT_FAILURE),
  AGENT_FAILURE.OTHER,
);
