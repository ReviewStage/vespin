// bar-title.tsx -- a page's name in its stack's bar, led by an agent's face, and the muted line under it, such as a thread's task or "Inbox" under an agent's: UIKit's own title and subtitle, some of its words in an ink of their own where asked.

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
} from "./manager-face-look.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";

const styles = StyleSheet.create({
  // A host of no size, which draws nothing and takes no touch.
  probe: { position: "absolute", width: 0, height: 0 },
});

/**
 * What leads a conversation's name in the bar, as `AgentTile` leads it in a
 * row: a Manager's face, livelier while it works, or else the mark of the
 * harness an agent runs in.
 */
type BarFace = {
  readonly title: string;
  readonly face: ManagerFace | undefined;
  /** The provider whose harness the agent runs in (`providerOf` its model); none where it is not known yet. */
  readonly harness?: ModelProvider | undefined;
  readonly working: boolean;
};

/** The asset catalog's picture `face` names: the Manager's face, or the harness's mark; none where it names neither. */
function faceAsset({ face, harness, working }: BarFace): string | undefined {
  // Note that a Lucide face stands in the bar as its glyph, in the bar's own ink.
  if (face !== undefined) return managerFaceGlyph(face) ?? managerFaceAsset(face, working);

  return harness === undefined ? undefined : HARNESS_MARK_ASSET[harness];
}

/** A Manager's emoji face as the bar draws it in its picture's place, its disc in its fill's light and dark shades inside its hairline in the light; none for a character or any other agent. */
function emojiMark(face: ManagerFace | undefined): BarTitleMark["emoji"] {
  if (face?.emoji === undefined) return undefined;

  return {
    emoji: face.emoji,
    fill: managerFaceFill(face, false),
    fillDark: managerFaceFill(face, true),
    edge: managerFaceEdge(false) ?? "",
  };
}

/**
 * The words under a compact page's title in the native stack's bar, as Mail
 * names a mailbox's count under its name: UIKit's own subtitle, written by
 * `barSubtitle` from a host of no size, for a page whose content is React
 * Native's own, such as the agent's transcript, so no `Screen` carries it.
 * Note that it stays mounted with empty words, which draw no line, so the
 * line comes and goes without the host being made again. Where its words
 * are also handed `inked`, as runs, they stand as UIKit's attributed
 * subtitle, each run in its own ink where it names one, such as a pull
 * request's lines added in green, the rest in the bar's own gray.
 */
export function StackSubtitle({
  words,
  inked,
  leading = false,
  face,
}: {
  readonly words: string;
  /** The same words in runs, some of which take an ink of their own; none for a line in the bar's gray alone. */
  readonly inked?: readonly InkedWords[] | undefined;
  /** Whether the title and its subtitle stand at the bar's leading edge beside the back button, in the bar's own row, as a regular window's page stands them where a tab bar floats in the middle of that row; a build without it centers them. */
  readonly leading?: boolean | undefined;
  /** What leads the bar's title, and that title, as a conversation heads with who it is with: an agent's or a Manager's page; none for any other page, such as a thread's. */
  readonly face?: BarFace | undefined;
}) {
  const asset = face === undefined ? undefined : faceAsset(face);

  const mark =
    face === undefined || asset === undefined
      ? undefined
      : { title: face.title, asset, emoji: emojiMark(face.face) };

  return (
    <Host
      style={styles.probe}
      modifiers={[barSubtitle(BAR_KIND.STACK, words, leading, mark, inked)]}
    >
      <Spacer />
    </Host>
  );
}
