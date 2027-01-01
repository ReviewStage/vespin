import { CHANGES_COUNT } from "@repo/features/changed-files";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { useCardStyle } from "./card.js";
import { LINE_SIGN, lineCount, lineCountInk } from "./line-counts.js";
import type { LinkCardFacts } from "./link-card-model.js";
import { NativeText as Text } from "./native-text.js";
import { SELECTABLE_ID, WORDS_END } from "./selectable-ids.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const TITLE_LINES = 2;

const styles = StyleSheet.create({
  card: {
    gap: SPACE.S1,
    paddingHorizontal: CARD_SIZE.PADDING,
    paddingVertical: SPACE_OFF_GRID.S2_5,
  },
  head: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.REGULAR },
  wrapped: { flexWrap: "wrap" },
  about: { flex: 1, minWidth: 0 },
  whole: { flexShrink: 1 },
  small: { fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"] },
  title: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600" },
});

export function LinkCard({
  mark,
  facts,
  selectable,
  onOpen,
}: {
  readonly mark: ReactNode;
  readonly facts: LinkCardFacts;
  readonly selectable: boolean;
  readonly onOpen: (() => void) | undefined;
}) {
  const colors = useColors();
  const card = useCardStyle();
  const large = useAccessibilitySize();
  const { key, line, title, lines, heard } = facts;

  return (
    <View
      accessible
      accessibilityRole={onOpen === undefined ? "text" : "link"}
      accessibilityLabel={heard}
      onAccessibilityTap={onOpen}
      style={[...card, styles.card]}
    >
      <View style={[styles.head, large ? styles.wrapped : null]}>
        {mark}
        <Text
          nativeID={key === undefined ? undefined : SELECTABLE_ID.CARD_KEY}
          numberOfLines={large ? undefined : 1}
          style={[styles.small, large ? styles.whole : styles.about, { color: colors.TEXT_MUTED }]}
        >
          {key === undefined ? line : `${key}${WORDS_END}${line.slice(key.length)}`}
        </Text>
        {lines === undefined ? null : (
          <Text style={styles.small}>
            <Text style={{ color: lineCountInk(colors, CHANGES_COUNT.ADDED) }}>
              {lineCount(LINE_SIGN.ADDED, lines.additions)}
            </Text>{" "}
            <Text style={{ color: lineCountInk(colors, CHANGES_COUNT.REMOVED) }}>
              {lineCount(LINE_SIGN.REMOVED, lines.deletions)}
            </Text>
          </Text>
        )}
      </View>
      <Text
        nativeID={selectable ? SELECTABLE_ID.CARD : undefined}
        numberOfLines={large ? undefined : TITLE_LINES}
        style={[styles.title, { color: colors.TEXT }]}
      >
        {title}
      </Text>
    </View>
  );
}
