// icon-picker.tsx -- the app's one icon picker on iOS, as the panel's `IconPicker` is the desktop's: a full-height sheet with Remove and Close in its bar, its tabs, a filter with the color a pick takes beside it, a bar of its groups, and the groups' choices in an even grid under their names, a tap picking one.

import {
  BottomSheet,
  Circle,
  Divider,
  Group,
  Host,
  HStack,
  Image,
  LazyVStack,
  NavigationStack,
  Rectangle,
  Spacer,
  Button as SwiftUIButton,
  TextField,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityLabel,
  autocorrectionDisabled,
  background,
  buttonStyle,
  foregroundStyle,
  frame,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  resizable,
  scrollPosition,
  scrollTargetLayout,
  strokeBorder,
  textInputAutocapitalization,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { type ListScopes, ScopeControl } from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { headerMenu } from "./interactions.js";
import { MANAGER_FACE_EDGE_WIDTH, MANAGER_FACE_EMOJI_SCALE } from "./manager-face-look.js";
import { MENU_ICON, MENU_NODE, type MenuNode } from "./row-menu-model.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { RADIUS, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** How many choices stand in one row of the grid at the default text size: eight even columns, so the six characters fit one row and a phone's width holds a finger's press for each. */
const GRID_COLUMNS = 8;

/** The width the grid's columns are fitted to, in points: eight choices at the default text size, within the narrowest phone's sheet, so a larger text size stands fewer columns rather than running past the sheet's edge. */
const GRID_WIDTH = 320;

/** A choice's side in the grid, in points at the default text size. */
const CHOICE_SIDE = 30;

/** The room between a choice and the ring the chosen one wears, and the ring's width, in points. */
const RING_GAP = 3;
const RING_WIDTH = 2;

/** How much of a choice's side a bare emoji fills, a little under it, since its line stands taller than its face. */
const BARE_EMOJI_SCALE = 0.8;

/** How much of a choice's side a glyph's symbol is set at, so its strokes stand as a row's glyph does rather than filling the cell edge to edge. */
const GLYPH_SCALE = 0.75;

/** A group's mark in the bar of groups, in points at the default text size, a step smaller than a choice's. */
const BAR_MARK_SIDE = 22;

/** The rule under the group in view in the bar of groups, in points. */
const BAR_RULE_HEIGHT = 2;

/** The swatch beside the filter, in points: the color a pick takes, as a filled circle. */
const SWATCH_SIDE = 22;

/** How many rows past those on screen the grid keeps built on each side, so a fling lands on drawn choices. */
const OVERSCAN_ROWS = 12;

/** No color at all, for a ring's or a rule's room where it stands for nothing, so nothing shifts. */
const CLEAR = "#00000000";

/** What the sheet's bar names its acts, as Notion's and Apple's icon sheets do. */
const WORDS = {
  REMOVE: "Remove",
  CLOSE: "Close",
} as const;

/** The kinds of row the grid stands its groups in: a group's name, then its choices a row at a time. */
const GRID_ROW = {
  NAME: "name",
  CHOICES: "choices",
} as const;

/** What a choice is drawn as: a picture of the asset catalog, a glyph in its ink, or an emoji, on a disc of its color where it has one. */
export const ICON_PICKER_LOOK = {
  PICTURE: "picture",
  GLYPH: "glyph",
  EMOJI: "emoji",
} as const;

type IconPickerLook =
  | { readonly kind: typeof ICON_PICKER_LOOK.PICTURE; readonly asset: string }
  | {
      readonly kind: typeof ICON_PICKER_LOOK.GLYPH;
      readonly glyph: Glyph;
      /** Its ink in the theme's shade, as a section's glyph wears its color. */
      readonly ink: string;
    }
  | {
      readonly kind: typeof ICON_PICKER_LOOK.EMOJI;
      readonly emoji: string;
      /** The disc it stands on, in the theme's shade, as a Manager's emoji face stands on its color; none for an emoji alone. */
      readonly disc?: string | undefined;
      /** The hairline its disc stands inside, as an emoji face's does in the light; none for a disc that needs none. */
      readonly edge?: string | undefined;
    };

/** One choice of the picker: what tells it apart in its group, its name, which it is heard as, how it is drawn, and whether it is the one chosen. */
export type IconPickerChoice = {
  readonly key: string;
  readonly label: string;
  readonly look: IconPickerLook;
  readonly picked: boolean;
};

/** A named group of the picker's choices, such as an emoji category, and the glyph the bar of groups draws it by; its first choice where it has none. */
type IconPickerGroup = {
  readonly key: string;
  readonly name: string;
  readonly choices: readonly IconPickerChoice[];
  readonly glyph?: Glyph | undefined;
};

/** One color of the swatch: what tells it apart, its name, and its fill in the theme drawn. */
type IconPickerColor = {
  readonly key: string;
  readonly label: string;
  readonly fill: string;
};

/** The color a pick takes, chosen beside the filter: its colors, the one chosen, and where a choice goes. */
type IconPickerSwatch = {
  /** What VoiceOver calls the swatch, such as "Color". */
  readonly label: string;
  readonly colors: readonly IconPickerColor[];
  readonly chosen: string;
  readonly onChoose: (key: string) => void;
};

type IconPickerSheetProps = {
  /** The sheet's title, in its bar. */
  readonly title: string;
  readonly presented: boolean;
  /** Puts the sheet away, from Close or a swipe down. */
  readonly onClose: () => void;
  /** Takes the icon away, from Remove at the bar's leading end; no Remove where none is given, as a Manager always wears a face. */
  readonly onRemove?: (() => void) | undefined;
  /** Its tabs, the system's segmented control under the bar, where it has more than one. */
  readonly tabs?: ListScopes | undefined;
  /** What the filter asks for, such as "Filter…". */
  readonly filterPrompt: string;
  /** Hears the filter's words as they are typed, which the caller narrows its groups by. */
  readonly onQuery: (query: string) => void;
  /** The color a pick takes, beside the filter; none where the tab shown picks no color. */
  readonly swatch?: IconPickerSwatch | undefined;
  /** What the sheet says where it has no choice to show. */
  readonly empty: string;
  readonly groups: readonly IconPickerGroup[];
  /** Hands on the key of the group the choice pressed stands in, and the choice's key, since one choice may stand in two groups (Recent and its own). */
  readonly onPick: (group: string, key: string) => void;
};

/** One row of the grid, by the key of the group it stands in: the group's name over its choices, or up to a row's columns of its choices. */
type GridRow = { readonly group: string } & (
  | { readonly kind: typeof GRID_ROW.NAME; readonly name: string }
  | { readonly kind: typeof GRID_ROW.CHOICES; readonly choices: readonly IconPickerChoice[] }
);

/** What the grid hands a press: the choice's group and its key. */
type PickChoice = (group: string, key: string) => void;

/** A choice's face: its picture, its glyph in its ink, or its emoji, on its disc where it has one. */
function ChoiceFace({ look, side }: { readonly look: IconPickerLook; readonly side: number }) {
  if (look.kind === ICON_PICKER_LOOK.PICTURE)
    return (
      <Image
        assetName={look.asset}
        modifiers={[resizable(), frame({ width: side, height: side })]}
      />
    );

  if (look.kind === ICON_PICKER_LOOK.GLYPH)
    return (
      <Image
        {...glyphImage(look.glyph)}
        color={look.ink}
        modifiers={[font({ size: side * GLYPH_SCALE }), frame({ width: side, height: side })]}
      />
    );

  const scale = look.disc === undefined ? BARE_EMOJI_SCALE : MANAGER_FACE_EMOJI_SCALE;

  return (
    <ZStack modifiers={[frame({ width: side, height: side })]}>
      {look.disc === undefined ? null : <Circle modifiers={[foregroundStyle(look.disc)]} />}
      {look.disc === undefined || look.edge === undefined ? null : (
        <Circle
          modifiers={[
            strokeBorder({
              content: look.edge,
              // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
              shape: "circle",
              style: { lineWidth: MANAGER_FACE_EDGE_WIDTH },
            }),
          ]}
        />
      )}
      <Text modifiers={[font({ size: side * scale })]}>{look.emoji}</Text>
    </ZStack>
  );
}

/**
 * One choice to press, filling its column: its face, ringed in copper while
 * it is the one chosen, heard as its name and as selected where it is. Note
 * that it draws again only when its own choice changes, so a row recycled
 * as the grid scrolls redraws none of the others.
 */
const Choice = memo(function Choice({
  group,
  choice,
  onPick,
}: {
  readonly group: string;
  readonly choice: IconPickerChoice;
  readonly onPick: PickChoice;
}) {
  const colors = useColors();
  const side = useScaledSize(CHOICE_SIDE);
  const ringed = side + 2 * (RING_GAP + RING_WIDTH);

  return (
    <SwiftUIButton
      onPress={() => onPick(group, choice.key)}
      modifiers={[
        buttonStyle("plain"),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
        accessibilityLabel(choice.label),
        ...(choice.picked ? [accessibilityAddTraits(["isSelected"])] : []),
      ]}
    >
      <ZStack
        modifiers={[
          frame({ width: ringed, height: ringed }),
          // Note that every choice keeps its ring's room, clear where it is not chosen, so a pick never shifts the grid.
          strokeBorder({
            content: choice.picked ? colors.ACCENT : CLEAR,
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
            shape: "circle",
            style: { lineWidth: RING_WIDTH },
          }),
        ]}
      >
        <ChoiceFace look={choice.look} side={side} />
      </ZStack>
    </SwiftUIButton>
  );
});

/** A column a short row lacks, holding its room, so the columns line up down the group. */
function EmptyColumn() {
  return <Spacer modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]} />;
}

