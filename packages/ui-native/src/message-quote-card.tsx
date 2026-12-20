import { callHeading } from "@repo/features/time-format";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useCardStyle } from "./card.js";
import { useMinute } from "./minute.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const QUOTE_LINES = 6;

const styles = StyleSheet.create({
  card: { gap: CARD_SIZE.GAP },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.S2 },
  heading: { flex: 1, minWidth: 0 },
  writer: { flexDirection: "row", alignItems: "baseline", gap: SPACE.S2 },
  name: { flexShrink: 1, fontSize: ROLE_SIZE.WRITER, fontWeight: "600" },
  time: { fontSize: ROLE_SIZE.STAMP },
  source: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE.S1,
    rowGap: SPACE.S1,
  },
  sourceWords: { fontSize: ROLE_SIZE.TIME },
  words: { fontSize: ROLE_SIZE.MESSAGE.SIZE, lineHeight: ROLE_SIZE.MESSAGE.LINE_HEIGHT },
});

export function MessageQuoteCard({
  face,
  name,
  at,
  sourceWords,
  source,
  words,
  openHint,
  onOpen,
}: {
  readonly face: ReactNode;
  readonly name: string;
  readonly at: number;
  readonly sourceWords: string;
  readonly source: ReactNode;
  readonly words: string;
  readonly openHint: string;
  readonly onOpen: (() => void) | undefined;
}) {
  const colors = useColors();
  const card = useCardStyle(true);
  const now = useMinute();
  const time = callHeading(at, now);

  return (
    <ReplayPrivate style={[...card, styles.card]}>
      <View style={styles.head}>
        {face}
        <View style={styles.heading}>
          <Press
            onPress={onOpen}
            disabled={onOpen === undefined}
            accessibilityRole={onOpen === undefined ? "text" : "link"}
            accessibilityLabel={`${name}, ${time}`}
            accessibilityHint={onOpen === undefined ? undefined : openHint}
            style={styles.writer}
          >
            <Text numberOfLines={1} style={[styles.name, { color: colors.TEXT }]}>
              {name}
            </Text>
            <Text style={[styles.time, { color: colors.TEXT_MUTED }]}>{time}</Text>
          </Press>
          <View style={styles.source}>
            <Text style={[styles.sourceWords, { color: colors.TEXT_MUTED }]}>{sourceWords}</Text>
            {source}
          </View>
        </View>
      </View>
      <Press
        onPress={onOpen}
        disabled={onOpen === undefined}
        accessibilityRole={onOpen === undefined ? "text" : "link"}
        accessibilityLabel={words}
        accessibilityHint={onOpen === undefined ? undefined : openHint}
      >
        <Text numberOfLines={QUOTE_LINES} style={[styles.words, { color: colors.TEXT }]}>
          {words}
        </Text>
      </Press>
    </ReplayPrivate>
  );
}
