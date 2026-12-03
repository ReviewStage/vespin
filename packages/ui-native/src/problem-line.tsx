import { HStack } from "@expo/ui/swift-ui";
import { accessibilityIdentifier, foregroundStyle } from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export function ProblemLine({
  text,
  id,
}: {
  readonly text: string;
  readonly id?: string | undefined;
}) {
  const colors = useColors();

  return (
    <HStack
      spacing={GLYPH_GAP.COMPACT}
      alignment="firstTextBaseline"
      modifiers={id === undefined ? [] : [accessibilityIdentifier(id)]}
    >
      <GlyphImage glyph={GLYPH.FAILED} textStyle={TYPE_ROLE.ROW_LINE} color={colors.ATTENTION} />
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        {text}
      </Text>
    </HStack>
  );
}
