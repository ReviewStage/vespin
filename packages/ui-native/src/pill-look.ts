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

interface PillLook {
  readonly tone?: StatusTone | undefined;
  readonly words: string;
  readonly glyph: Glyph | string;
  readonly heard: string;
  readonly emoji?: string | undefined;
  readonly emojiFill?: string | undefined;
  readonly emojiFillDark?: string | undefined;
  readonly emojiEdge?: string | undefined;
}

const LINK_GLYPH = GLYPH.GLOBE;

function chipLead(
  chip: MarkdownChip,
  markOf: ChipMarkOf | undefined,
): Pick<PillLook, "glyph" | "emoji" | "emojiFill" | "emojiFillDark" | "emojiEdge"> {
  const mark = chip.of === undefined ? undefined : markOf?.(chip.of);

  if (mark?.kind === CHIP_MARK.FILE) return { glyph: mark.asset };

  if (mark?.kind !== CHIP_MARK.MANAGER) return { glyph: ENTITY_GLYPH[chip.entity] };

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
