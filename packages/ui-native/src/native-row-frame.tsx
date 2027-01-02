import { VERB } from "@repo/features/words";
import { type ReactElement, type ReactNode, useContext, useMemo } from "react";
import { PixelRatio, StyleSheet, useColorScheme, View, type ViewProps } from "react-native";
import { useSizeScale, useVoiceOver } from "./accessibility.js";
import { ConfirmAsk, type RowQuestion } from "./asks.js";
import { ContextMenu } from "./context-menu.js";
import { GLYPH } from "./glyph.js";
import { type RowDrop, rowDropCarries } from "./interactions.js";
import { keptDrawing, useKept } from "./kept.js";
import { useRowInset } from "./layout-margin.js";
import { RowPress } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { RowDragDrop } from "./row-drag-drop.js";
import { heardValue, type RowActs } from "./row-look.js";
import { heardActs, type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import {
  RowApartContext,
  RowGroupedContext,
  RowLiftGroundContext,
  RowOpenContext,
  RowPickContext,
  RowSelectedContext,
  RowSidebarPickedContext,
  RowSystemLookContext,
  RowWidthContext,
} from "./row-open.js";
import { previewTree } from "./row-preview-model.js";
import { NO_SWIPES, SwipeRow } from "./swipe-row.js";
import { toneColor, useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  LAYOUT_SIZE,
  LEAD_COLUMN,
  type LeadColumn,
  RADIUS,
  ROW_INSET,
  ROW_MIN_HEIGHT,
  SPACE,
} from "./tokens/space.js";

const NO_ACTS: LongPressGroup = [];

const styles = StyleSheet.create({
  row: { justifyContent: "center" },
  fill: { position: "absolute", top: 0, bottom: 0 },
  rule: { position: "absolute", bottom: 0, height: CARD_SIZE.EDGE },
});

export interface RowPlace {
  readonly cardHorizontal?: number | undefined;
  readonly vertical?: number | undefined;
  readonly indent?: number | undefined;
  readonly dot?: boolean | undefined;
  readonly column?: LeadColumn | undefined;
  readonly rule?: boolean | undefined;
  readonly sidebarVertical?: number | undefined;
}

function RowFill({ across, corner }: { readonly across: number; readonly corner: number }) {
  const colors = useColors();

  return (
    <View
      style={[
        styles.fill,
        {
          left: across,
          right: across,
          borderRadius: corner,
          backgroundColor: colors.SELECTED,
        },
      ]}
    />
  );
}

function RowRule({ indent = 0 }: Pick<RowPlace, "indent">) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.rule,
        {
          left: (grouped ? inset.cardText : inset.text) + indent,
          right: grouped ? SPACE.S5 : inset.margin,
          backgroundColor: colors.CHIP_EDGE,
        },
      ]}
    />
  );
}

export function RowGround({
  cardHorizontal = ROW_INSET.CARD_HORIZONTAL,
  vertical = ROW_INSET.VERTICAL,
  indent,
  dot = true,
  column = LEAD_COLUMN.ROW,
  rule = true,
  sidebarVertical,
  filled = false,
  children,
}: RowPlace & { readonly filled?: boolean | undefined; readonly children: ReactNode }) {
  const colors = useColors();
  const inset = useRowInset();
  const system = useContext(RowSystemLookContext);
  const grouped = useContext(RowGroupedContext);
  const apart = useContext(RowApartContext);

  const cardVertical = vertical === ROW_INSET.VERTICAL ? ROW_INSET.CARD_VERTICAL : vertical;

  if (system) {
    const reach = ROW_INSET.FILL - inset.margin;

    const across =
      sidebarVertical === undefined ? LAYOUT_SIZE.SIDEBAR.INSET : LAYOUT_SIZE.SIDEBAR.AGENT_INSET;

    return (
      <View style={[styles.row, { minHeight: LAYOUT_SIZE.SIDEBAR.ROW, paddingHorizontal: across }]}>
        <View style={{ paddingVertical: sidebarVertical ?? ROW_INSET.VERTICAL }}>
          {filled ? <RowFill across={reach} corner={RADIUS.L} /> : null}
          {children}
        </View>
      </View>
    );
  }

  const place = grouped
    ? {
        paddingHorizontal: cardHorizontal,
        paddingVertical: cardVertical,
        backgroundColor: filled ? colors.SELECTED : colors.RAISED,
      }
    : {
        paddingLeft: dot ? inset.dotted : inset.margin + column.gutter,
        paddingRight: inset.margin,
        paddingVertical: vertical,
      };

  const ruled = rule && !filled;

  return (
    <View style={{ paddingTop: apart && !grouped ? SPACE.S4 : 0 }}>
      <View style={[styles.row, place, { minHeight: ROW_MIN_HEIGHT }]}>
        {filled && !grouped ? <RowFill across={ROW_INSET.FILL} corner={RADIUS.M} /> : null}
        {children}
      </View>
      {ruled ? <RowRule indent={indent} /> : null}
    </View>
  );
}

