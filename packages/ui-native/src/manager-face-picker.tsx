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

const WORDS = {
  TITLE: "Manager face",
  FILTER: "Filter…",
  COLOR: "Color",
  TABS: "Faces",
  NONE: "No faces match.",
  LOADING: "Loading emoji…",
} as const;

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

function faceChoice(cell: FaceCell, dark: boolean, text: string): IconPickerChoice {
  return {
    key: cell.key,
    label: cell.picked ? managerFaceName(cell.face) : cell.label,
    look: faceLook(cell, dark, text),
    picked: cell.picked,
  };
}

interface ManagerFaceSheetProps {
  readonly face: ManagerFace | undefined;
  readonly recent: readonly ManagerFace[];
  readonly presented: boolean;
  readonly onDismiss: () => void;
  readonly onPick: (face: ManagerFace) => void;
}

export function ManagerFaceSheet(props: ManagerFaceSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <ManagerFaceSheetBody {...props} />;
}

function ManagerFaceSheetBody({
  face,
  recent,
  presented,
  onDismiss,
  onPick,
}: ManagerFaceSheetProps) {
  const dark = useColorScheme() === "dark";
  const text = useColors(true).TEXT;
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FaceTab>(() => openingTab(face));
  const [color, setColor] = useState<ManagerFaceColor>(() => openingColor(face));
  const [shown, setShown] = useState(presented);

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
