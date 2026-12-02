// reaction-chips.tsx -- the reactions a message was given, under its words: a capsule to each kind, its emoji and how many gave it, lit in copper where the reader gave it, a press giving the reader's own or taking it back, and a long press saying who gave it.

import { StyleSheet, Text, View } from "react-native";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MESSAGE_FOOT, PRESS_SIZE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

/** How much of the accent a lit capsule's fill washes with, as two hex digits of alpha: a tenth, as `@repo/ui`'s `CHIP_LOOK.REACTION` washes it. */
const LIT_WASH = "1a";

/** The room a press reaches past a capsule above and below it, so a finger finds a target `PRESS_SIZE` tall. */
const PRESS_REACH = (PRESS_SIZE - MESSAGE_FOOT.CHIP_HEIGHT) / 2;

/** What the row is heard as, as the panel's reaction row is named. */
const REACTIONS_WORDS = "Reactions";

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: MESSAGE_FOOT.GAP,
    paddingTop: MESSAGE_FOOT.GAP,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    minHeight: MESSAGE_FOOT.CHIP_HEIGHT,
    paddingHorizontal: MESSAGE_FOOT.CHIP_INSET,
    borderRadius: MESSAGE_FOOT.CHIP_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emoji: { fontSize: ROLE_SIZE.ROW_LINE },
  count: { fontSize: ROLE_SIZE.ROW_LINE, fontVariant: ["tabular-nums"], fontWeight: "600" },
});

/** One reaction as its capsule draws it: what tells it apart, its emoji, how many gave it, what it is heard as, and whether the reader gave it. */
export interface ReactionChipLook {
  readonly key: string;
  readonly emoji: string;
  readonly count: number;
  readonly label: string;
  readonly reacted: boolean;
}

/**
 * A message's reactions as the panel's `ReactionRow` stands them under its
 * words, each capsule `@repo/ui`'s `ReactionChip` in its reaction look
 * (`CHIP_LOOK.REACTION`), at round 4's sizes (`MESSAGE_FOOT`): one to each
 * kind, in the order given, its emoji then its count in the subheadline
 * style, on the chip's fill inside a hairline with its count in the ink, or
 * lit, its edge and count in the accent over a soft tint of it, where the
 * reader gave it. Each is one button, heard as who gave it
 * (`chatReactionWords`) and as selected where the reader did; a press hands
 * its key on, which gives the reader's own or takes it back, and a long
 * press hands it to `onHold`, which says who gave it, as the panel's card
 * does on hover (`ReactionSheet`). The capsules
 * wrap onto further lines rather than run past the column. Nothing where
 * none was given.
 */
export function ReactionChips({
  reactions,
  onPress,
  onHold,
}: {
  readonly reactions: readonly ReactionChipLook[];
  readonly onPress: (key: string) => void;
  /** Says who gave the reaction under `key`, on a long press. */
  readonly onHold: (key: string) => void;
}) {
  const colors = useColors();

  if (reactions.length === 0) return null;

  return (
    <View style={styles.row} accessibilityLabel={REACTIONS_WORDS}>
      {reactions.map((reaction) => (
        <Press
          key={reaction.key}
          onPress={() => onPress(reaction.key)}
          onLongPress={() => onHold(reaction.key)}
          hitSlop={{ top: PRESS_REACH, bottom: PRESS_REACH }}
          accessibilityRole="button"
          accessibilityLabel={reaction.label}
          accessibilityState={{ selected: reaction.reacted }}
          style={[
            styles.chip,
            reaction.reacted
              ? { backgroundColor: `${colors.ACCENT}${LIT_WASH}`, borderColor: colors.ACCENT }
              : { backgroundColor: colors.CHIP, borderColor: colors.CHIP_EDGE },
          ]}
        >
          <Text style={styles.emoji} accessible={false}>
            {reaction.emoji}
          </Text>
          <Text
            style={[styles.count, { color: reaction.reacted ? colors.ACCENT_TEXT : colors.TEXT }]}
            accessible={false}
          >
            {reaction.count}
          </Text>
        </Press>
      ))}
    </View>
  );
}
