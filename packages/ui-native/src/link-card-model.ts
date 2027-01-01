import { ENTITY_KIND, entityKindName } from "@repo/features/entity-kind";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { githubCommentLabel } from "@repo/features/mention-link";
import { lineCountsHeard } from "./line-counts-model.js";
import { LINK_TARGET, type MarkdownChip } from "./markdown-model.js";

export interface LinkCardFacts {
  readonly key?: string | undefined;
  readonly line: string;
  readonly title: string;
  readonly lines: { readonly additions: number; readonly deletions: number } | undefined;
  readonly heard: string;
}

function placeLine(chip: MarkdownChip): string {
  if (chip.entity !== ENTITY_KIND.LINK || chip.target.kind !== LINK_TARGET.WEB) {
    return entityKindName(chip.entity);
  }

  return URL.canParse(chip.target.href)
    ? new URL(chip.target.href).host
    : entityKindName(chip.entity);
}

export function linkCardFacts(
  chip: MarkdownChip,
  { name, heard }: { readonly name: string; readonly heard: string },
  standing: LinkStanding | undefined,
): LinkCardFacts {
  const numbered = standing?.pullRequest ?? standing?.issue;

  if (chip.github !== undefined && standing !== undefined && numbered !== undefined) {
    const key = githubCommentLabel(chip.github, `#${numbered.number}`);
    const line = standing.state === undefined ? key : `${key} · ${standing.state}`;
    const lines = standing.pullRequest?.lines;
    const titled = standing.pullRequest === undefined ? heard : `${heard}, ${standing.title}`;

    return {
      key,
      line,
      title: standing.title,
      lines,
      heard:
        lines === undefined
          ? titled
          : `${titled}, ${lineCountsHeard(lines.additions, lines.deletions)}`,
    };
  }

  if (chip.written !== undefined && chip.written !== name) {
    return {
      key: name,
      line: name,
      title: chip.written,
      lines: undefined,
      heard: `${heard}, ${chip.written}`,
    };
  }

  const line = placeLine(chip);

  return { line, title: name, lines: undefined, heard: `${heard}, ${line}` };
}
