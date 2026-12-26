import { Schema as EffectSchema } from "effect";
import { LEGACY_APP_WORD, literalsReadingLegacy } from "../legacy-app-word.js";

export const AGENT_PAYER = {
  CLAUDE_SUBSCRIPTION: "claude_plan",
  CHATGPT_SUBSCRIPTION: "chatgpt_plan",
  GEMINI_SUBSCRIPTION: "gemini_plan",
  API_KEY: "api_key",
  APP: "app",
  MAC_SIGN_IN: "mac_sign_in",
} as const;

export const AGENT_CREDENTIAL_SOURCE = {
  OWNER: "owner",
  WORKSPACE: "workspace",
} as const;

export type AgentCredentialSource =
  (typeof AGENT_CREDENTIAL_SOURCE)[keyof typeof AGENT_CREDENTIAL_SOURCE];

export const agentCredentialSourceSchema = EffectSchema.Literals(
  Object.values(AGENT_CREDENTIAL_SOURCE),
);

export const agentPayerSchema = literalsReadingLegacy(
  Object.values(AGENT_PAYER),
  LEGACY_APP_WORD,
  AGENT_PAYER.APP,
);
