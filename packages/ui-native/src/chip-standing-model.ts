import { entityWordHeard } from "@repo/features/entity-kind";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { githubCommentLabel } from "@repo/features/mention-link";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import type { Glyph, MarkLook } from "./glyph.js";
import { ISSUE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import type { MarkdownChip } from "./markdown-model.js";
import type { StatusTone } from "./tokens/status-tone.js";

export interface StandingLook {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly name: string;
  readonly heard: string;
}

function standingMark(
  standing: LinkStanding | undefined,
): { readonly look: MarkLook; readonly key: string } | undefined {
  if (standing?.pullRequest !== undefined) {
    const { pullRequest } = standing;

    return {
      look: PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)],
      key: `#${pullRequest.number}`,
    };
  }

  if (standing?.issue !== undefined) {
    const { issue, title } = standing;

    return { look: ISSUE_LOOK[issue.state], key: `#${issue.number} ${title}` };
  }

  return undefined;
}

export function chipStanding(
  chip: MarkdownChip,
  standing: LinkStanding | undefined,
): StandingLook | undefined {
  const mark = standingMark(standing);

  if (chip.github === undefined || mark === undefined) return undefined;
  const name = githubCommentLabel(chip.github, mark.key);
  const word = entityWordHeard(chip.entity, name);
  const named = word === undefined ? name : `${word} ${name}`;
  const state = standing?.state;

  return {
    glyph: mark.look.symbol,
    tone: mark.look.tone,
    name,
    heard: state === undefined ? named : `${named}, ${state}`,
  };
}
