import { entityWordHeard } from "@repo/features/entity-kind";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { githubCommentLabel } from "@repo/features/mention-link";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
import type { Glyph } from "./glyph.js";
import { ISSUE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import type { MarkdownChip } from "./markdown-model.js";
import type { StatusTone } from "./tokens/status-tone.js";

export interface StandingLook {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly name: string;
  readonly heard: string;
}

function standingHeard(chip: MarkdownChip, name: string, state: string | undefined): string {
  const word = entityWordHeard(chip.entity, name);
  const named = word === undefined ? name : `${word} ${name}`;

  return state === undefined ? named : `${named}, ${state}`;
}

export function chipStanding(
  chip: MarkdownChip,
  linkStanding: (page: string) => LinkStanding | undefined,
): StandingLook | undefined {
  const page = chip.github;

  if (page === undefined) return undefined;
  const standing = linkStanding(page);

  if (standing?.pullRequest !== undefined) {
    const look = PULL_REQUEST_LOOK[pullRequestMarkState(standing.pullRequest)];
    const name = githubCommentLabel(page, `#${standing.pullRequest.number}`);

    return {
      glyph: look.symbol,
      tone: look.tone,
      name,
      heard: standingHeard(chip, name, standing.state),
    };
  }

  if (standing?.issue !== undefined) {
    const look = ISSUE_LOOK[standing.issue.state];
    const name = githubCommentLabel(page, `#${standing.issue.number} ${standing.title}`);

    return {
      glyph: look.symbol,
      tone: look.tone,
      name,
      heard: standingHeard(chip, name, standing.state),
    };
  }

  return undefined;
}
