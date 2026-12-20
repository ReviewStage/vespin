import {
  BottomSheet,
  Circle,
  Group,
  Host,
  HStack,
  Image,
  LazyVStack,
  NavigationStack,
  Picker,
  Spacer,
  Button as SwiftUIButton,
  TextField,
  type TextFieldRef,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  autocorrectionDisabled,
  background,
  buttonStyle,
  disabled,
  fixedSize,
  foregroundStyle,
  frame,
  labelsHidden,
  lineLimit,
  multilineTextAlignment,
  navigationBarTitleDisplayMode,
  navigationTitle,
  onSubmit,
  opacity,
  padding,
  pickerStyle,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  presentationSizing,
  resizable,
  scrollDismissesKeyboard,
  strokeBorder,
  submitLabel,
  tag,
  textInputAutocapitalization,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { emojiPresentation } from "@repo/features/emoji-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR_NAME,
  type ManagerFace,
  type ManagerFaceColor,
  managerFaceName,
} from "@repo/features/manager-face";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { useEmoji } from "./emoji-read.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, glyphSymbol } from "./glyph.js";
import { readGlyphs } from "./glyph-choices.js";
import { GlyphImage } from "./glyph-label.js";
import { BUZZ, buzz } from "./haptics.js";
import { useHeldSelection } from "./held-selection.js";
import {
  MANAGER_FACE_EDGE_WIDTH,
  MANAGER_FACE_EMOJI_SCALE,
  managerColorFill,
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import {
  FACE_PICKER_WORDS,
  FACE_TAB,
  type FaceCell,
  type FaceGroup,
  type FaceTab,
  faceCommitPlan,
  faceGroups,
  openingColor,
  openingFace,
  openingTab,
  swatchRows,
  withFaceColor,
} from "./manager-face-picker-model.js";
import { MANAGER_FACE_SEAT, ManagerFace as ManagerFaceMark } from "./marks.js";
import { replayPrivate } from "./replay-private.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { PictureRow } from "./settings-form.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import {
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const GRID_COLUMNS = 6;

const GRID_WIDTH = 312;

const CHOICE_SIDE = MARK_SIZE.FACE_CHOICE;

const RING_WIDTH = MARK_SIZE.RING;

const RINGED_ROOM = MARK_SIZE.RINGED_ROOM;

const BARE_EMOJI_SCALE = 0.78;

const GLYPH_SCALE = 0.72;

const HERO_HALO_OPACITY = 0.2;

const OVERSCAN_ROWS = 12;

const CLEAR = "#00000000";

const WORDS = {
  EDIT_TITLE: "Edit Manager",
  FACE_TITLE: "Manager face",
  NAME_PLACEHOLDER: "Manager name",
  NAME_LABEL: "Manager name",
  CLEAR_NAME: "Clear name",
  SEARCH: "Search characters, icons, emoji",
  CLEAR_SEARCH: "Clear search",
  TABS: "Faces",
  CANCEL: "Cancel",
  DONE: "Done",
  NONE: "No faces match.",
  LOADING: "Loading emoji…",
} as const;

const TEST_ID = {
  NAME_FIELD: "manager-face-name",
  NAME_CLEAR: "manager-face-name-clear",
  SEARCH_FIELD: "manager-face-search",
  SEARCH_CLEAR: "manager-face-search-clear",
  CANCEL: "manager-face-cancel",
  SAVE: "manager-face-save",
} as const;

const GRID_ROW = {
  NAME: "name",
  CHOICES: "choices",
} as const;

type GridRow = { readonly group: string } & (
  | { readonly kind: typeof GRID_ROW.NAME; readonly name: string }
  | { readonly kind: typeof GRID_ROW.CHOICES; readonly cells: readonly FaceCell[] }
);

export type ManagerFaceSheetProps = {
  readonly face: ManagerFace | undefined;
  readonly name?: string | undefined;
  readonly recent: readonly ManagerFace[];
  readonly presented: boolean;
  readonly onDismiss: () => void;
  readonly onPick: (face: ManagerFace) => void;
  readonly onRename?: ((name: string) => void) | undefined;
};

function gridColumns(ringed: number): number {
  return Math.max(1, Math.min(GRID_COLUMNS, Math.floor(GRID_WIDTH / ringed)));
}

function gridRows(groups: readonly FaceGroup[], columns: number): readonly GridRow[] {
  return groups.flatMap((group) => [
    { group: group.key, kind: GRID_ROW.NAME, name: group.name },
    ...Array.from({ length: Math.ceil(group.cells.length / columns) }, (_, at) => ({
      group: group.key,
      kind: GRID_ROW.CHOICES,
      cells: group.cells.slice(at * columns, (at + 1) * columns),
    })),
  ]);
}

function gridRowKey(_row: GridRow, at: number): string {
  return String(at);
}

function HeroPreview({ face }: { readonly face: ManagerFace }) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const heroSide = useScaledSize(MARK_SIZE.FACE_HERO);
  const glyphSide = useScaledSize(MARK_SIZE.FACE_HERO_GLYPH);
  const glyph = managerFaceGlyph(face);
  const edge = managerFaceEdge(dark);
  const fill = managerFaceFill(face, dark);

  return (
    <ZStack
      modifiers={[
        frame({ width: heroSide, height: heroSide }),
        accessibilityElement("ignore"),
        accessibilityLabel(managerFaceName(face)),
      ]}
    >
      {glyph !== undefined ? (
        <>
          <Circle
            modifiers={[
              foregroundStyle(managerFaceInk(face, dark, colors.TEXT)),
              opacity(HERO_HALO_OPACITY),
            ]}
          />
          <Image
            {...glyphImage(glyph)}
            color={managerFaceInk(face, dark, colors.TEXT)}
            modifiers={[font({ size: glyphSide }), frame({ width: glyphSide, height: glyphSide })]}
          />
        </>
      ) : face.emoji !== undefined ? (
        <ZStack
          modifiers={[
            frame({ width: heroSide, height: heroSide }),
            ...(edge === undefined
              ? []
              : [
                  strokeBorder({
                    content: edge,
                    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
                    shape: "circle",
                    style: { lineWidth: MANAGER_FACE_EDGE_WIDTH },
                  }),
                ]),
          ]}
        >
          <Circle modifiers={[foregroundStyle(fill)]} />
          <Text
            modifiers={[
              font({ size: heroSide * MANAGER_FACE_EMOJI_SCALE }),
              lineLimit(1),
              fixedSize(),
            ]}
          >
            {emojiPresentation(face.emoji)}
          </Text>
        </ZStack>
      ) : (
        <Image
          assetName={managerFaceAsset(face, false)}
          modifiers={[resizable(), frame({ width: heroSide, height: heroSide })]}
        />
      )}
    </ZStack>
  );
}

function NameEditor({
  initialName,
  draftName,
  onDraftName,
  onSubmitName,
}: {
  readonly initialName: string;
  readonly draftName: string;
  readonly onDraftName: (next: string) => void;
  readonly onSubmitName: () => void;
}) {
  const colors = useColors();
  const clearSide = useScaledSize(MARK_SIZE.CLEAR_FIELD);
  const text = useNativeState(initialName);
  const fieldRef = useRef<TextFieldRef>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const drawn = fieldRef.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  const showClear = focused && draftName.length > 0;

  const clear = () => {
    void fieldRef.current?.clear();
    onDraftName("");
  };

  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ horizontal: SPACE.S3, vertical: SPACE_OFF_GRID.S2_5 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: PRESS_SIZE }),
        background(
          colors.GROUPED,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
        ),
      ]}
    >
      <Spacer modifiers={[frame({ width: clearSide, height: clearSide })]} />
      <TextField
        ref={fieldRef}
        text={text}
        placeholder={WORDS.NAME_PLACEHOLDER}
        maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
        axis="horizontal"
        onTextChange={onDraftName}
        onFocusChange={(holds) => {
          setFocused(holds);

          if (fieldRef.current !== null) noteFieldFocus(fieldRef.current, holds);
        }}
        modifiers={[
          replayPrivate(),
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
          multilineTextAlignment("center"),
          submitLabel("done"),
          onSubmit(onSubmitName),
          tint(colors.ACCENT),
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          accessibilityLabel(WORDS.NAME_LABEL),
          accessibilityIdentifier(TEST_ID.NAME_FIELD),
        ]}
      />
      {showClear ? (
        <SwiftUIButton
          onPress={clear}
          modifiers={[
            buttonStyle("plain"),
            accessibilityLabel(WORDS.CLEAR_NAME),
            accessibilityIdentifier(TEST_ID.NAME_CLEAR),
          ]}
        >
          <Image {...glyphImage(GLYPH.CLEAR_FIELD)} size={clearSide} color={colors.TEXT_MUTED} />
        </SwiftUIButton>
      ) : (
        <Spacer modifiers={[frame({ width: clearSide, height: clearSide })]} />
      )}
    </HStack>
  );
}

