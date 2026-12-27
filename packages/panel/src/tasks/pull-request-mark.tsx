import { CHECK_SUMMARY } from "@repo/features/agent-wire";
import {
  CHECK_SUMMARY_WORDS,
  type PullRequestMarked,
  pullRequestMarkLabel,
  pullRequestMarkState,
} from "@repo/features/pull-request-model";
import { PULL_REQUEST_GLYPH } from "../entities/pull-request-glyph.js";
import { pullRequestNumberLabel } from "./agent-model.js";

function markHeard(pullRequest: PullRequestMarked): string {
  const standing = `Pull request ${pullRequestNumberLabel(pullRequest)}, ${pullRequestMarkLabel(pullRequest).toLowerCase()}`;

  return pullRequest.checks === CHECK_SUMMARY.FAILING
    ? `${standing}, checks ${CHECK_SUMMARY_WORDS[CHECK_SUMMARY.FAILING]}`
    : standing;
}

export function PullRequestMark({
  pullRequest,
  className,
}: {
  pullRequest: PullRequestMarked;
  className?: string;
}): React.JSX.Element {
  const state = pullRequestMarkState(pullRequest);
  const Glyph = PULL_REQUEST_GLYPH[state];

  return (
    <Glyph
      className={className === undefined ? "pull-request-mark" : `pull-request-mark ${className}`}
      data-pull-request-mark=""
      data-pull-request-state={state}
      role="img"
      aria-label={markHeard(pullRequest)}
    />
  );
}
