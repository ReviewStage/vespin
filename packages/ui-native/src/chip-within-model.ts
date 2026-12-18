import {
  ENTITY_KIND,
  type EntityKind,
  entityOfDestination,
  type KnownNames,
} from "@repo/features/entity-kind";
import { githubCommentOf, linkOf, readGitHubPage } from "@repo/features/link-grammar";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { PLACE_WITHIN, PLACE_WITHIN_WORDS, placeChipLook } from "@repo/features/place-chip-model";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import type { Glyph } from "./glyph.js";
import { LINK_TARGET, type MarkdownChip } from "./markdown-model.js";

export interface ChipWithin {
  readonly label: string;
  readonly glyph: Glyph;
  readonly href: string;
}

const WITHIN_KINDS: ReadonlySet<EntityKind> = new Set([
  ENTITY_KIND.COMMENT,
  ENTITY_KIND.PULL_REQUEST_THREAD,
]);

const NO_WITHIN: readonly ChipWithin[] = [];

function githubWithin(
  chip: MarkdownChip,
  page: string,
  standing: LinkStanding | undefined,
): readonly ChipWithin[] {
  const comment = githubCommentOf(page);
  const on = comment === undefined ? undefined : readGitHubPage(comment.page);

  if (comment === undefined || on === undefined || !("number" in on)) return NO_WITHIN;
  const key = `#${on.number}`;
  const name = standing?.title === undefined ? key : `${key} ${standing.title}`;

  return [
    {
      label: `${PLACE_WITHIN_WORDS[PLACE_WITHIN.ON]} ${name}`,
      glyph: ENTITY_GLYPH[chip.entity],
      href: comment.page,
    },
  ];
}

export function chipWithin(
  chip: MarkdownChip,
  known: KnownNames | undefined,
  standing: LinkStanding | undefined,
): readonly ChipWithin[] {
  if (chip.github !== undefined) return githubWithin(chip, chip.github, standing);

  const { target } = chip;

  if (target.kind !== LINK_TARGET.PLACE || known === undefined) return NO_WITHIN;

  if (!WITHIN_KINDS.has(chip.entity)) return NO_WITHIN;

  return placeChipLook(target.place, chip.name, known).within.map(
    ({ at, place: within, name }) => ({
      label: `${PLACE_WITHIN_WORDS[at]} ${name}`,
      glyph: ENTITY_GLYPH[entityOfDestination(within).kind],
      href: linkOf(within, target.workspace),
    }),
  );
}
