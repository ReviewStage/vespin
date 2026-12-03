// message-row.tsx -- one flat message of a conversation, as Slack stands one: its writer's face at the margin, their name in bold and its time over its words, no bubble.
//
// Note that it is drawn of React Native views, the face alone SwiftUI's in a host of its own, because the transcript it stands in is React Native's own list (`AgentTranscript`) and no system piece draws a conversation's row.

import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { MessageWashProvider } from "./held-menu.js";
import { InlineHost } from "./inline-host.js";
import { Avatar, ManagerFace } from "./marks.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { type MessageReminded, NativeReminderMark } from "./reminder-mark.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatSender } from "./transcript-model.js";

/**
 * How wide a message's seat stands, its writer's face and the gap after it,
 * which every line of a run's words starts past, and an agent's work under
 * them too. Note that the face is fixed rather than scaled, so the rows past
 * it line up with the words whatever the reader's text size.
 */
export const MESSAGE_SEAT = MARK_SIZE.MESSAGE_FACE + GLYPH_GAP.MESSAGE;

/** How far a writer's name takes a press past its line, above and below, so a name of one short line takes a press across the system's least target. */
const NAME_REACH = { top: 10, bottom: 10 } as const;

/** How far a writer's face takes a press past its edges, on every side, so the face takes a press across the system's least target. */
const FACE_REACH = (PRESS_SIZE - MARK_SIZE.MESSAGE_FACE) / 2;

/** What a press on a writer's face or name is heard to do. */
const SENDER_HINT = "Opens their page";

/** What a hold on a writer's face or name does: nothing, so only a tap opens their page, and a finger resting on it opens nothing on its lift. */
const HOLD_OPENS_NOTHING = () => undefined;

const styles = StyleSheet.create({
  seated: { flexDirection: "row", alignItems: "flex-start" },
  // Note that a reminded message's tint reaches a step past its seat and its words, as the panel's row wash does, so its face and words keep their places.
  reminded: {
    marginHorizontal: -SPACE.TIGHT,
    paddingHorizontal: SPACE.TIGHT,
    paddingVertical: SPACE.TIGHT,
    borderRadius: RADIUS.BLOCK,
  },
  reminder: { paddingStart: MESSAGE_SEAT },
  // Note that the face stands out of the seat's flow, so a head standing alone, as an agent's turn opens, is as tall as its name, and the rows under it start under the name rather than under the face.
  seat: { width: MESSAGE_SEAT, alignSelf: "stretch" },
  face: { position: "absolute", top: 0, start: 0 },
  body: { flex: 1, minWidth: 0, gap: SPACE.TIGHT },
  head: { flexDirection: "row", alignItems: "baseline", gap: GLYPH_GAP.ROW },
  // Note that past the accessibility sizes the time stands under the name rather than beside it, so the name is never cut to a few letters.
  stackedHead: { alignItems: "flex-start" },
  name: { flexShrink: 1, fontWeight: "700" },
  // Note that a name's press gives way as its words do, so a long name is cut rather than pushing its time out.
  sender: { flexShrink: 1 },
});

/** Who a conversation's faces are drawn for: the Manager's face, and a person's picture by their account. */
export interface MessageFaces {
  /** The Manager's face; none where a service older than faces names none, or the conversation is no Manager's, when its letters stand. */
  readonly manager: ManagerFaceValue | undefined;
  /** A person's picture by their account; none where the app holds none, when their letters stand. */
  readonly picture?: ((userId: string | undefined) => string | undefined) | undefined;
}

/** A writer's face at `size`: the Manager's, or a person's picture or letters, in a SwiftUI host of its own. */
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

/** A SwiftUI face standing among React Native's views at `size`, unheard, since the name beside it says who it is. */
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

/**
 * A writer's name or face where it names their page (`address`): a tap that
 * opens it, as a press on the panel's sender opens their page, an agent's,
 * or a GitHub account's; their name or face alone where it names none.
 * The name is heard as the line's heading with what its tap does, and a face
 * (`heard` false) is left unheard, since the name beside it already says it.
 * Note that a scroll begun on it cancels the tap, as the transcript's own
 * scroll cancels a press on its rows, and that a hold opens nothing, as a
 * right-click on the panel's name hangs no menu of its own.
 */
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

/** The quiet line over a message the reader's reminder came due on: the clock, Reminder, and when it was for, in the muted ink, past the seat where the words start. */
function ReminderLine({ reminded }: { readonly reminded: MessageReminded }) {
  return (
    <View style={styles.reminder}>
      <NativeReminderMark at={reminded.at} onRemove={reminded.onRemove} />
    </View>
  );
}

/**
 * One flat message of a conversation, as Slack stands one (round 4, Nov 28,
 * 2026): where it opens its writer's run (`opens`), their face at the
 * margin (`face`, a SwiftUI mark `MARK_SIZE.MESSAGE_FACE` wide, such as
 * `SenderFace` or an agent's tile) and their name in bold with when it was
 * sent (`stamp`) over what it holds, `SPACE.MESSAGE` under the run before;
 * its words alone past the seat, tight under the one before, where it goes
 * on the run, so a run reads as one block. A name that names a page
 * (`address`) opens it from the name and the face. The message the reader's
 * reminder came due on (`reminded`) stands on the attention tint with
 * Reminder over it, as the panel's does.
 */
export function MessageRow({
  name,
  face,
  opens,
  address,
  stamp,
  onOpenLink,
  reminded,
  children,
}: {
  /** Who wrote it, as its head names them. */
  readonly name: string;
  /** Their face, a SwiftUI mark at `MARK_SIZE.MESSAGE_FACE`, drawn where the message opens its run. */
  readonly face: ReactNode;
  /** Whether it opens its writer's run, which its head and face stand over. */
  readonly opens: boolean;
  /** The page a press on their name or face opens; none where it opens nothing. */
  readonly address?: string | undefined;
  /** Opens the page their name and face name; none where they open nothing. */
  readonly onOpenLink?: ((address: string) => void) | undefined;
  /** When it was sent, as its head says it; none where it is not known. */
  readonly stamp?: string | undefined;
  /** The reader's reminder on it, where it stands on it and came due; none otherwise. */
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
              {/* Note that the name is heard as a heading itself where no press around it is one, as a writer no page names stands, since iOS hears no heading on the view around it. */}
              <Text
                accessibilityRole="header"
                numberOfLines={stacked ? undefined : 1}
                style={[styles.name, { fontSize: ROLE_SIZE.WRITER, color: colors.TEXT }]}
              >
                {name}
              </Text>
            </SenderPress>
            {stamp === undefined ? null : (
              <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{stamp}</Text>
            )}
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );

  return (
    <View style={{ paddingTop: opens ? SPACE.MESSAGE : SPACE.TIGHT }}>
      {reminded === undefined ? (
        seated
      ) : (
        <View style={[styles.reminded, { backgroundColor: colors.ATTENTION_TINT }]}>
          <ReminderLine reminded={reminded} />
          {/* Note that a held message under the tint lifts on it, so its card leaves no cut of the page in the tint. */}
          <MessageWashProvider color={colors.ATTENTION_TINT}>{seated}</MessageWashProvider>
        </View>
      )}
    </View>
  );
}
