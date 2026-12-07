import { SETTLED_DID, SETTLED_SAID, type SettledSaid } from "@repo/features/manager-chat-ask";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { MessageWashProvider } from "./held-menu.js";
import { InlineHost } from "./inline-host.js";
import { Avatar, ManagerFace } from "./marks.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { type MessageReminded, NativeReminderMark } from "./reminder-mark.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, RADIUS_OFF_GRID, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatSender } from "./transcript-model.js";

export const MESSAGE_SEAT = SPACE.S12;

export const SETTLED_GLYPH = {
  [SETTLED_SAID.RESOLVED]: GLYPH.RESOLVED,
  [SETTLED_SAID.WITHDREW]: GLYPH.UNDO,
} as const satisfies Record<SettledSaid, Glyph>;

const SETTLED_GLYPH_SHARE = 0.6;

const NAME_REACH = { top: SPACE.S3, bottom: SPACE.S3 } as const;

const FACE_REACH = SPACE.S1;

const SENDER_HINT = "Opens their page";

const HOLD_OPENS_NOTHING = () => undefined;

const styles = StyleSheet.create({
  seated: { flexDirection: "row", alignItems: "flex-start" },
  reminded: {
    marginHorizontal: -SPACE.S1,
    paddingHorizontal: SPACE.S1,
    paddingVertical: SPACE.S1,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
  },
  reminder: { paddingStart: MESSAGE_SEAT },
  seat: { width: MESSAGE_SEAT, alignSelf: "stretch" },
  face: { position: "absolute", top: 0, start: 0 },
  body: { flex: 1, minWidth: 0, gap: SPACE.S1 },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: GLYPH_GAP.ROW,
  },
  stackedHead: { alignItems: "flex-start" },
  name: { flexShrink: 1, fontWeight: "700" },
  settledFace: { alignItems: "center", justifyContent: "center" },
  sender: { flexShrink: 1 },
  time: { fontSize: ROLE_SIZE.TIME },
});

export interface MessageFaces {
  readonly manager: ManagerFaceValue | undefined;
  readonly picture?: ((userId: string | undefined) => string | undefined) | undefined;
}

export function SenderFace({
  sender,
  faces,
  size,
}: {
  readonly sender: ChatSender;
  readonly faces: MessageFaces;
  readonly size: number;
}) {
  const face =
    sender.manager && faces.manager !== undefined ? (
      <ManagerFace face={faces.manager} size={size} />
    ) : (
      <Avatar
        name={sender.name}
        picture={faces.picture?.(sender.userId)}
        id={sender.userId ?? sender.name}
        size={size}
      />
    );

  return <FaceHost size={size}>{face}</FaceHost>;
}

export function SettledFace({
  settled,
  size,
}: {
  readonly settled: SettledSaid;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.settledFace, { width: size, height: size }]}
    >
      <SymbolView
        name={glyphSymbol(SETTLED_GLYPH[settled])}
        size={size * SETTLED_GLYPH_SHARE}
        tintColor={colors.TEXT_MUTED}
      />
    </View>
  );
}

export function FaceHost({
  size,
  children,
}: {
  readonly size: number;
  readonly children: ReactNode;
}) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <InlineHost style={{ width: size, height: size }}>{children}</InlineHost>
    </View>
  );
}

export function SenderPress({
  name,
  address,
  onOpenLink,
  heard = true,
  children,
}: {
  readonly name: string;
  readonly address: string | undefined;
  readonly onOpenLink: ((address: string) => void) | undefined;
  readonly heard?: boolean | undefined;
  readonly children: ReactNode;
}) {
  if (address === undefined || onOpenLink === undefined) return children;

  const open = () => onOpenLink(address);

  return heard ? (
    <Press
      accessibilityRole="header"
      accessibilityLabel={name}
      accessibilityHint={SENDER_HINT}
      hitSlop={NAME_REACH}
      style={styles.sender}
      onPress={open}
      onLongPress={HOLD_OPENS_NOTHING}
    >
      {children}
    </Press>
  ) : (
    <Press
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      hitSlop={FACE_REACH}
      onPress={open}
      onLongPress={HOLD_OPENS_NOTHING}
    >
      {children}
    </Press>
  );
}

function ReminderLine({ reminded }: { readonly reminded: MessageReminded }) {
  return (
    <View style={styles.reminder}>
      <NativeReminderMark at={reminded.at} onRemove={reminded.onRemove} />
    </View>
  );
}

export function MessageRow({
  name,
  face,
  opens,
  address,
  stamp,
  mark,
  onOpenLink,
  reminded,
  settled,
  children,
}: {
  readonly name: string;
  readonly face: ReactNode;
  readonly opens: boolean;
  readonly settled?: SettledSaid | undefined;
  readonly address?: string | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly stamp?: string | undefined;
  readonly mark?: ReactNode | undefined;
  readonly reminded?: MessageReminded | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  const seated = (
    <View style={styles.seated}>
      <View style={styles.seat}>
        {opens ? (
          <View style={styles.face}>
            <SenderPress name={name} address={address} onOpenLink={onOpenLink} heard={false}>
              {face}
            </SenderPress>
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        {opens ? (
          <View style={stacked ? styles.stackedHead : styles.head}>
            <SenderPress name={name} address={address} onOpenLink={onOpenLink}>
              <Text
                accessibilityRole="header"
                numberOfLines={stacked ? undefined : 1}
                style={[styles.name, { fontSize: ROLE_SIZE.WRITER, color: colors.TEXT }]}
              >
                {name}
              </Text>
            </SenderPress>
            {settled === undefined ? null : (
              <Text style={{ fontSize: ROLE_SIZE.WRITER, color: colors.TEXT_MUTED }}>
                {SETTLED_DID[settled]}
              </Text>
            )}
            {stamp === undefined ? null : (
              <Text numberOfLines={1} style={[styles.time, { color: colors.TEXT_MUTED }]}>
                {stamp}
              </Text>
            )}
            {mark}
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );

  return (
    <View style={{ paddingTop: opens ? SPACE.S6 : SPACE.S1 }}>
      {reminded === undefined ? (
        seated
      ) : (
        <View style={[styles.reminded, { backgroundColor: colors.ATTENTION_TINT }]}>
          <ReminderLine reminded={reminded} />
          <MessageWashProvider color={colors.ATTENTION_TINT}>{seated}</MessageWashProvider>
        </View>
      )}
    </View>
  );
}
