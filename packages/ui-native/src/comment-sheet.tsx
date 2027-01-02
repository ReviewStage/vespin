import { repliesWords } from "@repo/features/manager-chat-view";
import { StyleSheet, View } from "react-native";
import { GLYPH } from "./glyph.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const WORDS = { BACK: "Back to comments", REPLY: "Reply" } as const;

const styles = StyleSheet.create({
  replies: { alignSelf: "flex-start", paddingVertical: SPACE.S1 },
  words: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.S1,
  },
  back: { width: PRESS_SIZE, height: PRESS_SIZE, alignItems: "center", justifyContent: "center" },
  act: { height: PRESS_SIZE, justifyContent: "center", paddingHorizontal: SPACE.S3 },
});

export function CommentRepliesPress({
  count,
  onPress,
}: {
  readonly count: number;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const words = count === 0 ? WORDS.REPLY : repliesWords(count);

  return (
    <Press
      onPress={onPress}
      hitSlop={SPACE.S2}
      accessibilityRole="button"
      accessibilityLabel={words}
      style={styles.replies}
    >
      <NativeText style={[styles.words, { color: colors.TEXT_MUTED }]}>{words}</NativeText>
    </Press>
  );
}

export function CommentThreadHead({
  act,
  onAct,
  onBack,
}: {
  readonly act: string | undefined;
  readonly onAct: () => void;
  readonly onBack: () => void;
}) {
  const colors = useColors();

  return (
    <View style={styles.head}>
      <Press
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={WORDS.BACK}
        testID="comment-thread-back"
        style={styles.back}
      >
        <NativeGlyph glyph={GLYPH.BACK} size={MARK_SIZE.LEAD} color={colors.TEXT} />
      </Press>
      {act === undefined ? null : (
        <Press
          onPress={onAct}
          accessibilityRole="button"
          accessibilityLabel={act}
          testID="comment-thread-settle"
          style={styles.act}
        >
          <NativeText style={[styles.words, { color: colors.TEXT }]}>{act}</NativeText>
        </Press>
      )}
    </View>
  );
}
