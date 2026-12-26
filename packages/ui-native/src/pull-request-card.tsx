import { CHANGES_COUNT } from "@repo/features/changed-files";
import type { PullRequestMarkState } from "@repo/features/pull-request-model";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK } from "./button.js";
import { useCardStyle } from "./card.js";
import { ContextMenu } from "./context-menu.js";
import { glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { LINE_SIGN, lineCount, lineCountInk } from "./line-counts.js";
import { lineCountsHeard } from "./line-counts-model.js";
import { NativeButton } from "./native-button.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const PULL_REQUEST_CARD_ID = "pull-request-card";

const styles = StyleSheet.create({
  stack: { gap: SPACE.S2 },
  card: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.ROW },
  title: { flex: 1, fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "500" },
  counts: { flexDirection: "row", gap: SPACE.S1 },
  count: { fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"] },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.S2 },
});

export type PullRequestAct = {
  readonly label: string;
  readonly onPress: () => void;
};

type PullRequestCardProps = {
  readonly state: PullRequestMarkState;
  readonly title: string;
  readonly number?: number | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
  readonly acts?: readonly PullRequestAct[] | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
};

export function PullRequestCard({
  state,
  title,
  number,
  additions,
  deletions,
  acts = [],
  onOpen,
  menu = [],
}: PullRequestCardProps) {
  const colors = useColors();
  const cardStyle = useCardStyle(true);
  const size = useScaledSize(MARK_SIZE.FORM_GLYPH);
  const look = PULL_REQUEST_LOOK[state];
  const words = number === undefined ? title : `#${number} ${title}`;
  const counted = additions !== undefined && deletions !== undefined;

  const drawn = {
    testID: PULL_REQUEST_CARD_ID,
    accessibilityLabel: words,
    accessibilityValue: counted ? { text: lineCountsHeard(additions, deletions) } : undefined,
    style: [...cardStyle, styles.card],
  };

  const content = (
    <>
      <SymbolView
        name={glyphSymbol(look.symbol)}
        size={glyphBox(look.symbol, size)}
        tintColor={toneColor(colors, look.tone)}
        accessibilityElementsHidden
      />
      <Text numberOfLines={1} style={[styles.title, { color: colors.TEXT }]}>
        {words}
      </Text>
      {counted ? (
        <View style={styles.counts}>
          <Text style={[styles.count, { color: lineCountInk(colors, CHANGES_COUNT.ADDED) }]}>
            {lineCount(LINE_SIGN.ADDED, additions)}
          </Text>
          <Text style={[styles.count, { color: lineCountInk(colors, CHANGES_COUNT.REMOVED) }]}>
            {lineCount(LINE_SIGN.REMOVED, deletions)}
          </Text>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={styles.stack}>
      <ContextMenu groups={menu} corner={CARD_SIZE.RADIUS}>
        {onOpen === undefined ? (
          <View accessible {...drawn}>
            {content}
          </View>
        ) : (
          <Press onPress={onOpen} accessibilityRole="button" {...drawn}>
            {content}
          </Press>
        )}
      </ContextMenu>
      {acts.length === 0 ? null : (
        <View style={styles.acts}>
          {acts.map((act) => (
            <NativeButton
              key={act.label}
              label={act.label}
              look={BUTTON_LOOK.OUTLINED}
              onPress={act.onPress}
            />
          ))}
        </View>
      )}
    </View>
  );
}
