import { Host, Spacer } from "@expo/ui/swift-ui";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { StyleSheet } from "react-native";
import { BAR_KIND, type BarTitleMark, barSubtitle, type InkedWords } from "./interactions.js";
import {
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerGlyphInk,
} from "./manager-face-look.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";

const styles = StyleSheet.create({
  probe: { position: "absolute", width: 0, height: 0 },
});

type BarFace = {
  readonly title: string;
  readonly face: ManagerFace | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly working: boolean;
};

function faceAsset({ face, harness, working }: BarFace): string | undefined {
  if (face !== undefined) return managerFaceGlyph(face) ?? managerFaceAsset(face, working);

  return harness === undefined ? undefined : HARNESS_MARK_ASSET[harness];
}

function glyphInk(face: ManagerFace | undefined): BarTitleMark["ink"] {
  if (face === undefined || managerFaceGlyph(face) === undefined) return undefined;

  const light = managerGlyphInk(face, false);
  const dark = managerGlyphInk(face, true);

  return light === undefined || dark === undefined ? undefined : { light, dark };
}

function emojiMark(face: ManagerFace | undefined): BarTitleMark["emoji"] {
  if (face?.emoji === undefined) return undefined;

  return {
    emoji: face.emoji,
    fill: managerFaceFill(face, false),
    fillDark: managerFaceFill(face, true),
    edge: managerFaceEdge(false) ?? "",
  };
}

export function StackSubtitle({
  words,
  inked,
  leading = false,
  face,
}: {
  readonly words: string;
  readonly inked?: readonly InkedWords[] | undefined;
  readonly leading?: boolean | undefined;
  readonly face?: BarFace | undefined;
}) {
  const asset = face === undefined ? undefined : faceAsset(face);

  const mark =
    face === undefined || asset === undefined
      ? undefined
      : { title: face.title, asset, ink: glyphInk(face.face), emoji: emojiMark(face.face) };

  return (
    <Host
      style={styles.probe}
      modifiers={[barSubtitle(BAR_KIND.STACK, words, leading, mark, inked)]}
    >
      <Spacer />
    </Host>
  );
}