/** How many columns the grid stands at a choice's ringed side: eight at the default text size, fewer as the reader's text grows, so every choice stays on the sheet. */
function gridColumns(ringed: number): number {
  return Math.max(1, Math.min(GRID_COLUMNS, Math.floor(GRID_WIDTH / ringed)));
}

/** Every group as the grid's rows, in order: its name, then its choices in rows of `columns`, so the lazy stack builds only the rows near the screen however many choices there are. */
function gridRows(groups: readonly IconPickerGroup[], columns: number): readonly GridRow[] {
  return groups.flatMap((group) => [
    { group: group.key, kind: GRID_ROW.NAME, name: group.name },
    ...Array.from({ length: Math.ceil(group.choices.length / columns) }, (_, at) => ({
      group: group.key,
      kind: GRID_ROW.CHOICES,
      choices: group.choices.slice(at * columns, (at + 1) * columns),
    })),
  ]);
}

/** A row's place in the grid, which a recycled row is told apart by: the grid is built anew for each filter and tab, so a place names one row while it stands. */
function gridRowKey(_row: GridRow, at: number): string {
  return placeKey(at);
}

/** The key of the grid's row at `at`, as `gridRowKey` keys it. */
function placeKey(at: number): string {
  return String(at);
}

/** Each group's name row's key in the grid, by the group's key, which the bar of groups scrolls to. */
function nameRows(rows: readonly GridRow[]): ReadonlyMap<string, string> {
  const places = new Map<string, string>();

  rows.forEach((row, at) => {
    if (row.kind === GRID_ROW.NAME) places.set(row.group, gridRowKey(row, at));
  });

  return places;
}

