import { HStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import { background, padding } from "@expo/ui/swift-ui/modifiers";
import { type ReactElement, useMemo } from "react";
import { useColorScheme } from "react-native";
import { heldMenuFrame } from "./held-menu-model.js";
import { HeldForMenu } from "./hosted-views.js";
import { rowMenu } from "./interactions.js";
import { keptDrawing, useKept } from "./kept.js";
import {
  filledGroups,
  type LongPressGroup,
  type MenuGroup,
  type MenuInks,
  menuPressAt,
  menuTree,
} from "./row-menu-model.js";
import type { PreviewTree } from "./row-preview-model.js";
import { sectionInk } from "./section-ink.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { RADIUS } from "./tokens/space.js";

export function menuInks(colors: BrandColors, dark: boolean): MenuInks {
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
  const drawing = useKept(groups, keptDrawing);

  const tree = useMemo(
    () => longPressTree(drawing, title, colors, dark),
    [drawing, title, colors, dark],
  );

  if (filledGroups(groups).length === 0) return children;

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
