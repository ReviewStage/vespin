import { moreRepliesWords } from "@repo/features/inbox-feed-model";
import { INBOX_EARLIER_WORDS } from "@repo/features/inbox-list-model";
import { StyleSheet, View } from "react-native";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { NativeProblemLine } from "./native-row-marks.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

export interface FeedCardEarlier {
  readonly count: number;
  readonly words?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly failed?: boolean | undefined;
  readonly onOpen: () => void;
}

const styles = StyleSheet.create({
  row: { minHeight: SPACE.S8, justifyContent: "center" },
  words: { fontSize: ROLE_SIZE.ROW_LINE },
  act: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600" },
  problem: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S2_5 },
});

export function hasEarlierReplies(
  earlier: FeedCardEarlier | undefined,
): earlier is FeedCardEarlier {
  return (
    earlier !== undefined && (earlier.count > 0 || earlier.failed === true || earlier.busy === true)
  );
}

export function RetryLine({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry: () => void;
}) {
  const colors = useColors();

  return (
    <View style={styles.problem}>
      <NativeProblemLine text={text} />
      <Press onPress={onRetry} accessibilityRole="button" accessibilityLabel={TRY_AGAIN_WORDS}>
        <NativeText style={[styles.act, { color: colors.TEXT }]}>{TRY_AGAIN_WORDS}</NativeText>
      </Press>
    </View>
  );
}

export function EarlierRepliesRow({ earlier }: { readonly earlier: FeedCardEarlier }) {
  const colors = useColors();

  if (earlier.failed === true)
    return <RetryLine text={INBOX_EARLIER_WORDS.EARLIER_NOT_READ} onRetry={earlier.onOpen} />;

  if (earlier.busy === true) {
    return (
      <View style={styles.row}>
        <NativeText style={[styles.words, { color: colors.TEXT_MUTED }]}>
          {INBOX_EARLIER_WORDS.READING_EARLIER}
        </NativeText>
      </View>
    );
  }

  if (earlier.count <= 0) return null;
  const words = earlier.words ?? moreRepliesWords(earlier.count);

  return (
    <Press
      onPress={earlier.onOpen}
      accessibilityRole="button"
      accessibilityLabel={words}
      style={styles.row}
    >
      <NativeText style={[styles.act, { color: colors.ACCENT_TEXT }]}>{words}</NativeText>
    </Press>
  );
}
