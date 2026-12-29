import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { CHAT_THREAD_WORDS, threadButtonWords } from "@repo/features/manager-chat-view";
import { Image as Photo } from "expo-image";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { CALL_GLYPH, glyphSymbol } from "./glyph.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import { type MessageFaces, SenderFace } from "./message-row.js";
import { MetaReason } from "./meta-reason.js";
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
import { Lifted, useReplyLift } from "./transcript-arrivals.js";
import type { ChatThreadMark } from "./transcript-model.js";

const REPLIER_FACES = 3;

const styles = StyleSheet.create({
  summary: { alignSelf: "stretch", justifyContent: "center", minHeight: PRESS_SIZE },
  summaryLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.ROW,
    minHeight: MESSAGE_FOOT.REPLIES_HEIGHT,
  },
  summaryWords: { flexShrink: 1, minWidth: 0, fontSize: ROLE_SIZE.TIME },
  summaryCount: { fontWeight: "600" },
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

function shownReason(thread: ChatThreadMark, said: string | undefined): ThreadReason | undefined {
  return thread.reason?.words === said ? undefined : thread.reason;
}

export function ThreadReplies({
  thread,
  faces,
  said,
  drafted,
  open = false,
  onOpen,
}: {
  readonly thread: ChatThreadMark;
  readonly faces: MessageFaces;
  readonly said: string | undefined;
  readonly drafted: boolean;
  readonly open?: boolean | undefined;
  readonly onOpen: (root: string) => void;
}) {
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.WRITER);
  const glyphSize = useScaledSize(ROLE_SIZE.TIME);
  const dotSize = useScaledSize(MARK_SIZE.UNREAD);
  const large = useAccessibilitySize();
  const reason = shownReason(thread, said);
  const lift = useReplyLift(thread);
  const showDraft = drafted && !open;
  const showUnread = thread.unread && !open;

  if (thread.replies === 0 && !showDraft) return null;

  const words = threadButtonWords(thread.replies, drafted, open);
  const pencil = showDraft && thread.replies === 0;

  const heard = [
    pencil ? CHAT_THREAD_WORDS.REPLY : undefined,
    words,
    reason?.words,
    showUnread ? CHAT_THREAD_WORDS.UNREAD : undefined,
  ].filter((part) => part !== undefined);

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={heard.join(", ")}
      style={styles.summary}
      onPress={() => onOpen(thread.root)}
    >
      <Lifted lift={lift}>
        <View style={styles.summaryLine}>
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
          {pencil ? (
            <SymbolView
              name={glyphSymbol(CALL_GLYPH.EDIT)}
              size={glyphSize}
              tintColor={colors.ACCENT_TEXT}
              accessibilityElementsHidden
            />
          ) : null}
          <Text
            numberOfLines={large ? undefined : 1}
            style={[styles.summaryWords, { color: colors.TEXT_MUTED }]}
          >
            <Text style={[styles.summaryCount, { color: colors.ACCENT_TEXT }]}>{words}</Text>
            {reason === undefined ? null : <MetaReason reason={reason} />}
          </Text>
          {showUnread ? (
            <View
              style={{
                width: dotSize,
                height: dotSize,
                borderRadius: dotSize / 2,
                backgroundColor: colors.WORKING,
              }}
            />
          ) : null}
        </View>
      </Lifted>
    </Press>
  );
}

export function SlackThreadMark({ onOpen }: { readonly onOpen?: (() => void) | undefined }) {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);

  const mark = (
    <>
      <Photo
        source={{ uri: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.SLACK] }}
        style={{ width: size, height: size }}
        contentFit="contain"
        accessible={false}
        accessibilityElementsHidden
      />
      <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
        {CHAT_THREAD_WORDS.SLACK}
      </Text>
    </>
  );

  const style = [styles.slack, { borderColor: colors.CHIP_EDGE }];

  if (onOpen === undefined) {
    return (
      <View style={style} accessible>
        {mark}
      </View>
    );
  }

  return (
    <Press style={style} accessibilityRole="link" onPress={onOpen}>
      {mark}
    </Press>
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
