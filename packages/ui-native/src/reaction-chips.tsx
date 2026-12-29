import { StyleSheet, Text, View } from "react-native";
import type { ReactionPill } from "./button.js";
import { ContextMenu } from "./context-menu.js";
import { GLYPH } from "./glyph.js";
import { useTextRamp } from "./native-text.js";
import { Press } from "./press.js";
import { ROW_ACTION_TONE } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MESSAGE_FOOT, RADIUS } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const REACTIONS_WORDS = "Reactions";

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: MESSAGE_FOOT.PILL_GAP,
    paddingTop: MESSAGE_FOOT.GAP,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    minHeight: MESSAGE_FOOT.CHIP_HEIGHT,
    paddingHorizontal: MESSAGE_FOOT.CHIP_INSET,
    borderRadius: RADIUS.PILL,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emoji: { fontSize: ROLE_SIZE.TIME },
  count: { fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"], fontWeight: "600" },
});

export interface ReactionChipLook {
  readonly key: string;
  readonly emoji: string;
  readonly count: number;
  readonly label: string;
  readonly reacted: boolean;
}

function ReactionChip({
  reaction,
  onPress,
  onHold,
}: {
  readonly reaction: ReactionChipLook;
  readonly onPress: (() => void) | undefined;
  readonly onHold?: (() => void) | undefined;
}) {
  const colors = useColors();
  const ramp = useTextRamp();

  return (
    <Press
      disabled={onPress === undefined}
      onPress={onPress}
      onLongPress={onHold}
      hitSlop={{ top: MESSAGE_FOOT.GAP, bottom: MESSAGE_FOOT.GAP }}
      accessibilityRole={onPress === undefined ? undefined : "button"}
      accessibilityLabel={reaction.label}
      accessibilityState={{ selected: reaction.reacted }}
      style={[
        styles.chip,
        reaction.reacted
          ? { backgroundColor: colors.ACCENT_WASH, borderColor: colors.ACCENT }
          : { backgroundColor: colors.CHIP, borderColor: colors.CHIP_EDGE },
      ]}
    >
      <Text style={styles.emoji} accessible={false} dynamicTypeRamp={ramp}>
        {reaction.emoji}
      </Text>
      <Text
        dynamicTypeRamp={ramp}
        style={[styles.count, { color: reaction.reacted ? colors.ACCENT_TEXT : colors.TEXT }]}
        accessible={false}
      >
        {reaction.count}
      </Text>
    </Press>
  );
}

export function ReactionChips({
  reactions,
  onPress,
  onHold,
}: {
  readonly reactions: readonly ReactionChipLook[];
  readonly onPress: (key: string) => void;
  readonly onHold: (key: string) => void;
}) {
  if (reactions.length === 0) return null;

  return (
    <View style={styles.row} accessibilityLabel={REACTIONS_WORDS}>
      {reactions.map((reaction) => (
        <ReactionChip
          key={reaction.key}
          reaction={reaction}
          onPress={() => onPress(reaction.key)}
          onHold={() => onHold(reaction.key)}
        />
      ))}
    </View>
  );
}

export function ReactionPillChips({ pills }: { readonly pills: readonly ReactionPill[] }) {
  if (pills.length === 0) return null;

  return (
    <View style={styles.row} accessibilityLabel={REACTIONS_WORDS}>
      {pills.map(({ key, emoji, count, mine, who, press }) => {
        const chip = (
          <ReactionChip
            reaction={{ key, emoji, count, label: who, reacted: mine }}
            onPress={press?.onPress}
          />
        );

        return press === undefined ? (
          <View key={key}>{chip}</View>
        ) : (
          <ContextMenu
            key={key}
            title={who}
            corner={MESSAGE_FOOT.CHIP_CORNER}
            groups={[
              [
                {
                  label: press.label,
                  symbol: GLYPH.REACT,
                  tone: ROW_ACTION_TONE.NEUTRAL,
                  onPress: press.onPress,
                },
              ],
            ]}
          >
            {chip}
          </ContextMenu>
        );
      })}
    </View>
  );
}
