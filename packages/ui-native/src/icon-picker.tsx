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
  scrollDismissesKeyboard,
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
import { BUZZ, buzz } from "./haptics.js";
import { headerMenu } from "./interactions.js";
import { MANAGER_FACE_EDGE_WIDTH, MANAGER_FACE_EMOJI_SCALE } from "./manager-face-look.js";
import { replayPrivate } from "./replay-private.js";
import { MENU_ICON, MENU_NODE, type MenuNode } from "./row-menu-model.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const GRID_COLUMNS = 8;

const GRID_WIDTH = 320;

const CHOICE_SIDE = MARK_SIZE.ICON_CHOICE;

const RING_WIDTH = MARK_SIZE.RING;

const RINGED_ROOM = MARK_SIZE.RINGED_ROOM;

const BARE_EMOJI_SCALE = 0.8;

const GLYPH_SCALE = 0.75;

const BAR_MARK_SIDE = MARK_SIZE.PICKER_MARK;

const BAR_RULE_HEIGHT = MARK_SIZE.RULE;

const SWATCH_SIDE = MARK_SIZE.PICKER_MARK;

const OVERSCAN_ROWS = 12;

const CLEAR = "#00000000";

const WORDS = {
  REMOVE: "Remove",
  CLOSE: "Close",
} as const;

const GRID_ROW = {
  NAME: "name",
  CHOICES: "choices",
} as const;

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
      readonly ink: string;
    }
  | {
      readonly kind: typeof ICON_PICKER_LOOK.EMOJI;
      readonly emoji: string;
      readonly disc?: string | undefined;
      readonly edge?: string | undefined;
    };

export type IconPickerChoice = {
  readonly key: string;
  readonly label: string;
  readonly look: IconPickerLook;
  readonly picked: boolean;
};

type IconPickerGroup = {
  readonly key: string;
  readonly name: string;
  readonly choices: readonly IconPickerChoice[];
  readonly glyph?: Glyph | undefined;
};

type IconPickerColor = {
  readonly key: string;
  readonly label: string;
  readonly fill: string;
};

type IconPickerSwatch = {
  readonly label: string;
  readonly colors: readonly IconPickerColor[];
  readonly chosen: string;
  readonly onChoose: (key: string) => void;
};

type IconPickerSheetProps = {
  readonly title: string;
  readonly presented: boolean;
  readonly onClose: () => void;
  readonly onRemove?: (() => void) | undefined;
  readonly tabs?: ListScopes | undefined;
  readonly filterPrompt: string;
  readonly onQuery: (query: string) => void;
  readonly swatch?: IconPickerSwatch | undefined;
  readonly empty: string;
  readonly groups: readonly IconPickerGroup[];
  readonly onPick: (group: string, key: string) => void;
};

type GridRow = { readonly group: string } & (
  | { readonly kind: typeof GRID_ROW.NAME; readonly name: string }
  | { readonly kind: typeof GRID_ROW.CHOICES; readonly choices: readonly IconPickerChoice[] }
);

type PickChoice = (group: string, key: string) => void;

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
  const ringed = side + RINGED_ROOM;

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

function EmptyColumn() {
  return <Spacer modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]} />;
}

function gridColumns(ringed: number): number {
  return Math.max(1, Math.min(GRID_COLUMNS, Math.floor(GRID_WIDTH / ringed)));
}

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

function gridRowKey(_row: GridRow, at: number): string {
  return placeKey(at);
}

function placeKey(at: number): string {
  return String(at);
}

function nameRows(rows: readonly GridRow[]): ReadonlyMap<string, string> {
  const places = new Map<string, string>();

  rows.forEach((row, at) => {
    if (row.kind === GRID_ROW.NAME) places.set(row.group, gridRowKey(row, at));
  });

  return places;
}

