import { Button, HStack, Label, RoundedRectangle, ZStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  alignmentGuide,
  background,
  disabled,
  foregroundStyle,
  frame,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listRowSeparatorTint,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactElement, type ReactNode, useContext } from "react";
import { useColorScheme } from "react-native";
import { LookIcon, menuActContent } from "./glyph-label.js";
import { heldMenuFrame } from "./held-menu-model.js";
import { HeldForMenu } from "./hosted-views.js";
import { rowMenu } from "./interactions.js";
import { type RowInset, useRowInset } from "./layout-margin.js";
import {
  choiceLook,
  filledGroups,
  type LongPressGroup,
  MENU_ICON,
  type MenuChoice,
  type MenuGroup,
  type MenuInks,
  type MenuLead,
  menuPressAt,
  menuTree,
  ROW_ACTION_TONE,
  type RowAction,
  type RowActionTone,
  type RowSubmenu,
  type RowSwipe,
  saysUnder,
} from "./row-menu-model.js";
import { RowSelectedContext } from "./row-open.js";
import type { PreviewTree } from "./row-preview-model.js";
import { sectionInk } from "./section-ink.js";
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import {
  LEAD_COLUMN,
  type LeadColumn,
  RADIUS,
  RADIUS_OFF_GRID,
  ROW_INSET,
  SPACE,
} from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";

export {
  type LongPressGroup,
  type MenuChoice,
  ROW_ACTION_TONE,
  type RowAction,
  type RowActionTone,
  type RowSubmenu,
  type RowSwipe,
};

export function actionButton(
  action: RowAction,
  colors: BrandColors,
  ink: string = colors.TEXT_MUTED,
  roled = true,
) {
  const destructive = roled && action.tone === ROW_ACTION_TONE.DESTRUCTIVE;

  return (
    <Button
      key={action.label}
      {...menuActContent(action.label, action.symbol, action.detail)}
      role={destructive ? "destructive" : "default"}
      onPress={action.onPress}
      modifiers={[
        ...(destructive ? [] : [tint(ink)]),
        ...(action.disabled === true ? [disabled(true)] : []),
      ]}
    />
  );
}

export function choiceContent(
  choice: MenuLead & { readonly label: string; readonly detail?: string | undefined },
  colors: BrandColors,
) {
  const look = choiceLook(choice);
  const toneInk = (tone: StatusTone) => toneColor(colors, tone);

  if (look === undefined && choice.detail === undefined) return { label: choice.label };

  if (choice.detail === undefined || !saysUnder(choice))
    return {
      children: (
        <Label
          title={choice.label}
          icon={look === undefined ? undefined : <LookIcon look={look} toneInk={toneInk} />}
        />
      ),
    };

  const head = look?.kind === MENU_ICON.GLYPH ? { ...look, under: undefined } : look;

  return {
    children: (
      <>
        <Text>{choice.label}</Text>
        <Text>{choice.detail}</Text>
        {head === undefined ? null : <LookIcon look={head} toneInk={toneInk} />}
      </>
    ),
  };
}

export function RailWell({
  size,
  fill,
  children,
}: {
  readonly size: number;
  readonly fill: string;
  readonly children: ReactNode;
}) {
  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      <RoundedRectangle cornerRadius={RADIUS_OFF_GRID.BLOCK} modifiers={[foregroundStyle(fill)]} />
      {children}
    </ZStack>
  );
}

