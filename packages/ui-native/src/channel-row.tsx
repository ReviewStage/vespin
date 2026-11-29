// channel-row.tsx -- a Manager's chat drawn as a team channel, as the panel's `ChannelMessage` draws it: who sent a message by their face and name over its words, a thread's replies summed under the message they answer, the line over a reply also sent to the chat naming its thread, the note under it in its thread saying so, and the rule over a thread's replies.
//
// Note that it is drawn of React Native views, the faces alone SwiftUI's in a host of their own, because the transcript it stands in is React Native's own list (`AgentTranscript`) and no system piece draws a chat's row.

import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { Avatar, ManagerFace } from "./marks.js";
import { MetaReason } from "./meta-reason.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { ChatSender, ChatThreadMark } from "./transcript-model.js";

/** A sender's face at a channel row's seat, and how far its words stand past it, as the panel's channel stands its avatars in a gutter; fixed rather than scaled, so a turn's work and what the Manager showed, drawn as rows of their own, line up with the words past it. */
const CHANNEL_FACE = { SIZE: MARK_SIZE.AVATAR, GAP: 8 } as const;

/** How wide a channel row's seat stands, its face and the gap after it, which every line of a run's words starts past. */
export const CHANNEL_SEAT = CHANNEL_FACE.SIZE + CHANNEL_FACE.GAP;

/** How far a sender's name takes a press past its line, above and below, so a name of one short line takes a press across the system's least target. */
const NAME_REACH = { top: 10, bottom: 10 } as const;

/** What a press on a sender's face or name is heard to do. */
const SENDER_HINT = "Opens their page";

/** What a hold on a sender's face or name does: nothing, so only a tap opens their page, and a finger resting on it opens nothing on its lift. */
const HOLD_OPENS_NOTHING = () => undefined;

/** How many of a thread's repliers' faces its summary shows, the rest counted in its words alone, as the panel's shows three. */
const REPLIER_FACES = 3;

/** How far the summary's press reaches past its line, above and below, so a short line takes a press across the system's least target. */
const SUMMARY_REACH = { top: 10, bottom: 10 } as const;

/** What a press on the line over a reply also sent to the chat is heard to do. */
const REPLIED_TO_HINT = "Opens the thread";

const styles = StyleSheet.create({
  seated: { flexDirection: "row", alignItems: "flex-start" },
  // Note that a reminded message's tint reaches a step past its seat and its words, as the panel's row wash does, so its face and words keep their places.
  reminded: {
    marginHorizontal: -SPACE.TIGHT,
    paddingHorizontal: SPACE.TIGHT,
    paddingVertical: SPACE.TIGHT,
    borderRadius: RADIUS.BLOCK,
  },
  reminder: { flexDirection: "row", alignItems: "center", gap: 4 },
  seat: { width: CHANNEL_SEAT },
  body: { flex: 1, minWidth: 0, gap: SPACE.TIGHT },
  head: { flexDirection: "row", alignItems: "baseline", gap: SPACE.TIGHT + 2 },
  name: { flexShrink: 1, fontWeight: "600" },
  // Note that a name's press gives way as its words do, so a long name is cut rather than pushing its time out.
  sender: { flexShrink: 1 },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 6,
  },
  repliedTo: { alignSelf: "flex-start", maxWidth: "100%" },
  faces: { flexDirection: "row", gap: 2 },
  rule: { flexDirection: "row", alignItems: "center", gap: SPACE.ROW },
  ruleLine: { flex: 1, height: StyleSheet.hairlineWidth },
});

/** Who a channel's faces are drawn for: the Manager's face, and a person's picture by their account. */
export interface ChannelFaces {
  /** The Manager's face; none where a service older than faces names none, when its letters stand. */
  readonly manager: ManagerFaceValue | undefined;
  /** A person's picture by their account; none where the app holds none, when their letters stand. */
  readonly picture?: ((userId: string | undefined) => string | undefined) | undefined;
}

/** A sender's face at `size`: the Manager's, or a person's picture or letters, in a SwiftUI host of its own. */
function SenderFace({
  sender,
  faces,
  size,
}: {
  readonly sender: ChatSender;
  readonly faces: ChannelFaces;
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

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <InlineHost style={{ width: size, height: size }}>{face}</InlineHost>
    </View>
  );
}

/**
 * A sender's name or face where it names their page (`address`): a tap that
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
      onPress={open}
      onLongPress={HOLD_OPENS_NOTHING}
    >
      {children}
    </Press>
  );
}

/**
 * One message of a channel: its sender's face in the row's seat and their
 * name in bold with when it was sent (`stamp`) over what it holds, where it
 * opens their run (`opens`); its words alone past the seat where it goes on
 * the run, so a run reads as one block, as the panel's channel stands it.
 * The message the reader's reminder came due on (`reminded`) stands on the
 * attention tint with Reminder over it, as the panel's does.
 */