function GroupName({ name }: { readonly name: string }) {
  const colors = useColors();

  return (
    <HStack modifiers={[padding({ top: SPACE.S4, bottom: SPACE.S1 })]}>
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

function NameBand({ name }: { readonly name: string }) {
  const colors = useColors();

  return (
    <VStack
      modifiers={[
        padding({ horizontal: SPACE.S4 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        background(colors.GROUPED),
        accessibilityHidden(true),
      ]}
    >
      <GroupName name={name} />
    </VStack>
  );
}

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

function GroupMark({ group }: { readonly group: IconPickerGroup }) {
  const colors = useColors();
  const side = useScaledSize(BAR_MARK_SIDE);
  const first = group.choices[0];

  if (group.glyph !== undefined)
    return <GlyphImage glyph={group.glyph} color={colors.TEXT_MUTED} />;

  if (first === undefined) return null;

  return <ChoiceFace look={first.look} side={side} />;
}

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
        padding({ horizontal: SPACE.S4, top: SPACE.S1 }),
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
            <VStack spacing={SPACE.S1} modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]}>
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

function swatchSymbol(): { readonly asset: string } | { readonly system: string } {
  const image = glyphImage(GLYPH.COLOR_SWATCH);

  return "assetName" in image ? { asset: image.assetName } : { system: image.systemName };
}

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

function Swatch({ swatch }: { readonly swatch: IconPickerSwatch }) {
  const colors = useColors();
  const side = useScaledSize(SWATCH_SIDE);
  const chosen = swatch.colors.find((each) => each.key === swatch.chosen);
  const tree = swatchTree(swatch);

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
    <HStack spacing={SPACE_OFF_GRID.S2_5} modifiers={[padding({ horizontal: SPACE.S4 })]}>
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          padding({ horizontal: SPACE_OFF_GRID.S2_5, vertical: SPACE.S2 }),
          background(
            colors.RAISED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
          ),
        ]}
      >
        <GlyphImage glyph={GLYPH.SEARCH} color={colors.TEXT_MUTED} />
        <TextField
          text={text}
          placeholder={prompt}
          onTextChange={onQuery}
          modifiers={[
            replayPrivate(),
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

function IconPickerPage(props: IconPickerSheetProps) {
  const colors = useColors();
  const position = useNativeState<string | null>(null);
  const [leading, setLeading] = useState<string | undefined>(undefined);
  const [filtering, setFiltering] = useState(false);
  const [built, setBuilt] = useState(0);
  const { groups, onQuery } = props;
  const rowSide = useScaledSize(CHOICE_SIDE) + RINGED_ROOM;
  const columns = gridColumns(rowSide);
  const rows = useMemo(() => gridRows(groups, columns), [groups, columns]);
  const names = useMemo(() => nameRows(rows), [rows]);
  const leadRow = leading === undefined ? undefined : rows[Number(leading)];
  const inView = groups.find((group) => group.key === (leadRow?.group ?? groups[0]?.key));

  const latestPick = useRef(props.onPick);

  useEffect(() => {
    latestPick.current = props.onPick;
  });

  const onPick = useCallback<PickChoice>((group, key) => {
    buzz(BUZZ.SELECTION);
    latestPick.current(group, key);
  }, []);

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
          spacing={SPACE_OFF_GRID.S2_5}
          modifiers={[
            background(colors.GROUPED),
            navigationTitle(props.title),
            navigationBarTitleDisplayMode("inline"),
          ]}
        >
          {tabs === undefined ? null : (
            <HStack modifiers={[padding({ horizontal: SPACE.S4 })]}>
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
                  scrollDismissesKeyboard("interactively"),
                  scrollPosition(position, {
                    anchor: "top",
                    onChange: (key) => setLeading(key ?? undefined),
                  }),
                ]}
              >
                <LazyVStack
                  alignment="leading"
                  spacing={SPACE.S1}
                  modifiers={[
                    padding({ horizontal: SPACE.S4, bottom: SPACE.S5 }),
                    scrollTargetLayout(),
                  ]}
                >
                  {groups.length === 0 ? (
                    <Text
                      modifiers={[foregroundStyle(colors.TEXT_MUTED), padding({ top: SPACE.S4 })]}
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

export function IconPickerSheet(props: IconPickerSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return (
    <ElevatedGround>
      <IconPickerHost {...props} />
    </ElevatedGround>
  );
}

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
