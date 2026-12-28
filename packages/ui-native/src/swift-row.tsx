import { Button, HStack, Label } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import { background, disabled, padding, tint } from "@expo/ui/swift-ui/modifiers";
import type { ReactElement } from "react";
import { useColorScheme } from "react-native";
import { LookIcon, menuActContent } from "./glyph-label.js";
import { heldMenuFrame } from "./held-menu-model.js";
import { HeldForMenu } from "./hosted-views.js";
import { rowMenu } from "./interactions.js";
import {
  choiceLook,
  filledGroups,
  type LongPressGroup,
  MENU_ICON,
  type MenuGroup,
  type MenuInks,
  type MenuLead,
  menuPressAt,
  menuTree,
  ROW_ACTION_TONE,
  type RowAction,
  saysUnder,
} from "./row-menu-model.js";
import type { PreviewTree } from "./row-preview-model.js";
import { sectionInk } from "./section-ink.js";
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { RADIUS } from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";

export type { LongPressGroup, RowAction };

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
