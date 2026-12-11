import { SETTLED_DID, type SettledSaid } from "@repo/features/inbox-list-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { MessageWashProvider } from "./held-menu.js";
import { InlineHost } from "./inline-host.js";
import { Avatar, ManagerFace } from "./marks.js";
import { NativeText as Text } from "./native-text.js";
import { Press, RowPress } from "./press.js";
import { type MessageReminded, messageMarkDue, NativeReminderMark } from "./reminder-mark.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, RADIUS_OFF_GRID, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatSender } from "./transcript-model.js";

export const MESSAGE_SEAT = SPACE.S12;

const NAME_REACH = { top: SPACE.S3, bottom: SPACE.S3 } as const;

const FACE_REACH = SPACE.S1;

const SENDER_HINT = "Opens their page";

const HOLD_OPENS_NOTHING = () => undefined;

const styles = StyleSheet.create({
  seated: { flexDirection: "row", alignItems: "flex-start" },
  opens: { borderRadius: RADIUS_OFF_GRID.BLOCK },
  reminded: {
    marginHorizontal: -SPACE.S1,
    paddingHorizontal: SPACE.S1,
    paddingVertical: SPACE.S1,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
  },
  reminder: { paddingStart: MESSAGE_SEAT },
  marked: { gap: SPACE.S1 },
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
      <NativeReminderMark at={reminded.at} look={reminded.look} onRemove={reminded.onRemove} />
    </View>
  );
}

function OpensOnTap({
  onOpen,
  children,
}: {
  readonly onOpen: () => void;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <RowPress held={colors.CHIP_HOVER} style={styles.opens} onPress={onOpen}>
      {children}
    </RowPress>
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
  onOpen,
  children,
}: {
  readonly name: string;
  readonly face: ReactNode;
  readonly opens: boolean;
  readonly onOpen?: (() => void) | undefined;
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

  const due = reminded !== undefined && messageMarkDue(reminded);

  const gap = {
    paddingTop: opens ? LAYOUT_SIZE.MESSAGE.WRITER_GAP : LAYOUT_SIZE.MESSAGE.RUN_GAP,
  } as const;

  const said = onOpen === undefined ? seated : <OpensOnTap onOpen={onOpen}>{seated}</OpensOnTap>;

  return (
    <View style={gap}>
      {reminded === undefined ? (
        said
      ) : (
        <View
          style={
            due ? [styles.reminded, { backgroundColor: colors.ATTENTION_TINT }] : styles.marked
          }
        >
          <ReminderLine reminded={reminded} />
          <MessageWashProvider color={due ? colors.ATTENTION_TINT : undefined}>
            {said}
          </MessageWashProvider>
        </View>
      )}
    </View>
  );
}
