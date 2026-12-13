import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { FIRING_MARK } from "@repo/features/automation-firing-mark";
import { isPictureName } from "@repo/features/file-marker";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { PILL_KIND, type Pill } from "@repo/features/pill-words";
import { identityLetter } from "@repo/features/workspace-tile";
import { Predicate } from "effect";
import { CHIP_MARK, type ChipMarkOf } from "./chip-mark-model.js";
import { chipStanding } from "./chip-standing-model.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { firingLook } from "./firing-look.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INTEGRATION_MARK_ASSET, LINK_SITE_MARK_ASSET } from "./integration-marks.js";
import {
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import { BRAND_MARK_ASSET, HARNESS_MARK_ASSET } from "./mark-look.js";
import {
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownChip,
  type MarkdownReading,
  markdownBlocks,
} from "./markdown-model.js";
import type { NativePill } from "./pill-field-native.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import type { StatusTone } from "./tokens/status-tone.js";
import { tileHue } from "./workspace-tile-model.js";

const FACE_PICTURE_PX = 64;

interface PillLook {
  readonly tone?: StatusTone | undefined;
  readonly tintLight?: string | undefined;
  readonly tintDark?: string | undefined;
  readonly words: string;
  readonly glyph: Glyph | string;
  readonly heard: string;
  readonly thumbnail?: string | undefined;
  readonly emoji?: string | undefined;
  readonly emojiFill?: string | undefined;
  readonly emojiFillDark?: string | undefined;
  readonly emojiEdge?: string | undefined;
  readonly faceLetter?: string | undefined;
  readonly faceHue?: string | undefined;
  readonly faceHueDark?: string | undefined;
  readonly faceInk?: string | undefined;
  readonly facePicture?: string | undefined;
  readonly faceRound?: boolean | undefined;
}

const LINK_GLYPH = GLYPH.GLOBE;

function facePictureOf(picture: string | undefined): string | undefined {
  const pinned = pinnedPictureUrl(picture);

  return pinned === undefined ? undefined : accountPictureAt(pinned, FACE_PICTURE_PX);
}

function chipLead(
  chip: MarkdownChip,
  markOf: ChipMarkOf | undefined,
): Omit<PillLook, "words" | "heard"> {
  const mark = chip.of === undefined ? undefined : markOf?.(chip.of);

  switch (mark?.kind) {
    case CHIP_MARK.FILE:
      return { glyph: mark.asset };
    case CHIP_MARK.GLYPH:
    case CHIP_MARK.MACHINE:
      return { glyph: mark.glyph, tone: mark.tone };
    case CHIP_MARK.HARNESS:
      return { glyph: HARNESS_MARK_ASSET[mark.harness] };
    case CHIP_MARK.PROVIDER:
      return { glyph: INTEGRATION_MARK_ASSET[mark.provider] };
    case CHIP_MARK.SITE:
      return { glyph: LINK_SITE_MARK_ASSET[mark.site] };
    case CHIP_MARK.BRAND:
      return { glyph: BRAND_MARK_ASSET };
    case CHIP_MARK.AUTOMATION:
      return mark.firing.kind === FIRING_MARK.PROVIDER
        ? { glyph: INTEGRATION_MARK_ASSET[mark.firing.provider] }
        : { glyph: firingLook(mark.firing).symbol };
    case CHIP_MARK.APP_ICON:
      return Predicate.isString(mark.icon)
        ? { glyph: GLYPH.APP, thumbnail: mark.icon }
        : { glyph: GLYPH.APP };
    case CHIP_MARK.FACE:
      return {
        glyph: ENTITY_GLYPH[chip.entity],
        faceLetter: identityLetter(mark.name),
        faceHue: tileHue(mark.name, false),
        faceHueDark: tileHue(mark.name, true),
        faceInk: ON_IDENTITY,
        facePicture: facePictureOf(mark.picture),
        faceRound: true,
      };
    case CHIP_MARK.TILE:
      return {
        glyph: ENTITY_GLYPH[chip.entity],
        faceLetter: identityLetter(mark.workspace.name),
        faceHue: tileHue(mark.workspace.id, false),
        faceHueDark: tileHue(mark.workspace.id, true),
        faceInk: ON_IDENTITY,
        facePicture: mark.workspace.photo ?? facePictureOf(mark.workspace.picture),
        faceRound: false,
      };
    case CHIP_MARK.MANAGER: {
      const glyph = managerFaceGlyph(mark.face) ?? managerFaceAsset(mark.face, false);

      if (mark.face.glyph !== undefined) {
        return {
          glyph,
          tintLight: managerFaceInk(mark.face, false, ""),
          tintDark: managerFaceInk(mark.face, true, ""),
        };
      }

      if (mark.face.emoji === undefined) return { glyph };

      return {
        glyph,
        emoji: mark.face.emoji,
        emojiFill: managerFaceFill(mark.face, false),
        emojiFillDark: managerFaceFill(mark.face, true),
        emojiEdge: managerFaceEdge(false),
      };
    }

    default:
      return { glyph: ENTITY_GLYPH[chip.entity] };
  }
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

export function nativePillLook(
  pill: Pill,
  reading: MarkdownReading,
  tone: (tone: StatusTone) => string,
  dark: boolean,
  markOf?: ChipMarkOf,
  linkStanding?: (page: string) => LinkStanding | undefined,
  thumbnail?: string | undefined,
): NativePill {
  const {
    tone: markTone,
    tintLight,
    tintDark,
    ...look
  } = pillLook(pill, reading, markOf, linkStanding);

  const customTint = dark ? tintDark : tintLight;

  const tint =
    markTone !== undefined
      ? tone(markTone)
      : customTint !== undefined && customTint !== ""
        ? customTint
        : undefined;

  return {
    markdown: pill.markdown,
    ...look,
    ...(thumbnail === undefined ? undefined : { thumbnail }),
    ...(tint === undefined ? undefined : { tint }),
  };
}