/** A group's name as a list's section header stands, over its choices in the grid. */
function GroupName({ name }: { readonly name: string }) {
  const colors = useColors();

  return (
    <HStack modifiers={[padding({ top: SPACE.EDGE, bottom: SPACE.TIGHT })]}>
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

/**
 * The name of the group in view, standing over the grid's top on the
 * sheet's own ground while its choices scroll under it. Note that it is
 * drawn over the grid rather than pinned in it, because a recycled row
 * cannot be a section's pinned header; it stands where the group's own name
 * row stands at the top, so the two meet as one, and a reader hears the
 * row's name alone.
 */
function NameBand({ name }: { readonly name: string }) {
  const colors = useColors();

  return (
    <VStack
      modifiers={[
        padding({ horizontal: SPACE.EDGE }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        background(colors.GROUPED),
        accessibilityHidden(true),
      ]}
    >
      <GroupName name={name} />
    </VStack>
  );
}

/** One row of the grid as it is drawn: a group's name, or its choices in even columns, a short row keeping the room of those it lacks. */
function GridRowView({
  row,
  columns,
  onPick,
}: {
  readonly row: GridRow;
  readonly columns: number;
  readonly onPick: PickChoice;
}) {
  if (row.kind === GRID_ROW.NAME) return <GroupName name={row.name} />;

  const lacking = columns - row.choices.length;

  return (
    <HStack spacing={0}>
      {row.choices.map((choice) => (
        <Choice key={choice.key} group={row.group} choice={choice} onPick={onPick} />
      ))}
      {Array.from({ length: lacking }, (_, at) => (
        <EmptyColumn key={`lacking-${String(at)}`} />
      ))}
    </HStack>
  );
}

/** What a group's tab in the bar of groups wears: its glyph, else its first choice, a step smaller than a choice. */
function GroupMark({ group }: { readonly group: IconPickerGroup }) {
  const colors = useColors();
  const side = useScaledSize(BAR_MARK_SIDE);
  const first = group.choices[0];

  if (group.glyph !== undefined)
    return <GlyphImage glyph={group.glyph} color={colors.TEXT_MUTED} />;

  if (first === undefined) return null;

  return <ChoiceFace look={first.look} side={side} />;
}

/**
 * The bar of groups across the sheet, as the panel's emoji picker's
 * category bar: each group's mark, a press scrolling the grid to the
 * group's name, the group in view ruled under in the ink and heard as
 * selected.
 */
function GroupBar({
  groups,
  inView,
  onJump,
}: {
  readonly groups: readonly IconPickerGroup[];
  readonly inView: string | undefined;
  readonly onJump: (group: string) => void;
}) {
  const colors = useColors();

  return (
    <HStack
      spacing={0}
      modifiers={[
        padding({ horizontal: SPACE.EDGE, top: SPACE.TIGHT }),
        accessibilityAddTraits(["isTabBar"]),
      ]}
    >
      {groups.map((group) => {
        const current = group.key === inView;

        return (
          <SwiftUIButton
            key={group.key}
            onPress={() => onJump(group.key)}
            modifiers={[
              buttonStyle("plain"),
              accessibilityLabel(group.name),
              ...(current ? [accessibilityAddTraits(["isSelected"])] : []),
            ]}
          >
            <VStack
              spacing={SPACE.TIGHT}
              modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]}
            >
              <GroupMark group={group} />
              <Rectangle
                modifiers={[
                  frame({ height: BAR_RULE_HEIGHT }),
                  foregroundStyle(current ? colors.TEXT : CLEAR),
                ]}
              />
            </VStack>
          </SwiftUIButton>
        );
      })}
    </HStack>
  );
}

/** The circle a swatch's color is led by in its menu, as the native module names a glyph: from the asset catalog or an SF Symbol. */
function swatchSymbol(): { readonly asset: string } | { readonly system: string } {
  const image = glyphImage(GLYPH.COLOR_SWATCH);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

/** The swatch's colors as the native module's menu of choices: each by its name, led by a circle in its fill, the one chosen checked. */
function swatchTree(swatch: IconPickerSwatch): string {
  const choices = swatch.colors.map(
    (each): MenuNode => ({
      kind: MENU_NODE.CHOICE,
      label: each.label,
      icon: { kind: MENU_ICON.GLYPH, ...swatchSymbol(), color: each.fill },
      on: each.key === swatch.chosen,
      heard: each.label,
    }),
  );

  return JSON.stringify({ groups: [choices] });
}

/**
 * The swatch: the color a pick takes as a filled circle, heard as the
 * swatch and the color chosen, whose press opens the system's menu of the
 * colors, each a row heard by its name and led by its circle, the one chosen
 * checked and heard selected, as the system offers a short list of choices.
 * Note that the menu is the native module's (`headerMenu`), as a face's
 * colors were before the sheet, rather than SwiftUI's palette picker, whose
 * one row ran past an iPhone's edge, hiding the colors beyond Blue with no
 * sign there were more.
 */
function Swatch({ swatch }: { readonly swatch: IconPickerSwatch }) {
  const colors = useColors();
  const side = useScaledSize(SWATCH_SIDE);
  const chosen = swatch.colors.find((each) => each.key === swatch.chosen);
  const tree = swatchTree(swatch);

  // Note that a press names its color by its place in the one group, as `swatchTree` stands them.
  const press = (path: readonly number[]) => {
    const color = swatch.colors[path[1] ?? -1];

    if (path[0] === 0 && color !== undefined) swatch.onChoose(color.key);
  };

  return (
    <HStack
      modifiers={[
        headerMenu(tree, press, undefined),
        buttonStyle("plain"),
        accessibilityLabel(`${swatch.label}, ${chosen?.label ?? ""}`),
        accessibilityAddTraits(["isButton"]),
      ]}
    >
      <Circle
        modifiers={[
          foregroundStyle(chosen?.fill ?? colors.TEXT_MUTED),
          frame({ width: side, height: side }),
        ]}
      />
    </HStack>
  );
}

/** The filter under the tabs: the system's search glyph and a field of one line on the raised fill, as a search field stands, and the swatch beside it where the tab picks a color. */
function FilterRow({
  prompt,
  onQuery,
  swatch,
}: {
  readonly prompt: string;
  readonly onQuery: (query: string) => void;
  readonly swatch: IconPickerSwatch | undefined;
}) {
  const colors = useColors();
  const text = useNativeState("");

  return (
    <HStack spacing={SPACE.ROW} modifiers={[padding({ horizontal: SPACE.EDGE })]}>
      <HStack
        spacing={SPACE.TIGHT * 2}
        modifiers={[
          padding({ horizontal: SPACE.ROW, vertical: SPACE.TIGHT * 2 }),
          background(
            colors.RAISED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.SIDEBAR_ROW }),
          ),
        ]}
      >
        <GlyphImage glyph={GLYPH.SEARCH} color={colors.TEXT_MUTED} />
        <TextField
          text={text}
          placeholder={prompt}
          onTextChange={onQuery}
          modifiers={[
            accessibilityLabel(prompt),
            autocorrectionDisabled(),
            textInputAutocapitalization("never"),
          ]}
        />
      </HStack>
      {swatch === undefined ? null : <Swatch swatch={swatch} />}
    </HStack>
  );
}

