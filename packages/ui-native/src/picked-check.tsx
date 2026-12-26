import { Image } from "@expo/ui/swift-ui";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { NativeGlyph } from "./native-glyph.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE } from "./tokens/space.js";

const PICKED_MARK = GLYPH.CHECK;

const PICKED_MARK_SIZE = MARK_SIZE.PICKED;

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

export function NativePickedCheck() {
  const colors = useColors();
  const markSize = useScaledSize(PICKED_MARK_SIZE);

  return (
    <NativeGlyph glyph={PICKED_MARK} size={markSize} color={colors.ACCENT} weight="semibold" />
  );
}
