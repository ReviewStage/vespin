import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const GITHUB_WAKE = {
  REVIEW: "review",
  COMMENT: "comment",
  CHECK_FAILED: "check_failed",
  CHECKS_FINISHED: "checks_finished",
  DEQUEUED: "dequeued",
  CLOSED: "closed",
} as const;

export type GitHubWake = (typeof GITHUB_WAKE)[keyof typeof GITHUB_WAKE];

export const GITHUB_WAKE_LIST: readonly GitHubWake[] = Object.values(GITHUB_WAKE);

export const GITHUB_WAKES_LABEL = "Wake agents on GitHub activity";

const GITHUB_WAKES_OFF_MAX = 32;

const GITHUB_WAKE_ID_MAX_CHARS = 64;

export const githubWakesOffJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(GITHUB_WAKE_ID_MAX_CHARS))).check(
    Schema.isMaxLength(GITHUB_WAKES_OFF_MAX),
  ),
);

const decodeWakesOff = Schema.decodeUnknownOption(githubWakesOffJson);

const encodeWakesOff = Schema.encodeSync(githubWakesOffJson);

function isGitHubWake(id: string): id is GitHubWake {
  return GITHUB_WAKE_LIST.some((wake) => wake === id);
}

export function isGitHubWakesOffJson(value: UnparsedWireValue): value is string {
  return Option.isSome(decodeWakesOff(value));
}

export function githubWakesOffFrom(value: UnparsedWireValue): readonly GitHubWake[] {
  const ids: readonly string[] = Option.getOrElse(decodeWakesOff(value), () => []);

  return [...new Set(ids.filter(isGitHubWake))];
}

export function githubWakesOffWith(
  stored: UnparsedWireValue,
  wake: GitHubWake,
  on: boolean,
): string {
  const ids: readonly string[] = Option.getOrElse(decodeWakesOff(stored), () => []);
  const held = ids.filter((id) => id !== wake);

  return encodeWakesOff(on ? held : [...held, wake].sort());
}
