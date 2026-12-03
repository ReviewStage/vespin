import { HStack, VStack } from "@expo/ui/swift-ui";
import { foregroundStyle, frame } from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize } from "./accessibility.js";
import { AskNote } from "./ask-card.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { useDockAbove } from "./dock-chips.js";
import { font } from "./font.js";
import { GlassBar } from "./glass-bar.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const ARCHIVED_WORDS = {
  SAYS: "This agent is archived",
  UNARCHIVE: "Unarchive",
} as const;

type EndPress = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly onPress: () => void;
};

function WordsWithPress({ words, press }: { readonly words: string; readonly press: EndPress }) {
  const colors = useColors();
  const large = useAccessibilitySize();

  const said = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        foregroundStyle(colors.TEXT_MUTED),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {words}
    </Text>
  );

  const button = (
    <Button
      label={press.label}
      symbol={press.symbol}
      look={BUTTON_LOOK.BORDERED}
      onPress={press.onPress}
    />
  );

  return large ? (
    <VStack alignment="leading" spacing={SPACE.TIGHT * 2}>
      {said}
      {button}
    </VStack>
  ) : (
    <HStack spacing={SPACE.ROW}>
      {said}
      {button}
    </HStack>
  );
}

export function ArchivedBar({
  note,
  onUnarchive,
}: {
  readonly note: string | undefined;
  readonly onUnarchive: () => void;
}) {
  const above = useDockAbove(undefined);

  return (
    <GlassBar head={note === undefined ? undefined : <AskNote words={note} />} above={above}>
      <WordsWithPress
        words={ARCHIVED_WORDS.SAYS}
        press={{
          label: ARCHIVED_WORDS.UNARCHIVE,
          symbol: GLYPH.UNARCHIVE,
          onPress: onUnarchive,
        }}
      />
    </GlassBar>
  );
}

export function ArchivedNote({ onUnarchive }: { readonly onUnarchive: () => void }) {
  return (
    <WordsWithPress
      words={ARCHIVED_WORDS.SAYS}
      press={{ label: ARCHIVED_WORDS.UNARCHIVE, symbol: GLYPH.UNARCHIVE, onPress: onUnarchive }}
    />
  );
}
