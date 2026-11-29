// picked-check.tsx -- the copper check a picked row stands at its end, the one pick look every list of choices draws.

import { Image } from "@expo/ui/swift-ui";
import { font } from "@expo/ui/swift-ui/modifiers";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { useColors } from "./tokens/colors.js";

/** The picked row's check, as iOS's own Settings draws it at a row's end. */
const PICKED_MARK = GLYPH.CHECK;

/** The check's size, as small and heavy as the system's own. */
const PICKED_MARK_SIZE = 15;

/** The picked row's copper check at its end, as iOS's own Settings checks a choice: the one pick look every list of choices draws, a decide ask's card among them. */
export function PickedCheck() {
  const colors = useColors();
  const markSize = useScaledSize(PICKED_MARK_SIZE);

  return (
    <Image
      {...glyphImage(PICKED_MARK)}
      size={markSize}
      color={colors.ACCENT}
      modifiers={[font({ size: markSize, weight: "semibold" })]}
    />
  );
}
