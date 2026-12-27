import { HStack, Image } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  fixedSize,
  foregroundStyle,
  monospacedDigit,
} from "@expo/ui/swift-ui/modifiers";
import type { UsageHold } from "@repo/features/agent-status";
import { distanceText } from "@repo/features/time-format";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { useMinute } from "./minute.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export function UsageHoldMark({ hold }: { readonly hold: UsageHold }) {
  const colors = useColors();
  const now = useMinute();
  const clock = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image
        {...glyphImage(GLYPH.TIME)}
        size={clock}
        color={colors.ATTENTION}
        modifiers={[accessibilityHidden(true)]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          monospacedDigit(),
          foregroundStyle(colors.TEXT_MUTED),
          fixedSize(),
        ]}
      >
        {distanceText(Math.max(0, hold.resetsAt - now))}
      </Text>
    </HStack>
  );
}
