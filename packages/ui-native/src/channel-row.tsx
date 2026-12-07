import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { Image as Photo, StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import { type MessageFaces, SenderFace } from "./message-row.js";
import { MetaReason, MetaReasonWords } from "./meta-reason.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  MARK_SIZE,
  MESSAGE_FOOT,
  PRESS_SIZE,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatThreadMark } from "./transcript-model.js";

const REPLIER_FACES = 3;

const styles = StyleSheet.create({
  summary: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    minHeight: PRESS_SIZE,
    gap: GLYPH_GAP.REGULAR,
  },
  summaryWords: { flex: 1, minWidth: 0, fontSize: ROLE_SIZE.ROW_LINE },
  summaryCount: { fontWeight: "700" },
  faces: { flexDirection: "row", gap: MESSAGE_FOOT.FACE_GAP },
  rule: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S2_5 },
  slack: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: GLYPH_GAP.COMPACT,
    paddingHorizontal: SPACE.S2,
    paddingVertical: SPACE_OFF_GRID.S0_5,
    borderRadius: SPACE.S5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ruleLine: { flex: 1, height: StyleSheet.hairlineWidth },
  dayRule: { flexDirection: "row", alignItems: "center", gap: SPACE.S3 },
  dayWords: { flexShrink: 1, fontSize: ROLE_SIZE.TIME, fontWeight: "600", textAlign: "center" },
});

export function ThreadReplies({
  thread,
  faces,
  onOpen,
}: {
  readonly thread: ChatThreadMark;
  readonly faces: MessageFaces;
  readonly onOpen: (root: string) => void;
}) {
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.WRITER);

  if (thread.replies === 0 && thread.reason === undefined) return null;

  const heard = [
    thread.replies === 0 ? CHAT_THREAD_WORDS.REPLY : thread.words,
    thread.reason?.words,
    thread.last,
  ].filter((words) => words !== undefined);

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={heard.join(", ")}
      style={styles.summary}
      onPress={() => onOpen(thread.root)}
    >
      {thread.repliers.length === 0 ? null : (
        <View style={styles.faces}>
          {thread.repliers.slice(0, REPLIER_FACES).map((sender) => (
            <SenderFace
              key={sender.manager ? "manager" : (sender.userId ?? sender.name)}
              sender={sender}
              faces={faces}
              size={faceSize}
            />
          ))}
        </View>
      )}
      <Text style={[styles.summaryWords, { color: colors.TEXT_MUTED }]}>
        {thread.replies === 0 && thread.reason !== undefined ? (
          <MetaReasonWords reason={thread.reason} />
        ) : (
          <>
            <Text style={[styles.summaryCount, { color: colors.TEXT }]}>{thread.words}</Text>
            {thread.reason === undefined ? null : <MetaReason reason={thread.reason} />}
          </>
        )}
      </Text>
    </Press>
  );
}

export function SlackThreadMark() {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);

  return (
    <View style={[styles.slack, { borderColor: colors.CHIP_EDGE }]} accessible>
      <Photo
        source={{ uri: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.SLACK] }}
        style={{ width: size, height: size }}
        resizeMode="contain"
        accessibilityElementsHidden
      />
      <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
        {CHAT_THREAD_WORDS.SLACK}
      </Text>
    </View>
  );
}

export function NewRule({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <View style={styles.rule}>
      <View style={[styles.ruleLine, { backgroundColor: colors.ACCENT }]} />
      <Text style={{ fontSize: ROLE_SIZE.TIME, fontWeight: "600", color: colors.ACCENT_TEXT }}>
        {words}
      </Text>
    </View>
  );
}

export function DayRule({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <View style={styles.dayRule}>
      <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />
      <Text accessibilityRole="header" style={[styles.dayWords, { color: colors.TEXT }]}>
        {words}
      </Text>
      <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />
    </View>
  );
}

export function ThreadRule({
  words,
  reason,
}: {
  readonly words: string;
  readonly reason?: ThreadReason | undefined;
}) {
  const colors = useColors();

  return (
    <View style={styles.rule}>
      <Text style={{ flexShrink: 1, fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
        {words}
        {reason === undefined ? null : <MetaReason reason={reason} />}
      </Text>
      <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />
    </View>
  );
}
