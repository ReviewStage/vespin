// agent-end.tsx -- where an agent's page offers it a way on once it takes no message: the bar that stands in the composer's place while it is archived, with Unarchive.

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

/** What the archived bar says, in the panel's words (`archived-note.tsx`). */
const ARCHIVED_WORDS = {
  SAYS: "This agent is archived",
  UNARCHIVE: "Unarchive",
} as const;

/** A press standing beside words: what it says, its glyph, and its act. */
type EndPress = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly onPress: () => void;
};

/**
 * Muted words with one bordered press at their end, stacked under them at
 * an accessibility size, as an alert's buttons stack.
 */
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

/**
 * What stands in an agent's composer's place while the agent is archived,
 * in the same glass at the page's foot, as the panel's note stands in its
 * box's place: that it is archived, and Unarchive, with why the last act
 * did not go over it. An archived agent reads but
 * takes no message until it is brought back, so no field stands as a dead
 * control.
 */
export function ArchivedBar({
  note,
  onUnarchive,
}: {
  /** Why the last act did not go; none while none failed. */
  readonly note: string | undefined;
  readonly onUnarchive: () => void;
}) {
  // Note that an archived agent's transcript still offers Jump to latest, which stands over the bar in a row of its own, as it stands over a composer.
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

/**
 * The line over a thread's box while its agent is archived, in the box's
 * head over its field, as the panel's thread box says it: that the agent
 * is archived, and Unarchive. Note that a thread's box keeps its field,
 * since a reply there goes on the thread, where an agent's own page stands
 * `ArchivedBar` in its composer's place.
 */
export function ArchivedNote({ onUnarchive }: { readonly onUnarchive: () => void }) {
  return (
    <WordsWithPress
      words={ARCHIVED_WORDS.SAYS}
      press={{ label: ARCHIVED_WORDS.UNARCHIVE, symbol: GLYPH.UNARCHIVE, onPress: onUnarchive }}
    />
  );
}
