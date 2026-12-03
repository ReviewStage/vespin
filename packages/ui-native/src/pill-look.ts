// pill-look.ts -- what a pill in `PillField`'s words draws and is heard as: a mention as its chip in a message reads it, a file's marker as the file it names.

import { isPictureName } from "@repo/features/file-marker";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { PILL_KIND, type Pill } from "@repo/features/pill-words";
import { CHIP_MARK, type ChipMarkOf } from "./chip-mark-model.js";
import { chipStanding } from "./chip-standing-model.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { GLYPH, type Glyph } from "./glyph.js";
import {
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
} from "./manager-face-look.js";
import {
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownChip,
  type MarkdownReading,
  markdownBlocks,
} from "./markdown-model.js";
import type { StatusTone } from "./tokens/status-tone.js";

/** A pill's glyph and words, and what VoiceOver hears for it. */
interface PillLook {
  /** The tone its glyph stands in, a GitHub page's state's; none stands it in the pill's own glyph ink. */
  readonly tone?: StatusTone | undefined;
  readonly words: string;
  /** The asset catalog's name of what leads its words: its kind's glyph, or a Manager's face (`managerFaceAsset`). */
  readonly glyph: Glyph | string;
  readonly heard: string;
  /** A Manager's emoji, which leads its words on its disc in the glyph's place, the disc in its fill's light and dark shades (`managerFaceFill`); none for any other pill. */
  readonly emoji?: string | undefined;
  readonly emojiFill?: string | undefined;
  readonly emojiFillDark?: string | undefined;
  /** The hairline the disc stands inside in the light (`managerFaceEdge`); the dark draws none. */
  readonly emojiEdge?: string | undefined;
}

/** The glyph a mention leads with where its link reads as no chip of ours. */
const LINK_GLYPH = GLYPH.GLOBE;

/** What leads a chip's words in a pill: a file's type icon; a Manager's face, at rest, since a field's words stand still, where the app holds one, its emoji on its disc where it wears one; else its kind's glyph. */
function chipLead(
  chip: MarkdownChip,
  markOf: ChipMarkOf | undefined,
): Pick<PillLook, "glyph" | "emoji" | "emojiFill" | "emojiFillDark" | "emojiEdge"> {
  const mark = chip.of === undefined ? undefined : markOf?.(chip.of);

  // Note that a file's type icon is the asset catalog's picture in its ink, which the pill draws as it stands, as it draws a Manager's face.
  if (mark?.kind === CHIP_MARK.FILE) return { glyph: mark.asset };

  if (mark?.kind !== CHIP_MARK.MANAGER) return { glyph: ENTITY_GLYPH[chip.entity] };

  // Note that a Lucide face leads the pill as its glyph, in the pill's own ink, since a pill's glyph takes no color of its own.
  const glyph = managerFaceGlyph(mark.face) ?? managerFaceAsset(mark.face, false);

  if (mark.face.emoji === undefined || mark.face.glyph !== undefined) return { glyph };

  return {
    glyph,
    emoji: mark.face.emoji,
    emojiFill: managerFaceFill(mark.face, false),
    emojiFillDark: managerFaceFill(mark.face, true),
    emojiEdge: managerFaceEdge(false),
  };
}

/**
 * A mention's look, read from its Markdown as a sent message reads it
 * (`markdownBlocks`), so a pill and the chip it becomes once sent say the
 * same: a date its day, a pull request its number and title, each kind its
 * own glyph, a Manager its face, and a GitHub page, once GitHub has answered
 * for it (`linkStanding`), its state's mark and words, as the chip draws
 * them. A link that reads as no chip keeps the name it was written with.
 */
function mentionLook(
  pill: Extract<Pill, { readonly kind: typeof PILL_KIND.MENTION }>,
  reading: MarkdownReading,
  markOf: ChipMarkOf | undefined,
  linkStanding: ((page: string) => LinkStanding | undefined) | undefined,
): PillLook {
  const [block] = markdownBlocks(pill.markdown, reading);
  const run = block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? block.runs[0] : undefined;

  if (run?.kind !== MARKDOWN_RUN.CHIP)
    return { words: pill.name, glyph: LINK_GLYPH, heard: pill.name };
  const standing = linkStanding === undefined ? undefined : chipStanding(run.chip, linkStanding);

  if (standing !== undefined)
    return {
      words: standing.name,
      glyph: standing.glyph,
      heard: standing.heard,
      tone: standing.tone,
    };

  return { words: run.chip.name, ...chipLead(run.chip, markOf), heard: run.chip.heard };
}

/** What a pill draws and is heard as: a mention as its chip, a GitHub page's as it stands where `linkStanding` reads it, a picture or a file by its name and glyph; a Manager's by its face where `markOf` holds it. */
export function pillLook(
  pill: Pill,
  reading: MarkdownReading,
  markOf?: ChipMarkOf,
  linkStanding?: (page: string) => LinkStanding | undefined,
): PillLook {
  if (pill.kind === PILL_KIND.MENTION) return mentionLook(pill, reading, markOf, linkStanding);

  return {
    words: pill.name,
    glyph: isPictureName(pill.name) ? GLYPH.IMAGE : GLYPH.FILE,
    heard: pill.name,
  };
}