/**
 * The picker's page: its tabs, its filter and swatch, the bar of groups
 * while nothing is filtered and it offers more than one, its groups under
 * their names in one lazy stack of recycled rows, the name of the group in
 * view standing at the top (`NameBand`), and Remove and Close in its bar.
 * The group in view is the one whose row leads the grid, as the scroll view
 * reports it (`scrollPosition`, by the rows' keys), the first until it
 * reports one; a press in the bar scrolls its group's name row there. A
 * new tab, or a search's start or end, stands a new scroll view, as the
 * sheet opens on one, since a scroll view kept across one held its offset:
 * after a press in the bar it stood far past the few rows a search lists,
 * its grid blank. A keystroke within a search scrolls to the first row.
 */
function IconPickerPage(props: IconPickerSheetProps) {
  const colors = useColors();
  const position = useNativeState<string | null>(null);
  const [leading, setLeading] = useState<string | undefined>(undefined);
  const [filtering, setFiltering] = useState(false);
  const [built, setBuilt] = useState(0);
  const { groups, onQuery } = props;
  const rowSide = useScaledSize(CHOICE_SIDE) + 2 * (RING_GAP + RING_WIDTH);
  const columns = gridColumns(rowSide);
  const rows = useMemo(() => gridRows(groups, columns), [groups, columns]);
  const names = useMemo(() => nameRows(rows), [rows]);
  const leadRow = leading === undefined ? undefined : rows[Number(leading)];
  const inView = groups.find((group) => group.key === (leadRow?.group ?? groups[0]?.key));

  // Note that every choice hears one press that reads the caller's latest, so a choice redraws only when it changes, never because the caller's handler did.
  const latestPick = useRef(props.onPick);

  useEffect(() => {
    latestPick.current = props.onPick;
  });
  const onPick = useCallback<PickChoice>((group, key) => latestPick.current(group, key), []);

  // Note that a new tab, or a search's start or end, builds the grid's scroll view anew (`built`, its key), so the grid starts again from its top.
  const rebuild = () => {
    position.value = null;
    setLeading(undefined);
    setBuilt((count) => count + 1);
  };

  const jump = (group: string) => {
    const key = names.get(group);

    if (key === undefined) return;
    position.value = key;
    setLeading(key);
  };

  // Note that only a search's start or end builds the scroll view anew, since the bar's press scrolls the full grid far past what a search lists; a keystroke within a search scrolls back to the first row, so typing remounts nothing.
  const filter = (words: string) => {
    const searching = words.trim() !== "";

    if (searching === filtering) {
      position.value = rows.length === 0 ? null : placeKey(0);
      setLeading(undefined);
    } else {
      rebuild();
    }

    setFiltering(searching);
    onQuery(words);
  };

  const drawRow = useCallback(
    ({ item }: { readonly item: GridRow }) => (
      <GridRowView row={item} columns={columns} onPick={onPick} />
    ),
    [columns, onPick],
  );

  const tabs =
    props.tabs !== undefined && props.tabs.scopes.length > 1
      ? {
          ...props.tabs,
          scopes: props.tabs.scopes.map((scope) => ({
            ...scope,
            onPress: () => {
              rebuild();
              scope.onPress();
            },
          })),
        }
      : undefined;

  return (
    <NavigationStack modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        <VStack
          spacing={SPACE.ROW}
          modifiers={[
            background(colors.GROUPED),
            navigationTitle(props.title),
            navigationBarTitleDisplayMode("inline"),
          ]}
        >
          {tabs === undefined ? null : (
            <HStack modifiers={[padding({ horizontal: SPACE.EDGE })]}>
              <ScopeControl {...tabs} />
            </HStack>
          )}
          <FilterRow prompt={props.filterPrompt} onQuery={filter} swatch={props.swatch} />
          <VStack spacing={0}>
            {groups.length > 1 && !filtering ? (
              <>
                <GroupBar groups={groups} inView={inView?.key} onJump={jump} />
                <Divider />
              </>
            ) : (
              <Divider />
            )}
            <ZStack alignment="top">
              <Scroll
                key={built}
                bar={SCROLL_BAR.APART}
                modifiers={[
                  scrollPosition(position, {
                    anchor: "top",
                    onChange: (key) => setLeading(key ?? undefined),
                  }),
                ]}
              >
                <LazyVStack
                  alignment="leading"
                  spacing={SPACE.TIGHT}
                  modifiers={[
                    padding({ horizontal: SPACE.EDGE, bottom: SPACE.PAGE }),
                    scrollTargetLayout(),
                  ]}
                >
                  {groups.length === 0 ? (
                    <Text
                      modifiers={[foregroundStyle(colors.TEXT_MUTED), padding({ top: SPACE.EDGE })]}
                    >
                      {props.empty}
                    </Text>
                  ) : (
                    <LazyVStack.ForEach
                      data={rows}
                      keyExtractor={gridRowKey}
                      overscanCount={OVERSCAN_ROWS}
                      estimatedItemSize={rowSide}
                    >
                      {drawRow}
                    </LazyVStack.ForEach>
                  )}
                </LazyVStack>
              </Scroll>
              {inView === undefined ? null : <NameBand name={inView.name} />}
            </ZStack>
          </VStack>
        </VStack>
        <Toolbar.Content>
          {props.onRemove === undefined ? null : (
            <ToolbarItem placement="cancellationAction">
              <SwiftUIButton label={WORDS.REMOVE} onPress={props.onRemove} />
            </ToolbarItem>
          )}
          <ToolbarItem placement="confirmationAction">
            <SwiftUIButton label={WORDS.CLOSE} onPress={props.onClose} />
          </ToolbarItem>
        </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  );
}

