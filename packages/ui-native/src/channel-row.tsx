// channel-row.tsx -- what a Manager's chat stands around its messages (`MessageRow`), as the panel's channel draws it: a thread's replies summed under the message they answer, the rule over a thread's replies, and the rule over what is new.
//
// Note that it is drawn of React Native views, the faces alone SwiftUI's in a host of their own, because the transcript it stands in is React Native's own list (`AgentTranscript`) and no system piece draws a chat's row.

import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { type MessageFaces, SenderFace } from "./message-row.js";
import { MetaReason } from "./meta-reason.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, MESSAGE_FOOT, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatThreadMark } from "./transcript-model.js";

/** How many of a thread's repliers' faces its summary shows, the rest counted in its words alone, as the panel's shows three. */
const REPLIER_FACES = 3;

const styles = StyleSheet.create({
  // Note that the bar is at least the system's least target tall, so it takes a finger's press without reaching past its own outline.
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
  rule: { flexDirection: "row", alignItems: "center", gap: SPACE.ROW },
  ruleLine: { flex: 1, height: StyleSheet.hairlineWidth },
});

/**
 * A thread's summary under the message it hangs on, as round 4's Manager
 * chat stands it under the reactions (the developer, Nov 27, 2026): a quiet
 * row across the column, no outline, that opens the thread wherever it is
 * pressed (`onOpen`), holding up to three of its repliers' faces, how many
 * replies it holds in bold in the ink, never copper, which is kept for what
 * needs the reader, why it needs the reader or where its asks stand
 * (`MetaReason`), both in the subheadline style; Reply in thread in the
 * count's place where no one answered yet, and none where no one answered
 * and it says nothing. Note that a touch screen has no hover to show the
 * panel's last reply on, so the last reply's time is heard by VoiceOver
 * alone (Dean, Nov 30, 2026).
 */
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

  const heard = [thread.words, thread.reason?.words, thread.last].filter(
    (words) => words !== undefined,
  );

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
      {/* Note that the count and the reason are one text that shrinks beside the faces, so it wraps inside the row at the largest sizes rather than running off its edge. */}
      <Text style={[styles.summaryWords, { color: colors.TEXT_MUTED }]}>
        <Text style={[styles.summaryCount, { color: colors.TEXT }]}>{thread.words}</Text>
        {thread.reason === undefined ? null : <MetaReason reason={thread.reason} />}
      </Text>
    </Press>
  );
}

/** The rule over the first message after the reader's mark of the chat, in copper, saying New at its end, as the panel's chat draws it. */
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

/** The rule under a thread's message on its own page, counting the replies after it, then why the thread needs the reader or where its asks stand (`reason`), as the panel's thread tab draws it. */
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
