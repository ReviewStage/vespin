import { identityLetter } from "@repo/brand/identity";
import { accountPictureAt, pinnedPictureUrl, slackAvatarUrl } from "@repo/features/account-picture";
import { emojiPresentation } from "@repo/features/emoji-wire";
import { SETTLED_DID, type SettledSaid } from "@repo/features/inbox-list-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { WriteVia } from "@repo/features/write-via";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  Image as Photo,
  PixelRatio,
  Text as RawText,
  type StyleProp,
  StyleSheet,
  useColorScheme,
  View,
  type ViewStyle,
} from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { HarnessPhoto } from "./harness-photo.js";
import { MessageWashProvider } from "./held-menu.js";
import {
  MANAGER_FACE_EDGE_WIDTH,
  MANAGER_FACE_EMOJI_SCALE,
  MANAGER_FACE_GLYPH_SCALE,
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
  managerFaceInk,
} from "./manager-face-look.js";
import { LETTER_SCALE, TILE_GLYPH_SCALE, TILE_MARK_SCALE, TILE_ROUNDING } from "./mark-look.js";
import { FACE_KIND, type FaceKind } from "./marks.js";
import { NativeText as Text } from "./native-text.js";
import { Press, RowPress } from "./press.js";
import { type MessageReminded, messageMarkDue, NativeReminderMark } from "./reminder-mark.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { GLYPH_GAP, LAYOUT_SIZE, RADIUS_OFF_GRID, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatSender } from "./transcript-model.js";
import { NativeViaMark } from "./via-mark.js";
import { WaitingContent } from "./waiting-content.js";
import { tileHue } from "./workspace-tile-model.js";

export const MESSAGE_SEAT = LAYOUT_SIZE.MESSAGE.SEAT;

const NAME_REACH = { top: SPACE.S3, bottom: SPACE.S3 } as const;

const FACE_REACH = SPACE.S1;

const SENDER_HINT = "Opens their page";

const HOLD_OPENS_NOTHING = () => undefined;

const styles = StyleSheet.create({
  seated: { flexDirection: "row", alignItems: "flex-start" },
  centered: { alignItems: "center", justifyContent: "center" },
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
  content: { gap: SPACE.S1 },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: GLYPH_GAP.ROW,
  },
  oneLine: { flexWrap: "nowrap", alignItems: "center" },
  stackedHead: { alignItems: "flex-start" },
  heardHead: { alignSelf: "flex-start" },
  name: { flexShrink: 1, fontWeight: "800" },
  sender: { flexShrink: 1 },
  subjectSender: { flexShrink: 0 },
  time: { fontSize: ROLE_SIZE.STAMP },
});

export interface MessageFaces {
  readonly manager: ManagerFaceValue | undefined;
  readonly picture: ((userId: string | undefined) => string | undefined) | undefined;
}

export function NativeAvatar({
  name,
  picture,
  photo,
  id = name,
  kind = FACE_KIND.PERSON,
  size,
}: {
  readonly name: string;
  readonly picture?: string | undefined;
  readonly photo?: string | undefined;
  readonly id?: string | undefined;
  readonly kind?: FaceKind | undefined;
  readonly size: number;
}) {
  const dark = useColorScheme() === "dark";
  const pinned = pinnedPictureUrl(picture) ?? slackAvatarUrl(picture);
  const [failed, setFailed] = useState<string | undefined>(undefined);

  const address =
    photo ?? (pinned === undefined ? undefined : accountPictureAt(pinned, size * PixelRatio.get()));

  const corner = kind === FACE_KIND.APP ? size * TILE_ROUNDING : size / 2;
  const round = { width: size, height: size, borderRadius: corner, overflow: "hidden" } as const;

  if (address !== undefined && address !== failed) {
    return (
      <Image
        source={{ uri: address }}
        cachePolicy="memory-disk"
        recyclingKey={address}
        contentFit="cover"
        onError={() => setFailed(address)}
        style={round}
        accessible={false}
      />
    );
  }

  return (
    <ReplayPrivate style={[round, styles.centered, { backgroundColor: tileHue(id, dark) }]}>
      <RawText
        allowFontScaling={false}
        style={{ fontSize: size * LETTER_SCALE, fontWeight: "600", color: ON_IDENTITY }}
      >
        {identityLetter(name)}
      </RawText>
    </ReplayPrivate>
  );
}

export function NativeManagerFace({
  face,
  size,
  working = false,
}: {
  readonly face: ManagerFaceValue;
  readonly size: number;
  readonly working?: boolean | undefined;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const glyph = managerFaceGlyph(face);

  if (glyph !== undefined) {
    return (
      <View style={[styles.centered, { width: size, height: size }]}>
        <SymbolView
          name={glyphSymbol(glyph)}
          size={size * MANAGER_FACE_GLYPH_SCALE}
          tintColor={managerFaceInk(face, dark, colors.TEXT)}
          accessibilityElementsHidden
        />
      </View>
    );
  }

  if (face.emoji !== undefined) {
    const edge = managerFaceEdge(dark);

    return (
      <View
        accessibilityElementsHidden
        style={[
          styles.centered,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: managerFaceFill(face, dark),
          },
          edge === undefined
            ? undefined
            : { borderWidth: MANAGER_FACE_EDGE_WIDTH, borderColor: edge },
        ]}
      >
        <RawText allowFontScaling={false} style={{ fontSize: size * MANAGER_FACE_EMOJI_SCALE }}>
          {emojiPresentation(face.emoji)}
        </RawText>
      </View>
    );
  }

  return (
    <Photo
      source={{ uri: managerFaceAsset(face, working) }}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessibilityElementsHidden
    />
  );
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
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {sender.manager && faces.manager !== undefined ? (
        <NativeManagerFace face={faces.manager} size={size} />
      ) : (
        <NativeAvatar
          name={sender.name}
          picture={faces.picture?.(sender.userId)}
          id={sender.userId ?? sender.name}
          size={size}
        />
      )}
    </View>
  );
}

