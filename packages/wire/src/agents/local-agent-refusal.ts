import { Schema as EffectSchema } from "effect";

export const LOCAL_AGENT_REFUSAL = {
  MAC_AWAY: "mac-away",
  CODEX: "codex",
  NO_HARNESS: "no-harness",
  CURSOR: "cursor",
  PREPARING: "preparing",
  SETUP_FAILED: "setup-failed",
  NOT_OWNER: "not-owner",
  GITHUB_SIGN_IN: "github-sign-in",
  PERMISSION_MODES: "permission-modes",
  PAUSED: "paused",
  VMS_UNAVAILABLE: "vms-unavailable",
  VMS_UNREPORTED: "vms-unreported",
} as const;

export type LocalAgentRefusal = (typeof LOCAL_AGENT_REFUSAL)[keyof typeof LOCAL_AGENT_REFUSAL];

export const localAgentRefusalSchema = EffectSchema.Literals(Object.values(LOCAL_AGENT_REFUSAL));