/**
 * The app's one icon picker, the panel's `IconPicker` in the way iOS picks
 * an icon, as Notion's and Apple's icon sheets do: a sheet at full height
 * over the screen that opens it, its title in its bar, Remove at its
 * leading end where the icon can be taken away and Close at its trailing
 * end; its tabs, where it has more than one, as the system's segmented
 * control; a filter under them with the color a pick takes beside it, a
 * swatch opening the system's menu of the colors by name, where the tab
 * shown picks a color;
 * and the choices in named groups, each a grid of even columns, eight at the
 * default text size and fewer as the reader's text grows, of pictures or emoji, the ones chosen ringed in copper. Where it offers more
 * than one group and nothing is filtered, a bar of them stands over the
 * grid, as the panel's category bar does, each group's glyph or first
 * choice scrolling to it and the group in view ruled under; the name of
 * the group in view stands at the grid's top while its choices scroll under
 * it. Its rows stand in one lazy stack that builds only those near the
 * screen and reuses them as it scrolls (`LazyVStack.ForEach`), so a picker
 * of every emoji or every glyph lists them all. The caller narrows its
 * groups by the filter's words (`onQuery`), so a filter finds what the
 * panel's search would; a tap hands on the choice's group and key, and the
 * caller picks it and puts the sheet away. It stands on the lifted ground
 * in a host of its own beside its screen, as every sheet of choices does.
 */
export function IconPickerSheet(props: IconPickerSheetProps) {
  return (
    <ElevatedGround>
      <IconPickerHost {...props} />
    </ElevatedGround>
  );
}

/** The sheet itself, under its lifted ground. */
function IconPickerHost(props: IconPickerSheetProps) {
  const colors = useColors();

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={props.presented}
        onIsPresentedChange={(shown) => {
          if (!shown) props.onClose();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["large"]),
            presentationDragIndicator("hidden"),
            presentationBackground(colors.GROUPED),
          ]}
        >
          <IconPickerPage {...props} />
        </Group>
      </BottomSheet>
    </Host>
  );
}
