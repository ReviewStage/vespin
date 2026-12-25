import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";

export const githubConnectionSchema = EffectSchema.Struct({
  connected: EffectSchema.Boolean,
  login: EffectSchema.NullOr(EffectSchema.String),
});

export const githubConnectAnswerSchema = EffectSchema.Struct({ url: EffectSchema.String });

export type GitHubConnection = typeof githubConnectionSchema.Type;

export const githubConnectClaimRequestSchema = EffectSchema.Struct({
  intent: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export const GITHUB_CONNECT_CLAIM = {
  CLAIMED: "claimed",
  OTHER_ACCOUNT: "other-account",
  EXPIRED: "expired",
} as const;

export type GitHubConnectClaim = (typeof GITHUB_CONNECT_CLAIM)[keyof typeof GITHUB_CONNECT_CLAIM];

export const githubConnectClaimAnswerSchema = EffectSchema.Struct({
  claim: literalsReadingUnknown(Object.values(GITHUB_CONNECT_CLAIM), GITHUB_CONNECT_CLAIM.EXPIRED),
});
