import { Button, Image, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  hidden,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const JUMP_TO_LATEST = "Jump to latest";

const LINE_OF_WORDS = " ";

export function JumpToLatest({ onPress }: { readonly onPress: () => void }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      onPress={() => {
        buzz(BUZZ.LIGHT);
        onPress();
      }}
      modifiers={[buttonStyle("glass"), tint(colors.TEXT), accessibilityLabel(JUMP_TO_LATEST)]}
    >
      <ZStack>
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), hidden(), accessibilityHidden()]}
        >
          {LINE_OF_WORDS}
        </Text>
        <Image {...glyphImage(GLYPH.JUMP_DOWN)} size={glyph} />
      </ZStack>
    </Button>
  );
}
