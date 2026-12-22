import {
  type AgentPullRequest,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import type { LinkStanding } from "@repo/features/link-standing-model";
import {
  CHECK_SUMMARY_WORDS,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import type { Glyph, MarkLook } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { CHECK_SUMMARY_LOOK } from "./pull-request-look.js";
import type { StatusTone } from "./tokens/status-tone.js";

export type PullRequestChipFacts = Pick<AgentPullRequest, "number" | "state" | "checks" | "queued">;

export interface PullRequestChipLook {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly words: string;
  readonly after: MarkLook | undefined;
  readonly heard: string;
}

export function standingChipFacts(
  standing: LinkStanding | undefined,
): PullRequestChipFacts | undefined {
  const read = standing?.pullRequest;

  return read === undefined ? undefined : { ...read, checks: CHECK_SUMMARY.NONE };
}

export function pullRequestChipLook(pullRequest: PullRequestChipFacts): PullRequestChipLook {
  const mark = pullRequestMarkState(pullRequest);
  const look = PULL_REQUEST_LOOK[mark];
  const standing = pullRequestMarkLabel(pullRequest);
  const number = `#${pullRequest.number}`;

  const settled =
    pullRequest.state === PULL_REQUEST_STATE.MERGED ||
    pullRequest.state === PULL_REQUEST_STATE.CLOSED;

  const after = settled ? undefined : CHECK_SUMMARY_LOOK[pullRequest.checks];

  const heardChecks =
    after === undefined ? "" : `, checks ${CHECK_SUMMARY_WORDS[pullRequest.checks]}`;

  return {
    glyph: look.symbol,
    tone: look.tone,
    words: mark === PULL_REQUEST_STATE.OPEN ? number : `${number} · ${standing}`,
    after,
    heard: `Pull request ${number}, ${standing.toLowerCase()}${heardChecks}`,
  };
}
