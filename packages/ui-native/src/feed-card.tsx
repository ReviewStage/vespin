import { INBOX_FEED_WORDS } from "@repo/features/inbox-feed-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { plainWords } from "@repo/features/plain-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import { countWords } from "@repo/features/words";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import {
  EarlierRepliesRow,
  type FeedCardEarlier,
  hasEarlierReplies,
} from "./earlier-replies-row.js";
import {
  FEED_FOOT,
  feedCardMessageHasMedia,
  feedCardMessageWords,
  feedFootOf,
} from "./feed-card-model.js";
import { type RowSight, useFeedRows, useRowSight } from "./feed-rows.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { PictureOriginProvider } from "./held-menu.js";
import { useRowInset } from "./layout-margin.js";
import { AgentFace, MessageRow } from "./message-row.js";
import { useAgeWhile } from "./minute.js";
import { NativeGlyph } from "./native-glyph.js";
import {
  NativeFailedMark,
  NativePrivateMark,
  NativeRowTime,
  NativeTaskStatusMark,
  NativeUnreadDot,
} from "./native-row-marks.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { useRecycledRow } from "./recycled-row.js";
import { type MessageReminded, NativeReminderMark, REMINDER_MARK_TONE } from "./reminder-mark.js";
import { ReplayPrivate } from "./replay-private.js";
import { useSwipeAccessibility } from "./swipe-row.js";
import { messageHeadHeard } from "./thread-items-model.js";
import {
  MessageAnswer,
  MessageBody,
  messageOrigin,
  type ThreadDrawing,
  type ThreadMedia,
  type ThreadMessage,
  WriterFace,
} from "./thread-message.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_MARGIN,
  LAYOUT_SIZE,
  MARK_SIZE,
  READING_WIDTH,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE, TEXT_SIZE } from "./tokens/type.js";

const EARLIER_HINT = "Opens the whole thread";

const CONTEXT_PART = "·";

const UNREAD_WORDS = "Unread";

const MEDIA_NOUN = { one: "file", many: "files" } as const;

const MEDIA_SENT = "Sent";

const TITLE_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

const CONTEXT_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

const REPLY_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

const BOX_HEIGHTS = new Map<string, number>();

const styles = StyleSheet.create({
  card: { width: "100%", maxWidth: READING_WIDTH, alignSelf: "center" },
  head: { flexDirection: "row", alignItems: "flex-start" },
  dot: { height: MARK_SIZE.ROW_MARK, alignItems: "center", justifyContent: "center" },
  headWords: { flex: 1, minWidth: 0, gap: ROW_INSET.ACTIVITY_LINE_GAP },
  titleLine: { flexDirection: "row", alignItems: "baseline", gap: GLYPH_GAP.ROW },
  title: { flex: 1, fontSize: TEXT_SIZE.CALLOUT, fontWeight: "700" },
  stackedTitle: { fontSize: TEXT_SIZE.CALLOUT, fontWeight: "700" },
  context: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.REGULAR },
  contextWords: { flexShrink: 1, fontSize: ROLE_SIZE.TIME },
  said: { flexShrink: 0, fontSize: ROLE_SIZE.TIME, fontWeight: "600" },
  settled: { flexShrink: 0, fontSize: ROLE_SIZE.TIME },
  preview: {
    fontSize: ROLE_SIZE.INBOX_PREVIEW.SIZE,
    lineHeight: ROLE_SIZE.INBOX_PREVIEW.LINE_HEIGHT,
  },
  note: { fontSize: ROLE_SIZE.TIME },
  newRule: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S2_5 },
  newLine: { flex: 1, height: StyleSheet.hairlineWidth },
  newWords: { fontSize: ROLE_SIZE.TIME, fontWeight: "600" },
  foot: { gap: SPACE.S2 },
  divider: { height: StyleSheet.hairlineWidth },
  reply: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    minHeight: LAYOUT_SIZE.FEED_FOOT.HEIGHT,
    borderRadius: LAYOUT_SIZE.FEED_FOOT.RADIUS,
    paddingHorizontal: SPACE.S3,
  },
  replyRoom: { flex: 1 },
  replyWords: { fontSize: ROLE_SIZE.ROW_LINE },
  replyAct: { flexShrink: 0, fontSize: ROLE_SIZE.ROW_LINE },
});

export type FeedPlaceMark =
  | { readonly status: TaskStatus }
  | {
      readonly status?: undefined;
      readonly face?: ManagerFaceValue | undefined;
      readonly harness?: ModelProvider | undefined;
      readonly lock?: string | undefined;
    };