export function rowPlacement(
  colors: BrandColors,
  inset: RowInset,
  {
    selected = false,
    vertical = ROW_INSET.VERTICAL,
    indent = 0,
    dot = true,
    column,
    system = false,
    grouped = false,
    sidebarVertical,
    rule = true,
    apart = false,
  }: {
    readonly selected?: boolean | undefined;
    readonly vertical?: number | undefined;
    readonly indent?: number | undefined;
    readonly dot?: boolean | undefined;
    readonly column?: LeadColumn | undefined;
    readonly system?: boolean | undefined;
    readonly grouped?: boolean | undefined;
    readonly sidebarVertical?: number | undefined;
    readonly rule?: boolean | undefined;
    readonly apart?: boolean | undefined;
  } = {},
) {
  if (system) {
    const across = inset.margin - ROW_INSET.FILL;
    const verticalFill = sidebarVertical ?? ROW_INSET.VERTICAL;

    return [
      listRowBackground("clear"),
      ...(sidebarVertical === undefined
        ? []
        : [
            listRowInsets({
              leading: inset.margin,
              trailing: inset.margin,
              top: sidebarVertical,
              bottom: sidebarVertical,
            }),
          ]),
      ...(selected
        ? [
            padding({
              leading: across,
              trailing: across,
              vertical: verticalFill,
            }),
            background(
              colors.SELECTED,
              SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
            ),
            padding({
              leading: -across,
              trailing: -across,
              vertical: -verticalFill,
            }),
          ]
        : []),
    ];
  }

  if (grouped) {
    const cardVertical = vertical === ROW_INSET.VERTICAL ? ROW_INSET.CARD_VERTICAL : vertical;

    return [
      listRowBackground(selected ? colors.SELECTED : colors.RAISED),
      listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
      padding({
        leading: ROW_INSET.CARD_HORIZONTAL,
        trailing: ROW_INSET.CARD_HORIZONTAL,
        top: cardVertical,
        bottom: cardVertical,
      }),
      ...(rule && !selected ? [] : [listRowSeparator("hidden")]),
      listRowSeparatorTint(colors.CHIP_EDGE),
      alignmentGuide("listRowSeparatorLeading", inset.cardText + indent),
    ];
  }

  const leading = dot ? inset.dotted : inset.margin + (column ?? LEAD_COLUMN.ROW).gutter;

  return [
    listRowBackground("clear"),
    listRowInsets({ leading: 0, trailing: 0, top: apart ? SPACE.S4 : 0, bottom: 0 }),
    padding({
      leading: leading - ROW_INSET.FILL,
      trailing: inset.margin - ROW_INSET.FILL,
      top: vertical,
      bottom: vertical,
    }),
    ...(selected
      ? [
          background(
            colors.SELECTED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
          ),
          listRowSeparator("hidden"),
        ]
      : []),
    padding({ horizontal: ROW_INSET.FILL }),
    ...(rule ? [] : [listRowSeparator("hidden")]),
    listRowSeparatorTint(colors.CHIP_EDGE),
    alignmentGuide("listRowSeparatorLeading", inset.text + indent),
  ];
}

const KEPT_INSET_REACH = ROW_INSET.VERTICAL;

export function useKeptInsetSelection(id: string | undefined) {
  const colors = useColors();
  const inset = useRowInset();
  const selected = useContext(RowSelectedContext) === id && id !== undefined;
  const across = inset.margin - ROW_INSET.FILL;

  return {
    selected,
    fill: selected
      ? [
          padding({ horizontal: across, vertical: KEPT_INSET_REACH }),
          background(
            colors.SELECTED,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.M }),
          ),
          padding({ horizontal: -across, vertical: -KEPT_INSET_REACH }),
          listRowSeparator("hidden"),
        ]
      : [],
    heard: selected ? [accessibilityAddTraits(["isSelected"])] : [],
  };
}

function menuInks(colors: BrandColors, dark: boolean): MenuInks {
  return {
    act: colors.TEXT_MUTED,
    tone: (tone) => toneColor(colors, tone),
    section: (color) => sectionInk(color, dark),
  };
}

export function longPressTree(
  groups: readonly MenuGroup[],
  title: string | undefined,
  colors: BrandColors,
  dark: boolean,
  preview?: PreviewTree | undefined,
): string {
  return JSON.stringify({
    title,
    groups: menuTree(groups, menuInks(colors, dark)),
    preview,
  });
}

export function LongPressMenu({
  groups,
  title,
  ground,
  children,
}: {
  readonly groups: readonly LongPressGroup[];
  readonly title?: string | undefined;
  readonly ground?: readonly string[] | undefined;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";

  if (filledGroups(groups).length === 0) return children;

  const tree = longPressTree(groups, title, colors, dark);
  const card = SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L });
  const { across, down } = heldMenuFrame(ground, true);

  return (
    <HStack
      modifiers={[
        padding({ horizontal: across, vertical: down }),
        ...(ground === undefined
          ? []
          : [...ground].reverse().map((color) => background(color, card))),
        rowMenu(
          tree,
          false,
          (path) => menuPressAt(groups, path)?.(),
          ground === undefined ? 0 : RADIUS.L,
        ),
        padding({ horizontal: -across, vertical: -down }),
      ]}
    >
      <HeldForMenu>{children}</HeldForMenu>
    </HStack>
  );
}