export function AgentFace({
  harness,
  face,
  size,
}: {
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFaceValue | undefined;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {face !== undefined ? (
        <NativeManagerFace face={face} size={size} />
      ) : (
        <View style={[styles.centered, { width: size, height: size }]}>
          {harness === undefined ? (
            <SymbolView
              name={glyphSymbol(GLYPH.AGENT)}
              size={size * TILE_GLYPH_SCALE}
              tintColor={colors.TEXT}
              accessibilityElementsHidden
            />
          ) : (
            <HarnessPhoto harness={harness} size={size * TILE_MARK_SCALE} ink={colors.TEXT} />
          )}
        </View>
      )}
    </View>
  );
}

export function AppFace({ size }: { readonly size: number }) {
  const colors = useColors();

  return (
    <SymbolView
      name={glyphSymbol(GLYPH.PRODUCT)}
      size={size}
      tintColor={colors.TEXT}
      style={{ width: size, height: size }}
      accessibilityElementsHidden
    />
  );
}

export function SenderPress({
  name,
  address,
  onOpenLink,
  onOpen,
  heard = true,
  testId,
  children,
}: {
  readonly name: string;
  readonly address?: string | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly heard?: boolean | undefined;
  readonly testId?: string | undefined;
  readonly children: ReactNode;
}) {
  const open =
    onOpen ??
    (address === undefined || onOpenLink === undefined ? undefined : () => onOpenLink(address));

  if (open === undefined) return children;

  return heard ? (
    <Press
      testID={testId}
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

function MessageHead({
  heard,
  style,
  testId,
  onOpen,
  children,
}: {
  readonly heard: string | undefined;
  readonly style: StyleProp<ViewStyle>;
  readonly testId: string | undefined;
  readonly onOpen: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  if (heard === undefined) return <View style={style}>{children}</View>;

  return onOpen === undefined ? (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={heard}
      style={[style, styles.heardHead]}
    >
      {children}
    </View>
  ) : (
    <Press
      testID={testId}
      accessibilityRole="header"
      accessibilityLabel={heard}
      accessibilityHint={SENDER_HINT}
      hitSlop={NAME_REACH}
      style={[style, styles.heardHead]}
      onPress={onOpen}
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

export function MessageRow({
  name,
  heard,
  face,
  opens,
  address,
  stamp,
  mark,
  via,
  subject,
  onOpenLink,
  onOpenSender,
  senderTestId,
  gap,
  reminded,
  settled,
  waiting,
  onOpen,
  children,
}: {
  readonly name: string;
  readonly heard?: string | undefined;
  readonly face: ReactNode;
  readonly opens: boolean;
  readonly onOpen?: (() => void) | undefined;
  readonly settled?: SettledSaid | undefined;
  readonly waiting?: boolean | undefined;
  readonly address?: string | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly onOpenSender?: (() => void) | undefined;
  readonly senderTestId?: string | undefined;
  readonly gap?: number | undefined;
  readonly stamp?: string | undefined;
  readonly mark?: ReactNode | undefined;
  readonly via?: WriteVia | undefined;
  readonly subject?: ReactNode | undefined;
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
            <SenderPress
              name={name}
              address={address}
              onOpenLink={onOpenLink}
              onOpen={onOpenSender}
              heard={false}
            >
              {face}
            </SenderPress>
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        {opens ? (
          <MessageHead
            heard={heard}
            testId={senderTestId}
            onOpen={onOpenSender}
            style={[
              stacked ? styles.stackedHead : styles.head,
              subject === undefined || stacked ? null : styles.oneLine,
            ]}
          >
            <View style={subject === undefined || stacked ? styles.sender : styles.subjectSender}>
              <SenderPress
                name={name}
                address={address}
                onOpenLink={onOpenLink}
                onOpen={heard === undefined ? onOpenSender : undefined}
                testId={senderTestId}
              >
                <ReplayPrivate style={styles.sender}>
                  <Text
                    accessibilityRole="header"
                    numberOfLines={stacked ? undefined : 1}
                    style={[styles.name, { fontSize: ROLE_SIZE.WRITER, color: colors.TEXT }]}
                  >
                    {name}
                  </Text>
                </ReplayPrivate>
              </SenderPress>
            </View>
            {via === undefined ? null : <NativeViaMark via={via} />}
            {subject}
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
          </MessageHead>
        ) : null}
        <WaitingContent waiting={waiting} style={styles.content}>
          {children}
        </WaitingContent>
      </View>
    </View>
  );

  const due = reminded !== undefined && messageMarkDue(reminded);

  const above = {
    paddingTop: gap ?? (opens ? LAYOUT_SIZE.MESSAGE.WRITER_GAP : LAYOUT_SIZE.MESSAGE.RUN_GAP),
  } as const;

  const said = onOpen === undefined ? seated : <RowPress onPress={onOpen}>{seated}</RowPress>;

  return (
    <View style={above}>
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