function HeroCard({
  face,
  initialName,
  draftName,
  onDraftName,
  onSubmitName,
}: {
  readonly face: ManagerFace;
  readonly initialName: string | undefined;
  readonly draftName: string;
  readonly onDraftName: (next: string) => void;
  readonly onSubmitName: () => void;
}) {
  const colors = useColors();

  return (
    <VStack
      alignment="center"
      spacing={SPACE.S4}
      modifiers={[
        padding({ horizontal: SPACE.S4, vertical: SPACE.S5 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
        background(
          colors.RAISED,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS_OFF_GRID.CARD }),
        ),
      ]}
    >
      <HeroPreview face={face} />
      {initialName === undefined ? null : (
        <NameEditor
          initialName={initialName}
          draftName={draftName}
          onDraftName={onDraftName}
          onSubmitName={onSubmitName}
        />
      )}
    </VStack>
  );
}

function ColorSwatchCard({
  chosen,
  iconPalette,
  onChoose,
}: {
  readonly chosen: ManagerFaceColor;
  readonly iconPalette: boolean;
  readonly onChoose: (color: ManagerFaceColor) => void;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const swatchSide = useScaledSize(MARK_SIZE.FACE_SWATCH);
  const ringSide = useScaledSize(MARK_SIZE.FACE_SWATCH_RING);
  const rows = swatchRows(ringSide, GRID_WIDTH);

  return (
    <VStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ horizontal: SPACE.S4, vertical: SPACE_OFF_GRID.S3_5 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
        background(
          colors.RAISED,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS_OFF_GRID.CARD }),
        ),
      ]}
    >
      {rows.map((row, rowIndex) => (
        <HStack key={rowIndex} spacing={0}>
          {row.map((color) => {
            const picked = color === chosen;

            const fill = iconPalette
              ? managerFaceInk(
                  { character: MANAGER_FACE_CHARACTER.GHOST, color },
                  dark,
                  colors.TEXT,
                )
              : managerColorFill(color, dark);

            return (
              <SwiftUIButton
                key={color}
                onPress={() => {
                  buzz(BUZZ.SELECTION);
                  onChoose(color);
                }}
                modifiers={[
                  buttonStyle("plain"),
                  frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: PRESS_SIZE }),
                  accessibilityLabel(MANAGER_FACE_COLOR_NAME[color]),
                  ...(picked ? [accessibilityAddTraits(["isSelected"])] : []),
                ]}
              >
                <ZStack
                  modifiers={[
                    frame({ width: ringSide, height: ringSide }),
                    strokeBorder({
                      content: picked ? colors.TEXT : CLEAR,
                      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
                      shape: "circle",
                      style: { lineWidth: RING_WIDTH },
                    }),
                  ]}
                >
                  <Circle
                    modifiers={[
                      foregroundStyle(fill),
                      frame({ width: swatchSide, height: swatchSide }),
                    ]}
                  />
                </ZStack>
              </SwiftUIButton>
            );
          })}
        </HStack>
      ))}
    </VStack>
  );
}