export function ChannelMessage({
  sender,
  faces,
  opens,
  stamp,
  onOpenLink,
  reminded = false,
  children,
}: {
  readonly sender: ChatSender;
  readonly faces: ChannelFaces;
  readonly opens: boolean;
  /** Opens the page a person's face and name name (`ChatSender.address`); none where they open nothing. */
  readonly onOpenLink?: ((address: string) => void) | undefined;
  /** When it was sent, as its head says it; none where it is not known. */
  readonly stamp?: string | undefined;
  /** Whether the reader's reminder on its thread stands on it and came due. */
  readonly reminded?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  const seated = (
    <View style={styles.seated}>
      <View style={styles.seat}>
        {opens ? (
          <SenderPress
            name={sender.name}
            address={sender.address}
            onOpenLink={onOpenLink}
            heard={false}
          >
            <SenderFace sender={sender} faces={faces} size={CHANNEL_FACE.SIZE} />
          </SenderPress>
        ) : null}
      </View>
      <View style={styles.body}>
        {opens ? (
          <View style={styles.head} accessibilityRole="header">
            <SenderPress name={sender.name} address={sender.address} onOpenLink={onOpenLink}>
              <Text
                numberOfLines={1}
                style={[styles.name, { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT }]}
              >
                {sender.name}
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

  if (!reminded) return seated;

  return (
    <View style={[styles.reminded, { backgroundColor: colors.ATTENTION_TINT }]}>
      <ReminderLine />
      {seated}
    </View>
  );
}

/** The quiet line over a message the reader's reminder came due on: the clock and Reminder, in the muted ink, past the seat where the words start. */
function ReminderLine() {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);

  return (
    <View style={[styles.reminder, { paddingStart: CHANNEL_SEAT }]}>
      <SymbolView
        name={glyphSymbol(GLYPH.TIME)}
        size={size}
        tintColor={colors.TEXT_MUTED}
        accessibilityElementsHidden
      />
      <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{REMIND_WORDS.DUE}</Text>
    </View>
  );
}

/**
 * A thread's summary under the message it hangs on: up to three of its
 * repliers' faces and how many replies it holds, in the ink a link stands
 * in, which opens the thread (`onOpen`), then why it needs the reader or
 * where its asks stand (`MetaReason`), as the panel's summary says it; Reply
 * in thread beside the reason where no one answered yet, and none where no
 * one answered and it says nothing.
 */
export function ThreadReplies({
  thread,
  faces,
  onOpen,
}: {
  readonly thread: ChatThreadMark;
  readonly faces: ChannelFaces;
  readonly onOpen: (root: string) => void;
}) {
  const colors = useColors();
  const faceSize = useScaledSize(MARK_SIZE.WRITER);

  if (thread.replies === 0 && thread.reason === undefined) return null;

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={
        thread.reason === undefined ? thread.words : `${thread.words}, ${thread.reason.words}`
      }
      hitSlop={SUMMARY_REACH}
      style={styles.summary}
      onPress={() => onOpen(thread.root)}
    >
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
      {/* Note that the count and the reason are one text that shrinks beside the faces, so a long reason wraps inside the row at the largest sizes rather than running off its edge. */}
      <Text
        style={{ flexShrink: 1, fontSize: ROLE_SIZE.TIME, fontWeight: "600", color: colors.TEXT }}
      >
        {thread.words}
        {thread.reason === undefined ? null : <MetaReason reason={thread.reason} />}
      </Text>
    </Press>
  );
}

/**
 * The line over a reply also sent to the chat, where it stands at the
 * chat's top: "replied to a thread:" muted, then its root's words
 * (`excerpt`) on the rest of one line, which opens the thread (`onOpen`), as
 * Slack heads a reply sent to the channel too.
 */
export function RepliedTo({
  excerpt,
  onOpen,
}: {
  readonly excerpt: string;
  readonly onOpen: () => void;
}) {
  const colors = useColors();

  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${CHAT_THREAD_WORDS.REPLIED_TO} ${excerpt}`}
      accessibilityHint={REPLIED_TO_HINT}
      hitSlop={SUMMARY_REACH}
      style={styles.repliedTo}
      onPress={onOpen}
    >
      <Text numberOfLines={1} style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
        {`${CHAT_THREAD_WORDS.REPLIED_TO} `}
        <Text style={{ fontWeight: "600", color: colors.TEXT }}>{excerpt}</Text>
      </Text>
    </Press>
  );
}

/** The quiet line under a thread's reply that was also sent to the chat, saying so in muted words that take no press, as Slack marks one. */
export function AlsoSentNote() {
  const colors = useColors();

  return (
    <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
      {CHAT_THREAD_WORDS.ALSO_SENT}
    </Text>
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