function placeLock(mark: FeedPlaceMark | undefined): string | undefined {
  return mark === undefined || mark.status !== undefined ? undefined : mark.lock;
}

function PlaceMark({ mark }: { readonly mark: FeedPlaceMark }) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (mark.status !== undefined) return <NativeTaskStatusMark status={mark.status} />;

  return <AgentFace face={mark.face} harness={mark.harness} size={size} />;
}

function FeedContext({
  place,
  mark,
  need,
  failed,
  settled,
}: {
  readonly place?: string | undefined;
  readonly mark?: FeedPlaceMark | undefined;
  readonly need?: string | undefined;
  readonly failed?: string | undefined;
  readonly settled?: string | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const muted = { color: colors.TEXT_MUTED };
  const said = failed ?? need;

  return (
    <View style={styles.context}>
      {failed === undefined ? null : <NativeFailedMark />}
      {said !== undefined ? (
        <NativeText
          numberOfLines={1}
          style={[styles.said, { color: failed === undefined ? colors.ACCENT_TEXT : colors.TEXT }]}
        >
          {said}
        </NativeText>
      ) : settled !== undefined ? (
        <NativeText numberOfLines={1} style={[styles.settled, muted]}>
          {settled}
        </NativeText>
      ) : null}
      {place === undefined ? null : (
        <>
          {(said ?? settled) === undefined ? null : (
            <NativeText style={[styles.settled, muted]}>{CONTEXT_PART}</NativeText>
          )}
          {mark === undefined ? null : <PlaceMark mark={mark} />}
          <NativeText
            numberOfLines={large ? CONTEXT_LINES.ACCESSIBILITY : CONTEXT_LINES.STANDARD}
            style={[styles.contextWords, muted]}
          >
            {place}
          </NativeText>
          {placeLock(mark) === undefined ? null : <NativePrivateMark />}
        </>
      )}
    </View>
  );
}

function CardHead({
  title,
  at,
  heard,
  context,
  lead,
  leadWidth,
  top,
  bottom,
  trailing,
  onOpen,
}: {
  readonly title: string;
  readonly at: number | undefined;
  readonly heard: string;
  readonly context: ReactNode;
  readonly lead: ReactNode;
  readonly leadWidth: number;
  readonly top: number;
  readonly bottom: number;
  readonly trailing: number;
  readonly onOpen: () => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const swipes = useSwipeAccessibility();
  const time = at === undefined ? null : <NativeRowTime at={at} />;
  const ink = { color: colors.TEXT };

  return (
    <Press
      onPress={onOpen}
      accessibilityRole="link"
      accessibilityLabel={title}
      accessibilityValue={{ text: heard }}
      accessibilityHint={EARLIER_HINT}
      {...swipes}
      style={[styles.head, { paddingTop: top, paddingBottom: bottom, paddingRight: trailing }]}
    >
      <View style={{ width: leadWidth }}>{lead}</View>
      <ReplayPrivate style={styles.headWords}>
        {large ? (
          <>
            <NativeText
              numberOfLines={TITLE_LINES.ACCESSIBILITY}
              style={[styles.stackedTitle, ink]}
            >
              {title}
            </NativeText>
            {time}
          </>
        ) : (
          <View style={styles.titleLine}>
            <NativeText numberOfLines={TITLE_LINES.STANDARD} style={[styles.title, ink]}>
              {title}
            </NativeText>
            {time}
          </View>
        )}
        {context}
      </ReplayPrivate>
    </Press>
  );
}

function CardDivider({ inset }: { readonly inset: number }) {
  const colors = useColors();

  return (
    <View style={[styles.divider, { marginLeft: inset, backgroundColor: colors.CHIP_EDGE }]} />
  );
}

function headHeard(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined && part.length > 0).join(", ");
}

export interface FeedCardMessage {
  readonly id: string;
  readonly writer: ThreadMessage["writer"];
  readonly at: number;
  readonly words: string;
  readonly media?: readonly ThreadMedia[] | undefined;
  readonly wordPictures?: ThreadMessage["wordPictures"] | undefined;
  readonly wordPicture?: ThreadMessage["wordPicture"] | undefined;
  readonly pictureScope?: ThreadMessage["pictureScope"] | undefined;
  readonly quoteHolder?: ThreadMessage["quoteHolder"] | undefined;
  readonly drawnMedia?: boolean | undefined;
  readonly stamp?: ThreadMessage["stamp"] | undefined;
  readonly answered?: ThreadMessage["answered"] | undefined;
  readonly values?: ThreadMessage["values"] | undefined;
  readonly settles?: ThreadMessage["settles"] | undefined;
  readonly files?: number | undefined;
  readonly continues?: boolean | undefined;
}

export const FEED_CARD_LOOK = {
  DIGEST: "digest",
  THREAD: "thread",
} as const;

export type FeedCardLook = (typeof FEED_CARD_LOOK)[keyof typeof FEED_CARD_LOOK];

const CARD_SPACING = {
  [FEED_CARD_LOOK.DIGEST]: {
    EDGE: SPACE_OFF_GRID.S2_5,
    UNDER_HEAD: SPACE.S2,
    WRITER_GAP: SPACE.S2,
    RUN_GAP: SPACE.S2,
  },
  [FEED_CARD_LOOK.THREAD]: {
    EDGE: SPACE.S4,
    UNDER_HEAD: SPACE.S4,
    WRITER_GAP: LAYOUT_SIZE.MESSAGE.WRITER_GAP,
    RUN_GAP: LAYOUT_SIZE.MESSAGE.RUN_GAP,
  },
} as const;

const NO_OPEN_LINK = (): void => undefined;

const NO_MEDIA: readonly ThreadMedia[] = [];

const NO_REPLIES: readonly FeedCardMessage[] = [];

export type { FeedCardEarlier };

function FeedNewRule({ unread }: { readonly unread: boolean }) {
  const colors = useColors();

  return (
    <View style={styles.newRule} accessible accessibilityLabel={INBOX_FEED_WORDS.NEW}>
      <View
        style={[styles.newLine, { backgroundColor: unread ? colors.ACCENT : colors.CHIP_EDGE }]}
      />
      <NativeText
        style={[styles.newWords, { color: unread ? colors.ACCENT_TEXT : colors.TEXT_MUTED }]}
      >
        {INBOX_FEED_WORDS.NEW}
      </NativeText>
    </View>
  );
}

function FeedMessageRow({
  message,
  room,
  margin,
  gap,
  drawing,
  look,
}: {
  readonly message: FeedCardMessage;
  readonly room: number;
  readonly margin: number;
  readonly gap: number;
  readonly look: FeedCardLook;
  readonly drawing: ThreadDrawing;
}) {
  const colors = useColors();
  useAgeWhile(message.at, true);
  const { writer } = message;
  const inThread = look === FEED_CARD_LOOK.THREAD;

  const richBody =
    feedCardMessageHasMedia(message) || (inThread && message.words.trim().length > 0);

  const body = richBody ? "" : feedCardMessageWords(message.words);
  const files = message.files ?? 0;

  const fileNote =
    files === 0
      ? undefined
      : !richBody &&
          body.length === 0 &&
          message.stamp === undefined &&
          message.answered === undefined
        ? `${MEDIA_SENT} ${countWords(files, MEDIA_NOUN)}`
        : countWords(files, MEDIA_NOUN);

  return (
    <MessageRow
      name={writer.name}
      heard={messageHeadHeard(message, Date.now())}
      face={<WriterFace writer={writer} />}
      opens={message.continues !== true}
      gap={gap}
      stamp={sinceText(message.at, Date.now())}
      via={writer.agent ? undefined : writer.via}
      settled={message.settles}
      onOpenSender={writer.onOpen}
    >
      <MessageAnswer message={message} />
      {richBody ? (
        <PictureOriginProvider origin={messageOrigin(message)}>
          <MessageBody
            message={{
              id: message.id,
              words: message.words,
              typed: true,
              media: message.media ?? NO_MEDIA,
              wordPictures: message.wordPictures,
              wordPicture: message.wordPicture,
              pictureScope: message.pictureScope,
              quoteHolder: message.quoteHolder,
            }}
            drawing={drawing}
            width={room}
            bleed={{ start: margin + LAYOUT_SIZE.MESSAGE.SEAT, end: margin }}
            placed={inThread && writer.agent}
          />
        </PictureOriginProvider>
      ) : body.length === 0 ? null : (
        <ReplayPrivate>
          <NativeText style={[styles.preview, { color: colors.TEXT }]}>{body}</NativeText>
        </ReplayPrivate>
      )}
      {fileNote === undefined ? null : (
        <NativeText style={[styles.note, { color: colors.TEXT_MUTED }]}>{fileNote}</NativeText>
      )}
    </MessageRow>
  );
}

export function FeedCard({
  title,
  place,
  settled: settledWords,
  mark,
  unread,
  need,
  reminder,
  at,
  root,
  replies = NO_REPLIES,
  newAboveRoot = false,
  newAt,
  earlier,
  repository,
  onOpenLink,
  pictureSource,
  pictureSize,
  onRetryPicture,
  videoAt,
  onOpenThread,
  foot,
  footElsewhere = false,
  onInView,
  look = FEED_CARD_LOOK.DIGEST,
}: {
  readonly title: string;
  readonly place: string;
  readonly settled?: string | undefined;
  readonly mark?: FeedPlaceMark | undefined;
  readonly unread: boolean;
  readonly need?: string | undefined;
  readonly reminder?: MessageReminded | undefined;
  readonly at: number | undefined;
  readonly root?: FeedCardMessage | undefined;
  readonly replies?: readonly FeedCardMessage[] | undefined;
  readonly newAboveRoot?: boolean | undefined;
  readonly newAt?: number | undefined;
  readonly earlier?: FeedCardEarlier | undefined;
  readonly repository?: string | null | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly pictureSource?: ThreadDrawing["pictureSource"] | undefined;
  readonly pictureSize?: ThreadDrawing["pictureSize"] | undefined;
  readonly onRetryPicture?: ThreadDrawing["onRetryPicture"] | undefined;
  readonly videoAt?: ThreadDrawing["videoAt"] | undefined;
  readonly onOpenThread: () => void;
  readonly foot?: ((boxed: boolean) => ReactNode) | undefined;
  readonly footElsewhere?: boolean | undefined;
  readonly look?: FeedCardLook | undefined;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const inset = useRowInset();
  const { column } = useFeedRows();
  const row = useRecycledRow();
  useInView(onInView);
  const settled = need === undefined ? settledWords : undefined;
  const spacing = CARD_SPACING[look];
  const margin = look === FEED_CARD_LOOK.THREAD ? LAYOUT_MARGIN.NARROW : inset.margin;
  const words = margin + LAYOUT_SIZE.MESSAGE.SEAT;
  const room = Math.max(0, column - words - margin);
  const newest = replies.at(-1) ?? root;
  const shownAt = at ?? newest?.at;
  const heardAt = useAgeWhile(shownAt, useVoiceOver());

  const drawing: ThreadDrawing = useMemo(
    () => ({
      repository,
      onOpenLink: onOpenLink ?? NO_OPEN_LINK,
      pictureSource,
      pictureSize,
      onRetryPicture,
      videoAt,
    }),
    [repository, onOpenLink, pictureSource, pictureSize, onRetryPicture, videoAt],
  );

  const heard = headHeard([
    unread ? UNREAD_WORDS : undefined,
    need ?? settled,
    place,
    placeLock(mark),
    newest === undefined ? undefined : `${newest.writer.name}: ${plainWords(newest.words)}`,
    shownAt === undefined ? undefined : sinceHeard(shownAt, heardAt),
  ]);

  const hasEarlier = hasEarlierReplies(earlier);
  const hasMessages = root !== undefined || replies.length > 0 || hasEarlier;

  return (
    <View style={styles.card}>
      <CardHead
        title={title}
        at={shownAt}
        heard={heard}
        context={<FeedContext place={place} mark={mark} need={need} settled={settled} />}
        lead={
          <View style={styles.dot}>
            <NativeUnreadDot unread={unread} />
          </View>
        }
        leadWidth={margin}
        top={spacing.EDGE}
        bottom={hasMessages ? spacing.UNDER_HEAD : spacing.EDGE}
        trailing={margin}
        onOpen={onOpenThread}
      />
      {hasMessages ? (
        <View
          style={{
            gap: spacing.RUN_GAP,
            paddingHorizontal: margin,
            paddingBottom: spacing.EDGE,
          }}
        >
          {newAboveRoot ? <FeedNewRule unread={unread} /> : null}
          {root === undefined ? null : (
            <FeedMessageRow
              message={root}
              room={room}
              margin={margin}
              gap={0}
              drawing={drawing}
              look={look}
            />
          )}
          {hasEarlier ? <EarlierRepliesRow earlier={earlier} /> : null}
          {replies.map((reply, index) => {
            const leads = index === 0 && (root === undefined || hasEarlier);
            const lead = leads ? 0 : spacing.WRITER_GAP - spacing.RUN_GAP;

            return (
              <Fragment key={reply.id}>
                {index === newAt ? (
                  <View style={{ paddingTop: lead }}>
                    <FeedNewRule unread={unread} />
                  </View>
                ) : null}
                <FeedMessageRow
                  message={reply}
                  room={room}
                  margin={margin}
                  gap={reply.continues === true ? 0 : lead}
                  drawing={drawing}
                  look={look}
                />
              </Fragment>
            );
          })}
        </View>
      ) : null}
      {reminder === undefined && foot === undefined ? null : (
        <View
          style={[
            styles.foot,
            { paddingLeft: words, paddingRight: margin, paddingBottom: spacing.EDGE },
          ]}
        >
          {reminder === undefined ? null : (
            <NativeReminderMark
              at={reminder.at}
              tone={REMINDER_MARK_TONE.ATTENTION}
              onRemove={reminder.onRemove}
            />
          )}
          {foot === undefined ? null : (
            <CardFoot key={row} row={row} elsewhere={footElsewhere} foot={foot} />
          )}
        </View>
      )}
      <CardDivider inset={margin} />
    </View>
  );
}

function useInView(onInView: ((inView: boolean) => void) | undefined) {
  const told = useRef(false);

  useRowSight(
    onInView === undefined
      ? undefined
      : ({ read }) => {
          if (told.current === read) return;
          told.current = read;
          onInView(read);
        },
  );
}

function CardFoot({
  row,
  elsewhere,
  foot,
}: {
  readonly row: string | undefined;
  readonly elsewhere: boolean;
  readonly foot: (boxed: boolean) => ReactNode;
}) {
  const { rest, first } = useFeedRows();
  const shown = useRef(false);
  const [held, hold] = useState(() => (row === undefined ? undefined : BOX_HEIGHTS.get(row)));

  const [seen, see] = useState(
    () => row === undefined || (rest.resting() && (first(row) || BOX_HEIGHTS.has(row))),
  );

  const boxed = feedFootOf({ seen, elsewhere }) === FEED_FOOT.BOX;

  useRowSight(
    seen
      ? undefined
      : ({ shown: now }: RowSight) => {
          shown.current = now;

          if (now && rest.resting()) see(true);
        },
  );

  useEffect(() => {
    if (seen) return undefined;

    return rest.onRest(() => {
      if (shown.current) see(true);
    });
  }, [seen, rest]);

  return (
    <View style={{ minHeight: held }}>
      <View
        onLayout={({ nativeEvent }) => {
          const { height } = nativeEvent.layout;

          if (height === 0) return;

          if (!boxed) {
            hold((now) => now ?? height);

            return;
          }

          if (row !== undefined) BOX_HEIGHTS.set(row, height);
          hold(undefined);
        }}
      >
        {foot(boxed)}
      </View>
    </View>
  );
}

export function FeedReplyPress({
  words,
  glyph = GLYPH.REPLY,
  asks = false,
  act,
  onPress,
}: {
  readonly words: string;
  readonly glyph?: Glyph | undefined;
  readonly asks?: boolean | undefined;
  readonly act?: string | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const size = useScaledSize(ROLE_SIZE.ROW_LINE);

  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={act === undefined ? words : `${words}, ${act}`}
      style={[styles.reply, { backgroundColor: colors.WELL }]}
    >
      <NativeGlyph glyph={glyph} size={size} color={asks ? colors.ACCENT : colors.TEXT_MUTED} />
      <ReplayPrivate style={styles.replyRoom}>
        <NativeText
          numberOfLines={large ? REPLY_LINES.ACCESSIBILITY : REPLY_LINES.STANDARD}
          style={[styles.replyWords, { color: asks ? colors.TEXT : colors.TEXT_MUTED }]}
        >
          {words}
        </NativeText>
      </ReplayPrivate>
      {act === undefined ? null : (
        <NativeText numberOfLines={1} style={[styles.replyAct, { color: colors.TEXT_MUTED }]}>
          {act}
        </NativeText>
      )}
    </Press>
  );
}

export function FeedNotice({
  title,
  agent,
  words,
  at,
  onOpen,
  onInView,
}: {
  readonly title: string;
  readonly agent: Omit<Extract<FeedPlaceMark, { readonly status?: undefined }>, "status">;
  readonly words: string;
  readonly at: number | undefined;
  readonly onOpen: () => void;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const inset = useRowInset();
  useInView(onInView);
  const heardAt = useAgeWhile(at, useVoiceOver());
  const face = LAYOUT_SIZE.INBOX_ROW.FACE;
  const lead = inset.margin + face + GLYPH_GAP.MESSAGE;

  return (
    <View style={styles.card}>
      <CardHead
        title={title}
        at={at}
        heard={headHeard([words, at === undefined ? undefined : sinceHeard(at, heardAt)])}
        context={<FeedContext failed={words} />}
        lead={
          <View style={{ paddingLeft: inset.margin }}>
            <AgentFace face={agent.face} harness={agent.harness} size={face} />
          </View>
        }
        leadWidth={lead}
        top={SPACE_OFF_GRID.S2_5}
        bottom={SPACE_OFF_GRID.S2_5}
        trailing={inset.margin}
        onOpen={onOpen}
      />
      <CardDivider inset={lead} />
    </View>
  );
}