function SearchBar({
  query,
  onQuery,
}: {
  readonly query: string;
  readonly onQuery: (next: string) => void;
}) {
  const colors = useColors();
  const clearSide = useScaledSize(MARK_SIZE.CLEAR_FIELD);
  const text = useNativeState(query);
  const fieldRef = useRef<TextFieldRef>(null);

  useEffect(() => {
    const drawn = fieldRef.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  const clear = () => {
    void fieldRef.current?.clear();
    onQuery("");
  };

  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ horizontal: SPACE.S3, vertical: SPACE.S2 }),
        background(
          colors.GROUPED,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
        ),
      ]}
    >
      <GlyphImage glyph={GLYPH.SEARCH} color={colors.TEXT_MUTED} />
      <TextField
        ref={fieldRef}
        text={text}
        placeholder={WORDS.SEARCH}
        axis="horizontal"
        onTextChange={onQuery}
        onFocusChange={(holds) => {
          if (fieldRef.current !== null) noteFieldFocus(fieldRef.current, holds);
        }}
        modifiers={[
          replayPrivate(),
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          foregroundStyle(colors.TEXT),
          tint(colors.ACCENT),
          autocorrectionDisabled(),
          textInputAutocapitalization("never"),
          submitLabel("search"),
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          accessibilityLabel(WORDS.SEARCH),
          accessibilityIdentifier(TEST_ID.SEARCH_FIELD),
        ]}
      />
      {query.length > 0 ? (
        <SwiftUIButton
          onPress={clear}
          modifiers={[
            buttonStyle("plain"),
            accessibilityLabel(WORDS.CLEAR_SEARCH),
            accessibilityIdentifier(TEST_ID.SEARCH_CLEAR),
          ]}
        >
          <Image {...glyphImage(GLYPH.CLEAR_FIELD)} size={clearSide} color={colors.TEXT_MUTED} />
        </SwiftUIButton>
      ) : null}
    </HStack>
  );
}

