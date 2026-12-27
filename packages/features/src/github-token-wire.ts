import { githubTokenSaveRequestSchema } from "@repo/wire/github-token";
import { Schema as EffectSchema, Option } from "effect";
import { PRODUCT_NAME } from "./product-name.js";

export {
  GITHUB_TOKEN_REJECTION,
  GITHUB_TOKEN_STATUS,
  type GitHubTokenAnswer,
  type GitHubTokenRejection,
  type GitHubTokenStatus,
  type GitHubTokenSummary,
  githubTokenAnswerSchema,
  githubTokenSaveRequestSchema,
} from "@repo/wire/github-token";

export const GITHUB_TOKEN_CREATE_URL = `https://github.com/settings/tokens/new?scopes=repo,read:org,workflow,read:user&description=${PRODUCT_NAME}`;

const readPastedToken = EffectSchema.decodeUnknownOption(githubTokenSaveRequestSchema.fields.token);

export function pastedTokenFits(pasted: string): boolean {
  return Option.isSome(readPastedToken(pasted));
}

const CLASSIC_HINT_PREFIX = "ghp_";

const HINT_TAIL_CHARS = 4;

export function pastedTokenHint(pasted: string): string {
  const token = pasted.trim();
  const prefix = token.startsWith(CLASSIC_HINT_PREFIX) ? CLASSIC_HINT_PREFIX : "";

  return `${prefix}…${token.slice(-HINT_TAIL_CHARS)}`;
}
