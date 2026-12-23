import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  CHECK_SUMMARY_WORDS,
  type PullRequestMarked,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import type { Glyph, MarkLook } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { CHECK_SUMMARY_LOOK } from "./pull-request-look.js";
import type { StatusTone } from "./tokens/status-tone.js";

export interface PullRequestChipLook {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly words: string;
  readonly after: MarkLook | undefined;
  readonly heard: string;
}

export function pullRequestChipLook(pullRequest: PullRequestMarked): PullRequestChipLook {
  const { checks = CHECK_SUMMARY.NONE } = pullRequest;
  const mark = pullRequestMarkState(pullRequest);
  const look = PULL_REQUEST_LOOK[mark];
  const standing = pullRequestMarkLabel(pullRequest);
  const number = `#${pullRequest.number}`;

  const settled =
    pullRequest.state === PULL_REQUEST_STATE.MERGED ||
    pullRequest.state === PULL_REQUEST_STATE.CLOSED;

  const after = settled ? undefined : CHECK_SUMMARY_LOOK[checks];

  const heardChecks = after === undefined ? "" : `, checks ${CHECK_SUMMARY_WORDS[checks]}`;

  return {
    glyph: look.symbol,
    tone: look.tone,
    words: mark === PULL_REQUEST_STATE.OPEN ? number : `${number} · ${standing}`,
    after,
    heard: `Pull request ${number}, ${standing.toLowerCase()}${heardChecks}`,
  };
}