function FaceChoiceGraphic({
  cell,
  side,
  dark,
  text,
}: {
  readonly cell: FaceCell;
  readonly side: number;
  readonly dark: boolean;
  readonly text: string;
}) {
  const { face } = cell;
  const glyph: Glyph | undefined = managerFaceGlyph(face);

  if (glyph !== undefined) {
    return (
      <Image
        {...glyphImage(glyph)}
        color={managerFaceInk(face, dark, text)}
        modifiers={[font({ size: side * GLYPH_SCALE }), frame({ width: side, height: side })]}
      />
    );
  }

  if (face.emoji === undefined) {
    return (
      <Image
        assetName={managerFaceAsset(face, false)}
        modifiers={[resizable(), frame({ width: side, height: side })]}
      />
    );
  }

  const disc = cell.disc ? managerFaceFill(face, dark) : undefined;
  const edge = cell.disc ? managerFaceEdge(dark) : undefined;
  const scale = disc === undefined ? BARE_EMOJI_SCALE : MANAGER_FACE_EMOJI_SCALE;

  return (
    <ZStack modifiers={[frame({ width: side, height: side })]}>
      {disc === undefined ? null : <Circle modifiers={[foregroundStyle(disc)]} />}
      {disc === undefined || edge === undefined ? null : (
        <Circle
          modifiers={[
            strokeBorder({
              content: edge,
              // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
              shape: "circle",
              style: { lineWidth: MANAGER_FACE_EDGE_WIDTH },
            }),
          ]}
        />
      )}
      <Text modifiers={[font({ size: side * scale }), lineLimit(1), fixedSize()]}>
        {emojiPresentation(face.emoji)}
      </Text>
    </ZStack>
  );
}

const FaceChoiceCell = memo(function FaceChoiceCell({
  cell,
  onSelect,
}: {
  readonly cell: FaceCell;
  readonly onSelect: (cell: FaceCell) => void;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const side = useScaledSize(CHOICE_SIDE);
  const ringed = side + RINGED_ROOM;
  const label = cell.picked ? managerFaceName(cell.face) : cell.label;

  return (
    <SwiftUIButton
      onPress={() => onSelect(cell)}
      modifiers={[
        buttonStyle("plain"),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
        accessibilityLabel(label),
        ...(cell.picked ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    >
      <ZStack
        modifiers={[
          frame({ width: ringed, height: ringed }),
          strokeBorder({
            content: cell.picked ? colors.ACCENT : CLEAR,
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
            shape: "circle",
            style: { lineWidth: RING_WIDTH },
          }),
        ]}
      >
        <FaceChoiceGraphic cell={cell} side={side} dark={dark} text={colors.TEXT} />
      </ZStack>
    </SwiftUIButton>
  );
});

function GroupHeading({ name }: { readonly name: string }) {
  const colors = useColors();

  return (
    <HStack modifiers={[padding({ top: SPACE.S3, bottom: SPACE.S1 })]}>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "semibold" }),
          foregroundStyle(colors.TEXT_MUTED),
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        {name}
      </Text>
      <Spacer />
    </HStack>
  );
}

function GridRowItem({
  row,
  columns,
  onSelect,
}: {
  readonly row: GridRow;
  readonly columns: number;
  readonly onSelect: (cell: FaceCell) => void;
}) {
  if (row.kind === GRID_ROW.NAME) return <GroupHeading name={row.name} />;

  const lacking = columns - row.cells.length;

  return (
    <HStack spacing={0}>
      {row.cells.map((cell) => (
        <FaceChoiceCell key={cell.key} cell={cell} onSelect={onSelect} />
      ))}
      {Array.from({ length: lacking }, (_, at) => (
        <Spacer
          key={`empty-${String(at)}`}
          modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY }), accessibilityHidden(true)]}
        />
      ))}
    </HStack>
  );
}

