import {
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  type CheckSummary,
  PULL_REQUEST_STATE,
  REVIEW_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { GITHUB_LINE_MARK, type GitHubLineMark } from "@repo/features/transcript-lines";
import { GLYPH, type MarkLook } from "./glyph.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { STATUS_TONE } from "./tokens/status-tone.js";

export const CHECK_LOOK = {
  [CHECK_STATE.FAILED]: { symbol: GLYPH.REMOVE, tone: STATUS_TONE.DANGER },
  [CHECK_STATE.PENDING]: { symbol: GLYPH.CHECK_RUNNING, tone: STATUS_TONE.NEUTRAL },
  [CHECK_STATE.PASSED]: { symbol: GLYPH.CHECK, tone: STATUS_TONE.COMPLETE },
  [CHECK_STATE.SKIPPED]: { symbol: GLYPH.CHECK_SKIPPED, tone: STATUS_TONE.NEUTRAL },
} as const satisfies Record<CheckState, MarkLook>;

export const CHECK_SUMMARY_LOOK = {
  [CHECK_SUMMARY.FAILING]: CHECK_LOOK[CHECK_STATE.FAILED],
  [CHECK_SUMMARY.PENDING]: CHECK_LOOK[CHECK_STATE.PENDING],
  [CHECK_SUMMARY.PASSING]: CHECK_LOOK[CHECK_STATE.PASSED],
  [CHECK_SUMMARY.NONE]: undefined,
} as const satisfies Record<CheckSummary, MarkLook | undefined>;

export const REVIEW_LOOK = {
  [REVIEW_STATE.APPROVED]: { symbol: GLYPH.CHECK, tone: STATUS_TONE.COMPLETE },
  [REVIEW_STATE.CHANGES_REQUESTED]: { symbol: GLYPH.CHANGES, tone: STATUS_TONE.DANGER },
  [REVIEW_STATE.DISMISSED]: { symbol: GLYPH.CHECK_SKIPPED, tone: STATUS_TONE.NEUTRAL },
  [REVIEW_STATE.COMMENTED]: { symbol: GLYPH.COMMENT, tone: STATUS_TONE.NEUTRAL },
  [REVIEW_STATE.REQUESTED]: { symbol: GLYPH.STATUS, tone: STATUS_TONE.ATTENTION },
} as const satisfies Record<ReviewState, MarkLook>;

export function githubLineLook(mark: GitHubLineMark): MarkLook {
  switch (mark.kind) {
    case GITHUB_LINE_MARK.REVIEW:
      return REVIEW_LOOK[mark.review];
    case GITHUB_LINE_MARK.COMMENT:
      return REVIEW_LOOK[REVIEW_STATE.COMMENTED];
    case GITHUB_LINE_MARK.CHECKS:
      return CHECK_LOOK[mark.checks];
    case GITHUB_LINE_MARK.MERGED:
      return PULL_REQUEST_LOOK[PULL_REQUEST_STATE.MERGED];
    case GITHUB_LINE_MARK.CLOSED:
      return PULL_REQUEST_LOOK[PULL_REQUEST_STATE.CLOSED];
  }
}
