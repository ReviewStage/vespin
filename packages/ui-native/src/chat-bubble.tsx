import { CHAT_RUN, CHAT_SIDE, type ChatRun, type ChatSide } from "@repo/features/chat-place";
import type { WriteVia } from "@repo/features/write-via";
import type { ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { SenderPress } from "./message-row.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import { NativeViaMark } from "./via-mark.js";

export const BUBBLE_SHARE = 0.85;

export const BUBBLE_PADDING = { HORIZONTAL: SPACE.S3, VERTICAL: SPACE.S2 } as const;

export const BUBBLE_CORNER = RADIUS.L;

const JOINED_CORNER = RADIUS.S;

const RUN_CORNERS: Record<ChatSide, Record<ChatRun, ViewStyle>> = {
  [CHAT_SIDE.SENT]: {
    [CHAT_RUN.ALONE]: {},
    [CHAT_RUN.FIRST]: { borderBottomEndRadius: JOINED_CORNER },
    [CHAT_RUN.MIDDLE]: { borderTopEndRadius: JOINED_CORNER, borderBottomEndRadius: JOINED_CORNER },
    [CHAT_RUN.LAST]: { borderTopEndRadius: JOINED_CORNER },
  },
  [CHAT_SIDE.RECEIVED]: {
    [CHAT_RUN.ALONE]: {},
    [CHAT_RUN.FIRST]: { borderBottomStartRadius: JOINED_CORNER },
    [CHAT_RUN.MIDDLE]: {
      borderTopStartRadius: JOINED_CORNER,
      borderBottomStartRadius: JOINED_CORNER,
    },
    [CHAT_RUN.LAST]: { borderTopStartRadius: JOINED_CORNER },
  },
};

const SIDE_ALIGN = {
  [CHAT_SIDE.SENT]: "flex-end",
  [CHAT_SIDE.RECEIVED]: "flex-start",
} as const satisfies Record<ChatSide, ViewStyle["alignItems"]>;

const styles = StyleSheet.create({
  row: { alignSelf: "stretch" },
  ground: { borderRadius: BUBBLE_CORNER },
  bubble: {
    borderRadius: BUBBLE_CORNER,
    paddingHorizontal: BUBBLE_PADDING.HORIZONTAL,
    paddingVertical: BUBBLE_PADDING.VERTICAL,
  },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: GLYPH_GAP.REGULAR,
  },
  oneLine: { flexWrap: "nowrap", alignSelf: "stretch" },
  sender: { flexShrink: 1 },
  subjectSender: { flexShrink: 0 },
  stackedHead: { flexDirection: "column", alignItems: "flex-start" },
  name: { flexShrink: 1, fontWeight: "600" },
  time: { fontSize: ROLE_SIZE.TIME },
});

export function chatRunOf(joinsAbove: boolean, joinsBelow: boolean): ChatRun {
  if (!joinsAbove) return joinsBelow ? CHAT_RUN.FIRST : CHAT_RUN.ALONE;

  return joinsBelow ? CHAT_RUN.MIDDLE : CHAT_RUN.LAST;
}

export function Bubble({
  side,
  run,
  maxWidth,
  children,
}: {
  readonly side: ChatSide;
  readonly run: ChatRun;
  readonly maxWidth: NonNullable<ViewStyle["maxWidth"]>;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const corners = RUN_CORNERS[side][run];

  return (
    <View style={[styles.ground, corners, { maxWidth, backgroundColor: colors.GROUND }]}>
      <View style={[styles.bubble, corners, { backgroundColor: colors.FILL_STRONG }]}>
        {children}
      </View>
    </View>
  );
}

export function ChatBubble({
  side,
  run,
  children,
}: {
  readonly side: ChatSide;
  readonly run: ChatRun;
  readonly children: ReactNode;
}) {
  return (
    <View style={[styles.row, { alignItems: SIDE_ALIGN[side] }]}>
      <Bubble side={side} run={run} maxWidth={`${BUBBLE_SHARE * 100}%`}>
        {children}
      </Bubble>
    </View>
  );
}

export function BubbleHead({
  face,
  name,
  address,
  stamp,
  via,
  subject,
  onOpenLink,
}: {
  readonly face: ReactNode;
  readonly name: string | undefined;
  readonly address: string | undefined;
  readonly stamp: string | undefined;
  readonly via?: WriteVia | undefined;
  readonly subject?: ReactNode | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  if (name === undefined && stamp === undefined && via === undefined) return null;

  return (
    <View
      style={[
        styles.head,
        stacked && name !== undefined ? styles.stackedHead : null,
        subject === undefined || stacked ? null : styles.oneLine,
      ]}
    >
      {name === undefined ? null : (
        <SenderPress name={name} address={address} onOpenLink={onOpenLink} heard={false}>
          {face}
        </SenderPress>
      )}
      {name === undefined ? null : (
        <View style={subject === undefined || stacked ? styles.sender : styles.subjectSender}>
          <SenderPress name={name} address={address} onOpenLink={onOpenLink}>
            <Text
              accessibilityRole="header"
              numberOfLines={stacked ? undefined : 1}
              style={[styles.name, { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT }]}
            >
              {name}
            </Text>
          </SenderPress>
        </View>
      )}
      {via === undefined ? null : <NativeViaMark via={via} />}
      {subject}
      {stamp === undefined ? null : (
        <Text numberOfLines={1} style={[styles.time, { color: colors.TEXT_MUTED }]}>
          {stamp}
        </Text>
      )}
    </View>
  );
}
