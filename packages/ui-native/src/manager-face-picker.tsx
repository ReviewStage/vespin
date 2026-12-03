// manager-face-picker.tsx -- where a Manager's face is picked on iOS: the app's one icon picker (`IconPickerSheet`) over Characters, Icons, and Emoji, as the panel picks a face, in the color its swatch holds.

import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR_NAME,
  type ManagerFace,
  type ManagerFaceColor,
  managerFaceName,
} from "@repo/features/manager-face";
import { useMemo, useState } from "react";
import { useColorScheme } from "react-native";
import { useEmoji } from "./emoji-read.js";
import { readGlyphs } from "./glyph-choices.js";
import { ICON_PICKER_LOOK, type IconPickerChoice, IconPickerSheet } from "./icon-picker.js";
import {
  managerColorFill,
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import {
  FACE_COLORS,
  FACE_PICKER_WORDS,
  FACE_TAB,
  type FaceCell,
  type FaceTab,
  faceGroups,
  openingColor,
  openingTab,
} from "./manager-face-picker-model.js";
import { MANAGER_FACE_SEAT, ManagerFace as ManagerFaceMark } from "./marks.js";
import { PictureRow } from "./settings-form.js";
import { useColors } from "./tokens/colors.js";

/** The picker's words, the panel's own (`@repo/ui`'s `ManagerFacePicker`). */
const WORDS = {
  TITLE: "Manager face",
  FILTER: "Filter…",
  COLOR: "Color",
  TABS: "Faces",
  NONE: "No faces match.",
  LOADING: "Loading emoji…",
} as const;

/** How a face's cell is drawn: its Lucide glyph bare in its ink, its emoji, on its disc in the theme's shade where it stands on one, or its character's picture. */
function faceLook(cell: FaceCell, dark: boolean, text: string): IconPickerChoice["look"] {
  const face = cell.face;
  const glyph = managerFaceGlyph(face);

  if (glyph !== undefined)
    return { kind: ICON_PICKER_LOOK.GLYPH, glyph, ink: managerFaceInk(face, dark, text) };

  if (face.emoji === undefined)
    return { kind: ICON_PICKER_LOOK.PICTURE, asset: managerFaceAsset(face, false) };

  return {
    kind: ICON_PICKER_LOOK.EMOJI,
    emoji: face.emoji,
    disc: cell.disc ? managerFaceFill(face, dark) : undefined,
    edge: cell.disc ? managerFaceEdge(dark) : undefined,
  };
}

/** A face's cell as the icon picker draws it, heard by its whole name where it is the face standing and by its character, its glyph, or its emoji otherwise. */
function faceChoice(cell: FaceCell, dark: boolean, text: string): IconPickerChoice {
  return {
    key: cell.key,
    label: cell.picked ? managerFaceName(cell.face) : cell.label,
    look: faceLook(cell, dark, text),
    picked: cell.picked,
  };
}

/**
 * A Manager's face as the panel picks it, in the app's one icon picker:
 * Characters, Icons, and Emoji as its tabs, in the panel's order, and a
 * filter that finds all three, each under its kind
 * (`manager-face-picker-model.ts`), with the color a face is picked in as
 * the swatch beside it, gray first, opening on the face standing's color,
 * its colors shown as inks on Icons, where a glyph is drawn bare in its
 * ink, and as fills elsewhere. Characters offers Recent, the faces the
 * account picked last in the colors they were picked in, then the six
 * characters; Icons every Lucide glyph the asset catalog holds, Suggested
 * first, each bare in its ink, as a section's glyph stands; Emoji every
 * emoji by category, read the first time it is shown. A character, a
 * glyph, or an emoji stands in the swatch's color, and a tap picks it in
 * that color, a recent face in its own, hands it on, and puts the sheet
 * away, as the panel's pick puts its picker away. There is no Remove, since
 * a Manager always wears a face. The caller keeps Recent (`recent`).
 */
export function ManagerFaceSheet({
  face,
  recent,
  presented,
  onDismiss,
  onPick,
}: {
  /** The face standing; none before a pick at New Manager, where the service picks one. */
  readonly face: ManagerFace | undefined;
  /** The faces the account picked last, newest first. */
  readonly recent: readonly ManagerFace[];
  readonly presented: boolean;
  readonly onDismiss: () => void;
  readonly onPick: (face: ManagerFace) => void;
}) {
  const dark = useColorScheme() === "dark";
  const text = useColors(true).TEXT;
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FaceTab>(() => openingTab(face));
  const [color, setColor] = useState<ManagerFaceColor>(() => openingColor(face));
  const [shown, setShown] = useState(presented);

  // Note that a sheet a screen keeps for its rows opens over one Manager after another, so each opening starts on the tab and the color its face wears, as React keeps what an earlier render saw.
  if (presented !== shown) {
    setShown(presented);

    if (presented) {
      setTab(openingTab(face));
      setColor(openingColor(face));
    }
  }

  const searching = query.trim() !== "";
  const emoji = useEmoji(presented && (searching || tab === FACE_TAB.EMOJI));

  const groups = useMemo(
    () => faceGroups({ tab, query, color, recent, standing: face, glyphs: readGlyphs(), emoji }),
    [tab, query, color, recent, face, emoji],
  );

  const choices = useMemo(
    () =>
      groups.map((group) => ({
        key: group.key,
        name: group.name,
        choices: group.cells.map((cell) => faceChoice(cell, dark, text)),
      })),
    [groups, dark, text],
  );

  const tabs = [
    { tab: FACE_TAB.CHARACTERS, label: FACE_PICKER_WORDS.CHARACTERS },
    { tab: FACE_TAB.ICONS, label: FACE_PICKER_WORDS.ICONS },
    { tab: FACE_TAB.EMOJI, label: FACE_PICKER_WORDS.EMOJI },
  ];

  const waiting = emoji === undefined && (searching || tab === FACE_TAB.EMOJI);

  // Note that the filter's words go with the sheet, as its field does, so it opens again on every face.
  const dismiss = () => {
    setQuery("");
    onDismiss();
  };

  return (
    <IconPickerSheet
      title={WORDS.TITLE}
      presented={presented}
      onClose={dismiss}
      tabs={{
        label: WORDS.TABS,
        scopes: tabs.map((each) => ({
          label: each.label,
          selected: each.tab === tab,
          onPress: () => setTab(each.tab),
        })),
      }}
      filterPrompt={WORDS.FILTER}
      onQuery={setQuery}
      swatch={{
        label: WORDS.COLOR,
        colors: FACE_COLORS.map((each) => ({
          key: each,
          label: MANAGER_FACE_COLOR_NAME[each],
          // Note that on Icons a color is shown as the ink a glyph is drawn in, gray as the words' own, since a glyph face stands bare rather than on its fill.
          fill:
            tab === FACE_TAB.ICONS
              ? managerFaceInk({ character: MANAGER_FACE_CHARACTER.GHOST, color: each }, dark, text)
              : managerColorFill(each, dark),
        })),
        chosen: color,
        onChoose: (key) => setColor(FACE_COLORS.find((each) => each === key) ?? color),
      }}
      empty={waiting && groups.length === 0 ? WORDS.LOADING : WORDS.NONE}
      groups={choices}
      onPick={(group, key) => {
        const picked = groups
          .find((each) => each.key === group)
          ?.cells.find((each) => each.key === key)?.face;

        if (picked === undefined) return;
        onPick(picked);
        dismiss();
      }}
    />
  );
}

/**
 * A form's Face row, the panel's face well: its label, then the face
 * standing at its end, heard by its name, or `unpicked`'s words while none
 * stands, as at New Manager before a pick, and the chevron; a press opens
 * the picker (`ManagerFaceSheet`).
 */
export function ManagerFaceRow({
  label,
  face,
  unpicked,
  onPress,
  testId,
  disabled = false,
}: {
  readonly label: string;
  readonly face: ManagerFace | undefined;
  readonly unpicked: string;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
  /** Whether it stands dimmed and takes no press. */
  readonly disabled?: boolean | undefined;
}) {
  return (
    <PictureRow
      label={label}
      picture={
        face === undefined
          ? undefined
          : (side) => <ManagerFaceMark face={face} size={side} seat={MANAGER_FACE_SEAT.WORDS} />
      }
      heard={face === undefined ? undefined : managerFaceName(face)}
      detail={unpicked}
      onPress={onPress}
      testId={testId}
      disabled={disabled}
    />
  );
}
