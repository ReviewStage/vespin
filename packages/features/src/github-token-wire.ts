import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Option } from "effect";
import { PRODUCT_NAME } from "./product-name.js";
import { countedNumber } from "./service-wire.js";

export const GITHUB_TOKEN_STATUS = {
  VERIFIED: "verified",
  INVALID: "invalid",
  UNREADABLE: "unreadable",
} as const;

export type GitHubTokenStatus = (typeof GITHUB_TOKEN_STATUS)[keyof typeof GITHUB_TOKEN_STATUS];

export const GITHUB_TOKEN_CREATE_URL = `https://github.com/settings/tokens/new?scopes=repo,read:org,workflow,read:user&description=${PRODUCT_NAME}`;

export const GITHUB_TOKEN_REJECTION = {
  FINE_GRAINED: "fine_grained",
  INVALID: "invalid",
  NO_REPO_SCOPE: "no_repo_scope",
  UNREACHABLE: "unreachable",
  TOO_MANY_TRIES: "too_many_tries",
} as const;

export type GitHubTokenRejection =
  (typeof GITHUB_TOKEN_REJECTION)[keyof typeof GITHUB_TOKEN_REJECTION];

const GITHUB_TOKEN_BOUNDS = {
  MIN_TOKEN_CHARS: 20,
  MAX_TOKEN_CHARS: 255,
} as const;

const githubTokenSummarySchema = EffectSchema.Struct({
  login: EffectSchema.String,
  hint: EffectSchema.String,
  status: literalsReadingUnknown(Object.values(GITHUB_TOKEN_STATUS), GITHUB_TOKEN_STATUS.VERIFIED),
  statusAt: countedNumber,
  addedAt: countedNumber,
  expiresAt: EffectSchema.NullOr(countedNumber),
});

export type GitHubTokenSummary = typeof githubTokenSummarySchema.Type;

export const githubTokenAnswerSchema = EffectSchema.Struct({
  token: EffectSchema.NullOr(githubTokenSummarySchema),
  rejected: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(GITHUB_TOKEN_REJECTION), GITHUB_TOKEN_REJECTION.INVALID),
  ),
});

export type GitHubTokenAnswer = typeof githubTokenAnswerSchema.Type;

export const githubTokenSaveRequestSchema = EffectSchema.Struct({
  token: EffectSchema.Trim.check(
    EffectSchema.isMinLength(GITHUB_TOKEN_BOUNDS.MIN_TOKEN_CHARS),
    EffectSchema.isMaxLength(GITHUB_TOKEN_BOUNDS.MAX_TOKEN_CHARS),
    EffectSchema.isPattern(/^\S+$/u),
  ),
});

const readPastedToken = EffectSchema.decodeUnknownOption(githubTokenSaveRequestSchema.fields.token);

export function pastedTokenFits(pasted: string): boolean {
  return Option.isSome(readPastedToken(pasted));
}

/** The prefix a classic token's hint keeps. */
const CLASSIC_HINT_PREFIX = "ghp_";

const HINT_TAIL_CHARS = 4;

/** The hint a member is shown of a token, as the service makes it: the classic prefix where it has it and its last four characters, as `ghp_…abcd`, never the token. */
export function pastedTokenHint(pasted: string): string {
  const token = pasted.trim();
  const prefix = token.startsWith(CLASSIC_HINT_PREFIX) ? CLASSIC_HINT_PREFIX : "";

  return `${prefix}…${token.slice(-HINT_TAIL_CHARS)}`;
}