function RowAsk({ question }: { readonly question: RowQuestion | undefined }) {
  return question === undefined ? null : (
    <ConfirmAsk {...question} destructive={question.destructive !== false} />
  );
}

export function NativeRowFrame({
  id,
  onPress,
  row,
  opened,
  heard,
  trailingActions = [],
  leadingActions = [],
  menu: given,
  preview,
  link,
  question,
  onDrop,
  testId,
  menuOpens = true,
  heardActs: heardFirst = NO_ACTS,
  rule = true,
  ...place
}: RowActs &
  RowPlace & {
    readonly id?: string | undefined;
    readonly onPress?: (() => void) | undefined;
    readonly row: ReactElement;
    readonly opened?: ReactNode;
    readonly testId?: string | undefined;
    readonly menuOpens?: boolean | undefined;
    readonly heardActs?: LongPressGroup | undefined;
  }) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const scale = useSizeScale();
  const voiceOver = useVoiceOver();
  const width = useContext(RowWidthContext);
  const open = useContext(RowOpenContext);
  const picked = useContext(RowPickContext);
  const system = useContext(RowSystemLookContext);
  const liftGround = useContext(RowLiftGroundContext);
  const chosen = useContext(RowSelectedContext);
  const sidebarChosen = useContext(RowSidebarPickedContext);
  const selected = id !== undefined && (chosen === id || (system && sidebarChosen === id));
  const groups = given ?? [[...trailingActions, ...leadingActions]];

  const opens =
    onPress ??
    (open === undefined || id === undefined
      ? undefined
      : () => {
          picked?.();
          open(id);
        });

  const opening: LongPressGroup =
    !menuOpens || preview === undefined || opens === undefined
      ? NO_ACTS
      : [
          {
            label: VERB.OPEN,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: opens,
          },
        ];

  const drawn = [opening, ...groups];
  const acts = heardActs([heardFirst, ...drawn]);

  const value = heard === undefined ? undefined : heardValue(heard.value);

  const dropped =
    onDrop === undefined
      ? undefined
      : (drop: RowDrop) => {
          const others = { ...drop, texts: drop.texts.filter((each) => each !== link) };

          if (!rowDropCarries(others)) return;
          onDrop(others);

          if (id !== undefined) open?.(id);
        };

  const pixelRatio = PixelRatio.get();
  const previewed = useKept(preview, keptDrawing);

  const tree = useMemo(
    () =>
      previewed === undefined
        ? undefined
        : previewTree(previewed, {
            colors,
            tone: (tone) => toneColor(colors, tone),
            scale,
            dark,
            pixelRatio,
          }),
    [previewed, colors, scale, dark, pixelRatio],
  );

  const peek = tree === undefined ? undefined : { tree, onPress: () => opens?.() };

  const hears = {
    accessible: heard !== undefined,
    accessibilityRole: opens === undefined ? undefined : "button",
    accessibilityLabel: heard?.label,
    accessibilityValue: value === undefined ? undefined : { text: value },
    accessibilityState: { selected },
    accessibilityActions: acts.map(({ name }) => ({ name, label: name })),
    onAccessibilityAction: ({ nativeEvent }) =>
      acts.find(({ name }) => name === nativeEvent.actionName)?.onPress(),
    onAccessibilityTap: opens,
    testID: testId,
  } as const satisfies ViewProps;

  const swipes =
    voiceOver && heard !== undefined
      ? NO_SWIPES
      : { leading: leadingActions, trailing: trailingActions };

  const headed = opened !== undefined && opened !== null;

  return (
    <RowDragDrop link={link} onDrop={dropped}>
      {(targeted) => (
        <SwipeRow swipes={swipes} width={width}>
          <ContextMenu
            groups={drawn}
            preview={peek}
            corner={system ? 0 : RADIUS.L}
            style={{ backgroundColor: liftGround }}
          >
            <RowPress onPress={opens}>
              <View {...(headed ? undefined : hears)}>
                <RowGround {...place} rule={false} filled={selected || targeted}>
                  <ReplayPrivate>
                    <View {...(headed ? hears : undefined)}>{row}</View>
                    {opened}
                  </ReplayPrivate>
                </RowGround>
              </View>
            </RowPress>
          </ContextMenu>
          {rule && !system && !selected && !targeted ? <RowRule indent={place.indent} /> : null}
          <RowAsk question={question} />
        </SwipeRow>
      )}
    </RowDragDrop>
  );
}