function TabSwitcher({
  tab,
  onTab,
}: {
  readonly tab: FaceTab;
  readonly onTab: (next: FaceTab) => void;
}) {
  const tabs: readonly { readonly tab: FaceTab; readonly label: string }[] = [
    { tab: FACE_TAB.CHARACTERS, label: FACE_PICKER_WORDS.CHARACTERS },
    { tab: FACE_TAB.ICONS, label: FACE_PICKER_WORDS.ICONS },
    { tab: FACE_TAB.EMOJI, label: FACE_PICKER_WORDS.EMOJI },
  ];

  const picker = useHeldSelection(
    tabs.find((each) => each.tab === tab)?.label ?? FACE_PICKER_WORDS.CHARACTERS,
    (picked) => {
      const next = tabs.find((each) => each.label === picked)?.tab;

      if (next !== undefined) onTab(next);
    },
  );

  return (
    <Picker<string>
      label={WORDS.TABS}
      {...picker}
      modifiers={[pickerStyle("segmented"), labelsHidden()]}
    >
      {tabs.map((each) => (
        <Text key={each.tab} modifiers={[tag(each.label)]}>
          {each.label}
        </Text>
      ))}
    </Picker>
  );
}

export type ManagerFaceDraft = {
  readonly title: string;
  readonly canSave: boolean;
  readonly save: () => void;
  readonly dismiss: () => void;
  readonly body: ReactNode;
};

export function useManagerFaceDraft({
  face,
  name,
  recent,
  presented,
  onDismiss,
  onPick,
  onRename,
}: ManagerFaceSheetProps): ManagerFaceDraft {
  const colors = useColors();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FaceTab>(() => openingTab(face));
  const [color, setColor] = useState<ManagerFaceColor>(() => openingColor(face));
  const [draftFace, setDraftFace] = useState<ManagerFace>(() => openingFace(face));

  const [baselineFace, setBaselineFace] = useState<ManagerFace | undefined>(() =>
    face === undefined ? undefined : openingFace(face),
  );

  const [baselineName, setBaselineName] = useState<string | undefined>(() =>
    onRename !== undefined && name !== undefined ? name : undefined,
  );

  const [draftName, setDraftName] = useState(name ?? "");
  const [session, setSession] = useState(0);
  const [shown, setShown] = useState(presented);

  if (presented !== shown) {
    setShown(presented);

    if (presented) {
      setQuery("");
      setTab(openingTab(face));
      setColor(openingColor(face));
      setDraftFace(openingFace(face));
      setBaselineFace(face === undefined ? undefined : openingFace(face));
      setBaselineName(onRename !== undefined && name !== undefined ? name : undefined);
      setDraftName(name ?? "");
      setSession((count) => count + 1);
    }
  }

  const editingName = baselineName !== undefined;
  const searching = query.trim() !== "";
  const emoji = useEmoji(presented && (searching || tab === FACE_TAB.EMOJI));

  const groups = useMemo(
    () =>
      faceGroups({
        tab,
        query,
        color,
        recent,
        standing: draftFace,
        glyphs: readGlyphs(),
        emoji,
      }),
    [tab, query, color, recent, draftFace, emoji],
  );

  const rowSide = useScaledSize(CHOICE_SIDE) + RINGED_ROOM;
  const columns = gridColumns(rowSide);
  const rows = useMemo(() => gridRows(groups, columns), [groups, columns]);
  const waiting = emoji === undefined && (searching || tab === FACE_TAB.EMOJI);

  const commit = faceCommitPlan({
    initialFace: baselineFace,
    draftFace,
    initialName: baselineName,
    draftName,
  });

  const handleChooseColor = useCallback((nextColor: ManagerFaceColor) => {
    setColor(nextColor);
    setDraftFace((current) => withFaceColor(current, nextColor));
  }, []);

  const handleSelectCell = useCallback((cell: FaceCell) => {
    buzz(BUZZ.SELECTION);
    setDraftFace(cell.face);
    setColor(openingColor(cell.face));
  }, []);

  const drawRow = useCallback(
    ({ item }: { readonly item: GridRow }) => (
      <GridRowItem row={item} columns={columns} onSelect={handleSelectCell} />
    ),
    [columns, handleSelectCell],
  );

  const dismiss = () => {
    setQuery("");
    onDismiss();
  };

  const save = () => {
    if (!commit.canSave) return;

    buzz(BUZZ.SELECTION);

    if (commit.faceToSave !== undefined) onPick(commit.faceToSave);

    if (commit.nameToSave !== undefined && onRename !== undefined) onRename(commit.nameToSave);

    dismiss();
  };

  const iconPalette = searching ? draftFace.glyph !== undefined : tab === FACE_TAB.ICONS;

  const title = editingName ? WORDS.EDIT_TITLE : WORDS.FACE_TITLE;

  const body = (
    <Scroll
      bar={SCROLL_BAR.APART}
      modifiers={[
        background(colors.GROUPED),
        navigationTitle(title),
        navigationBarTitleDisplayMode("inline"),
        scrollDismissesKeyboard("interactively"),
      ]}
    >
      <VStack
        spacing={SPACE.S4}
        modifiers={[
          padding({ horizontal: SPACE.S4, top: SPACE.S2, bottom: SPACE.S6 }),
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
        ]}
      >
        <HeroCard
          key={session}
          face={draftFace}
          initialName={baselineName}
          draftName={draftName}
          onDraftName={setDraftName}
          onSubmitName={() => undefined}
        />
        <ColorSwatchCard chosen={color} iconPalette={iconPalette} onChoose={handleChooseColor} />
        <VStack
          alignment="leading"
          spacing={SPACE.S3}
          modifiers={[
            padding({ horizontal: SPACE.S3, vertical: SPACE.S3 }),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            background(
              colors.RAISED,
              SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS_OFF_GRID.CARD }),
            ),
          ]}
        >
          <SearchBar key={session} query={query} onQuery={setQuery} />
          {searching ? null : <TabSwitcher tab={tab} onTab={setTab} />}
          {groups.length === 0 ? (
            <Text
              modifiers={[
                foregroundStyle(colors.TEXT_MUTED),
                padding({ vertical: SPACE.S4, horizontal: SPACE.S2 }),
              ]}
            >
              {waiting ? WORDS.LOADING : WORDS.NONE}
            </Text>
          ) : (
            <LazyVStack alignment="leading" spacing={SPACE.S1}>
              <LazyVStack.ForEach
                data={rows}
                keyExtractor={gridRowKey}
                overscanCount={OVERSCAN_ROWS}
                estimatedItemSize={rowSide}
              >
                {drawRow}
              </LazyVStack.ForEach>
            </LazyVStack>
          )}
        </VStack>
      </VStack>
    </Scroll>
  );

  return { title, canSave: commit.canSave, save, dismiss, body };
}

