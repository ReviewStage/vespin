import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  background,
  fixedSize,
  foregroundStyle,
  lineLimit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { BADGE_INSET, RADIUS_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export const KIND_BADGE = {
  MANAGER: "manager",
  AGENT: "agent",
} as const;

export type KindBadgeKind = (typeof KIND_BADGE)[keyof typeof KIND_BADGE];

export const KIND_BADGE_WORDS = {
  [KIND_BADGE.MANAGER]: "MANAGER",
  [KIND_BADGE.AGENT]: "AGENT",
} as const satisfies Record<KindBadgeKind, string>;

export const KIND_BADGE_HEARD = {
  [KIND_BADGE.MANAGER]: "Manager",
  [KIND_BADGE.AGENT]: "Agent",
} as const satisfies Record<KindBadgeKind, string>;

export function KindBadge({ kind }: { readonly kind: KindBadgeKind }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.BADGE, weight: "semibold" }),
        foregroundStyle(colors.TEXT_MUTED),
        lineLimit(1),
        fixedSize(),
        padding({ horizontal: BADGE_INSET.HORIZONTAL, vertical: BADGE_INSET.VERTICAL }),
        background(
          colors.FILL_STRONG,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS_OFF_GRID.BADGE }),
        ),
        accessibilityHidden(),
      ]}
    >
      {KIND_BADGE_WORDS[kind]}
    </Text>
  );
}
