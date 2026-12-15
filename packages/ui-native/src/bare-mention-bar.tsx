import { Button, HStack } from "@expo/ui/swift-ui";
import {
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  lineLimit,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { type MentionSuggestion, SuggestionMark } from "./composer-head.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import { BAR_MARGIN } from "./glass-bar.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLASS_SHADOW_ROOM, GLYPH_GAP, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const MENTION_HINT = "Mention";

const BARE_MENTION_TEST_ID = "bare-mention-suggestion";

export interface BareMentionOffer {
  readonly suggestions: readonly MentionSuggestion[];
  readonly pick: (id: string) => void;
}

export function BareMentionBar({
  suggestions,
  onPick,
}: {
  readonly suggestions: readonly MentionSuggestion[];
  readonly onPick: (id: string) => void;
}) {
  const colors = useColors();

  if (suggestions.length === 0) return null;

  return (
    <FadingScroll inset={{ leading: BAR_MARGIN, trailing: BAR_MARGIN }}>
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          fixedSize({ horizontal: true }),
          padding({
            vertical: GLASS_SHADOW_ROOM,
            horizontal: BAR_MARGIN,
          }),
        ]}
      >
        {suggestions.map((item) => (
          <Button
            key={item.id}
            onPress={() => onPick(item.id)}
            modifiers={[
              buttonStyle("glass"),
              tint(colors.TEXT),
              accessibilityLabel(item.name),
              accessibilityHint(MENTION_HINT),
              accessibilityIdentifier(BARE_MENTION_TEST_ID),
            ]}
          >
            <HStack spacing={GLYPH_GAP.REGULAR}>
              <SuggestionMark glyph={item.glyph} mark={item.mark} />
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
                  foregroundStyle(colors.TEXT),
                  lineLimit(1),
                ]}
              >
                {item.name}
              </Text>
            </HStack>
          </Button>
        ))}
      </HStack>
    </FadingScroll>
  );
}