function ManagerFacePage(props: ManagerFaceSheetProps) {
  const colors = useColors();
  const draft = useManagerFaceDraft(props);

  return (
    <NavigationStack modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        {draft.body}
        <Toolbar.Content>
          <ToolbarItem placement="cancellationAction">
            <SwiftUIButton
              label={WORDS.CANCEL}
              systemImage={glyphSymbol(GLYPH.CLOSE)}
              onPress={draft.dismiss}
              modifiers={[
                accessibilityLabel(WORDS.CANCEL),
                accessibilityIdentifier(TEST_ID.CANCEL),
              ]}
            />
          </ToolbarItem>
          <ToolbarItem placement="confirmationAction">
            <SwiftUIButton
              label={WORDS.DONE}
              systemImage={glyphSymbol(GLYPH.CONFIRM)}
              onPress={draft.save}
              modifiers={[
                buttonStyle("glassProminent"),
                tint(colors.ACCENT),
                disabled(!draft.canSave),
                accessibilityLabel(WORDS.DONE),
                accessibilityIdentifier(TEST_ID.SAVE),
              ]}
            />
          </ToolbarItem>
        </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  );
}

function ManagerFaceHost(props: ManagerFaceSheetProps) {
  const colors = useColors();

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={props.presented}
        onIsPresentedChange={(shown) => {
          if (!shown) props.onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["large"]),
            presentationSizing("page"),
            presentationDragIndicator("hidden"),
            presentationBackground(colors.GROUPED),
          ]}
        >
          <ManagerFacePage {...props} />
        </Group>
      </BottomSheet>
    </Host>
  );
}

export function ManagerFaceSheet(props: ManagerFaceSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return (
    <ElevatedGround>
      <ManagerFaceHost {...props} />
    </ElevatedGround>
  );
}

export function ManagerFaceRow({
  label,
  face,
  unpicked,
  onPress,
  testId,
  disabled: off = false,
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
      disabled={off}
    />
  );
}
