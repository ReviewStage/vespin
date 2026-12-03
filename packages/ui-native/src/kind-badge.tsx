// kind-badge.tsx -- the small badge after a Manager's or an agent's name that says what kind of thing it is, as Slack's APP badge follows a bot's name.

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
import { BADGE_INSET, RADIUS } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** What a row's badge says it is: a Manager, or an agent the reader talks to directly, as Home and DMs list both beside tasks (round 4, Nov 27, 2026). */
export const KIND_BADGE = {
  MANAGER: "manager",
  AGENT: "agent",
} as const;

export type KindBadgeKind = (typeof KIND_BADGE)[keyof typeof KIND_BADGE];

/** Each kind's word, in capitals as Slack's APP badge stands its own. */
const KIND_BADGE_WORDS = {
  [KIND_BADGE.MANAGER]: "MANAGER",
  [KIND_BADGE.AGENT]: "AGENT",
} as const satisfies Record<KindBadgeKind, string>;

/** What a row of a kind is heard as after its name: "Manager", "Agent". */
export const KIND_BADGE_HEARD = {
  [KIND_BADGE.MANAGER]: "Manager",
  [KIND_BADGE.AGENT]: "Agent",
} as const satisfies Record<KindBadgeKind, string>;

/**
 * A kind's badge after a name: its word in capitals in the muted ink on the
 * soft fill, on one line at every size, so a Manager's or an agent's row
 * never reads as a task's or a person's. It is never heard, since its row
 * says the kind in what it is heard as.
 */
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
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.BADGE }),
        ),
        accessibilityHidden(),
      ]}
    >
      {KIND_BADGE_WORDS[kind]}
    </Text>
  );
}
