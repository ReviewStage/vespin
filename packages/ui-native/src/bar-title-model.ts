import { emojiPresentation } from "@repo/features/emoji-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { GLYPH } from "./glyph.js";
import { managerFaceAsset, managerFaceGlyph, managerGlyphInk } from "./manager-face-look.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";

export type TitleMark = {
  readonly asset: string;
  readonly ink?: { readonly light: string; readonly dark: string } | undefined;
  readonly emoji?: string | undefined;
};

export type AgentMarkInput = {
  readonly face?: ManagerFace | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly working?: boolean | undefined;
  readonly fallbackAgent?: boolean | undefined;
};

function faceAsset({
  face,
  harness,
  working = false,
  fallbackAgent = false,
}: AgentMarkInput): string | undefined {
  if (face !== undefined) return managerFaceGlyph(face) ?? managerFaceAsset(face, working);

  if (harness !== undefined) return HARNESS_MARK_ASSET[harness];

  return fallbackAgent ? GLYPH.AGENT : undefined;
}

function glyphInk(face: ManagerFace | undefined): TitleMark["ink"] {
  if (face === undefined || managerFaceGlyph(face) === undefined) return undefined;

  const light = managerGlyphInk(face, false);
  const dark = managerGlyphInk(face, true);

  return light === undefined || dark === undefined ? undefined : { light, dark };
}

export function agentTitleMark(input: AgentMarkInput): TitleMark | undefined {
  const asset = faceAsset(input);

  if (asset === undefined) return undefined;

  return {
    asset,
    ink: glyphInk(input.face),
    emoji: input.face?.emoji === undefined ? undefined : emojiPresentation(input.face.emoji),
  };
}
