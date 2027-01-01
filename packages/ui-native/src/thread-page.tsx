import { Group } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { CHAT_NEW_WORDS, repliesWords } from "@repo/features/manager-chat-view";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { NativeCard } from "./card.js";
import { NewRule } from "./channel-row.js";
import {
  EarlierRepliesRow,
  type FeedCardEarlier,
  hasEarlierReplies,
  RetryLine,
} from "./earlier-replies-row.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { MESSAGE_SEAT } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { THREAD_ITEM, THREAD_NEW_KEY, threadItems } from "./thread-items-model.js";
import { THREAD_OPENS, ThreadList, type ThreadOpens, type ThreadRow } from "./thread-list.js";
import type { RowMedia } from "./thread-media-model.js";
import {
  messageMedia,
  type ThreadDrawing,
  type ThreadEvent,
  ThreadEventRow,
  type ThreadMessage,
  ThreadMessageRow,
} from "./thread-message.js";
import { useColors } from "./tokens/colors.js";
import { BAR_RADIUS, GLYPH_GAP, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE, TEXT_SIZE } from "./tokens/type.js";

const WORDS_INSET = SPACE.S4 + MESSAGE_SEAT;

const QUOTED_LINES = 2;

const PAGE_GAP = SPACE_OFF_GRID.S7;

const styles = StyleSheet.create({
  item: { paddingHorizontal: SPACE.S4 },
  words: { paddingLeft: WORDS_INSET, paddingRight: SPACE.S4 },
  head: { paddingHorizontal: SPACE.S4, gap: SPACE.S1 },
  title: { fontSize: TEXT_SIZE.TITLE_3, fontWeight: "600" },
  quoted: { fontSize: ROLE_SIZE.ROW_TITLE },
  struck: { textDecorationLine: "line-through" },
  standing: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
  gone: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  excerpt: { paddingHorizontal: SPACE.S4, paddingTop: PAGE_GAP },
  note: { fontSize: ROLE_SIZE.TIME },
  rule: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE_OFF_GRID.S2_5,
    paddingHorizontal: SPACE.S4,
  },
  ruleLine: { flex: 1, height: StyleSheet.hairlineWidth },
  ruleWords: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600" },
  ruleLabel: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  fill: { flex: 1 },
});

interface ThreadOlderLine {
  readonly words?: string | undefined;
  readonly failed: boolean;
  readonly from?: string | undefined;
  readonly onShown: () => void;
  readonly onRetry: () => void;
}

interface ThreadReplies {
  readonly root: string;
  readonly count: number;
  readonly onPress?: (() => void) | undefined;
}

export interface ThreadAsking {
  readonly messageId: string;
  readonly head: { readonly glyph: Glyph; readonly words: string };
  readonly card: ReactNode;
  readonly media?: readonly RowMedia[] | undefined;
}

interface ThreadHeadLook {
  readonly title: string;
  readonly quoted?: boolean | undefined;
  readonly standing?: string | undefined;
  readonly gone?: string | undefined;
}

function ThreadHead({ title, quoted = false, standing, gone }: ThreadHeadLook) {
  const colors = useColors();
  const muted = { color: colors.TEXT_MUTED };

  return (
    <ReplayPrivate style={styles.head}>
      {gone === undefined ? null : (
        <View style={styles.gone} accessible accessibilityLabel={gone}>
          <NativeGlyph
            glyph={GLYPH.DELETE}
            size={MARK_SIZE.INLINE_GLYPH}
            color={colors.TEXT_MUTED}
          />
          <NativeText style={[styles.standing, muted]}>{gone}</NativeText>
        </View>
      )}
      <NativeText
        accessibilityRole="header"
        numberOfLines={quoted ? QUOTED_LINES : undefined}
        style={[
          quoted ? [styles.quoted, muted] : [styles.title, { color: colors.TEXT }],
          gone === undefined ? undefined : styles.struck,
        ]}
      >
        {title}
      </NativeText>
      {standing === undefined ? null : (
        <NativeText style={[styles.standing, muted]}>{standing}</NativeText>
      )}
    </ReplayPrivate>
  );
}

function RepliesRule({ count, onPress }: Pick<ThreadReplies, "count" | "onPress">) {
  const colors = useColors();
  const words = repliesWords(count);
  const line = <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />;
  const ink = onPress === undefined ? colors.TEXT_MUTED : colors.TEXT;
  const label = <NativeText style={[styles.ruleWords, { color: ink }]}>{words}</NativeText>;

  return (
    <View style={styles.rule}>
      {line}
      {onPress === undefined ? (
        label
      ) : (
        <Press
          onPress={onPress}
          accessibilityRole="link"
          accessibilityLabel={words}
          style={styles.ruleLabel}
        >
          {label}
          <NativeGlyph
            glyph={GLYPH.DISCLOSURE}
            size={MARK_SIZE.SMALL_GLYPH}
            color={colors.TEXT_MUTED}
          />
        </Press>
      )}
      {line}
    </View>
  );
}

function OlderLine({ older }: { readonly older: ThreadOlderLine | undefined }) {
  const colors = useColors();

  if (older?.words === undefined) return null;

  return older.failed ? (
    <RetryLine text={older.words} onRetry={older.onRetry} />
  ) : (
    <NativeText style={[styles.note, { color: colors.TEXT_MUTED }]}>{older.words}</NativeText>
  );
}

function ThreadRowView({
  row,
  column,
  drawing,
  asking,
  replies,
  older,
}: {
  readonly row: ThreadRow;
  readonly column: number;
  readonly drawing: ThreadDrawing;
  readonly asking: ThreadAsking | undefined;
  readonly replies: ThreadReplies | undefined;
  readonly older: ThreadOlderLine | undefined;
}) {
  const room = Math.max(0, column - WORDS_INSET - SPACE.S4);

  switch (row.kind) {
    case THREAD_ITEM.MESSAGE:
      return (
        <View style={styles.item}>
          <ThreadMessageRow
            message={row.message}
            opens={row.opens}
            width={room}
            drawing={drawing}
          />
        </View>
      );
    case THREAD_ITEM.EVENT:
      return (
        <View style={styles.item}>
          <ThreadEventRow event={row.event} />
        </View>
      );
    case THREAD_ITEM.ASK:
      return asking === undefined ? null : (
        <View style={styles.words}>
          <NativeCard>{asking.card}</NativeCard>
        </View>
      );
    case THREAD_ITEM.NEW:
      return (
        <View style={styles.item}>
          <NewRule words={CHAT_NEW_WORDS} />
        </View>
      );
    case THREAD_ITEM.REPLIES:
      return replies === undefined ? null : (
        <RepliesRule count={replies.count} onPress={replies.onPress} />
      );
    case THREAD_ITEM.OLDER:
      return (
        <View style={styles.words}>
          <OlderLine older={older} />
        </View>
      );
  }
}

const NO_MEDIA: readonly RowMedia[] = [];

function threadRowMedia(
  row: ThreadRow,
  drawing: ThreadDrawing,
  asking: ThreadAsking | undefined,
): readonly RowMedia[] {
  if (row.kind === THREAD_ITEM.MESSAGE) return messageMedia(row.message, drawing);

  return row.kind === THREAD_ITEM.ASK ? (asking?.media ?? NO_MEDIA) : NO_MEDIA;
}

function useThreadDrawing({
  repository,
  githubWords,
  onOpenLink,
  pictureSource,
  pictureSize,
  onRetryPicture,
  videoAt,
  workspaceStepOf,
}: ThreadDrawing): ThreadDrawing {
  return useMemo(
    () => ({
      repository,
      githubWords,
      onOpenLink,
      pictureSource,
      pictureSize,
      onRetryPicture,
      videoAt,
      workspaceStepOf,
    }),
    [
      repository,
      githubWords,
      onOpenLink,
      pictureSource,
      pictureSize,
      onRetryPicture,
      videoAt,
      workspaceStepOf,
    ],
  );
}

type ThreadPageProps = ThreadDrawing &
  ThreadHeadLook & {
    readonly messages: readonly ThreadMessage[];
    readonly replies?: ThreadReplies | undefined;
    readonly opening?: readonly ThreadEvent[] | undefined;
    readonly excerpt?: ReactNode | undefined;
    readonly older?: ThreadOlderLine | undefined;
    readonly more?: { readonly words: string; readonly onPress: () => void } | undefined;
    readonly asking?: ThreadAsking | undefined;
    readonly focusMessage?: string | undefined;
    readonly bar?: number | undefined;
    readonly clear?: boolean | undefined;
  };

export function ThreadPage(props: ThreadPageProps) {
  const { messages, replies, opening, excerpt, older, more, asking, focusMessage } = props;
  const { title, quoted, standing, gone, bar, clear = false } = props;
  const colors = useColors();
  const drawing = useThreadDrawing(props);
  const root = replies?.root ?? (older === undefined ? undefined : messages[0]?.id);
  const olderFrom = older?.from;
  const olderShows = older?.words !== undefined;
  const askingId = asking?.messageId;
  const repliesUnder = replies !== undefined && replies.count > 0 ? replies.root : undefined;

  const rows = useMemo(
    () =>
      threadItems({
        opening,
        messages,
        root,
        leads: [olderFrom, focusMessage],
        askingId,
        asksAtEnd: false,
        repliesUnder,
        older: olderShows,
        newFrom: undefined,
      }),
    [opening, messages, root, olderFrom, focusMessage, askingId, repliesUnder, olderShows],
  );

  const [opens] = useState<ThreadOpens>(() =>
    focusMessage !== undefined && messages.some(({ id }) => id === focusMessage)
      ? { key: focusMessage }
      : THREAD_OPENS.END,
  );

  const draw = useCallback(
    (row: ThreadRow, column: number) => (
      <ThreadRowView
        row={row}
        column={column}
        drawing={drawing}
        asking={asking}
        replies={replies}
        older={older}
      />
    ),
    [drawing, asking, replies, older],
  );

  const mediaOf = useCallback(
    (row: ThreadRow) => threadRowMedia(row, drawing, asking),
    [drawing, asking],
  );

  return (
    <ThreadList
      rows={rows}
      draw={draw}
      mediaOf={mediaOf}
      head={
        <>
          <ThreadHead title={title} quoted={quoted} standing={standing} gone={gone} />
          {excerpt === undefined ? null : (
            <ReplayPrivate style={styles.excerpt}>{excerpt}</ReplayPrivate>
          )}
        </>
      }
      foot={
        more === undefined ? undefined : (
          <View style={[styles.words, { paddingTop: PAGE_GAP }]}>
            <Press onPress={more.onPress} accessibilityRole="link" accessibilityLabel={more.words}>
              <NativeText style={[styles.note, { color: colors.TEXT_MUTED }]}>
                {more.words}
              </NativeText>
            </Press>
          </View>
        )
      }
      footRoom={SPACE.S5}
      opens={opens}
      reveal={focusMessage}
      onOlderShown={olderShows ? older.onShown : undefined}
      asking={asking === undefined ? undefined : { messageId: asking.messageId, ...asking.head }}
      bar={bar}
      docked
      clear={clear}
    />
  );
}

type CatchUpCardProps = ThreadDrawing & {
  readonly title?: string | undefined;
  readonly opening?: readonly ThreadEvent[] | undefined;
  readonly messages: readonly ThreadMessage[];
  readonly replies?: Pick<ThreadReplies, "root"> | undefined;
  readonly earlier?: FeedCardEarlier | undefined;
  readonly newFrom?: string | undefined;
  readonly older?: ThreadOlderLine | undefined;
  readonly asking?: ThreadAsking | undefined;
  readonly foot?: ReactNode | undefined;
};

function catchUpOpens(rows: readonly ThreadRow[], newFrom: string | undefined): ThreadOpens {
  if (rows.some(({ key }) => key === THREAD_NEW_KEY)) return { key: THREAD_NEW_KEY };

  return newFrom === undefined ? THREAD_OPENS.END : THREAD_OPENS.START;
}

export function CatchUpCard(props: CatchUpCardProps) {
  const { title, opening, messages, replies, earlier, newFrom, older, asking, foot } = props;
  const colors = useColors();
  const drawing = useThreadDrawing(props);
  const behindFoot = foot === undefined ? 0 : BAR_RADIUS;
  const root = replies?.root ?? (older === undefined ? undefined : messages[0]?.id);
  const olderFrom = older?.from;
  const olderShows = older?.words !== undefined;
  const askingId = asking?.messageId;
  const [openedFrom, setOpenedFrom] = useState<string | undefined>(undefined);
  const lastEarlier = messages[messages.findIndex(({ id }) => id === openedFrom) - 1]?.id;

  const rows = useMemo(
    () =>
      threadItems({
        opening,
        messages,
        root,
        leads: [olderFrom, lastEarlier, openedFrom],
        askingId,
        asksAtEnd: true,
        repliesUnder: undefined,
        older: olderShows,
        newFrom,
      }),
    [opening, messages, root, olderFrom, lastEarlier, openedFrom, askingId, olderShows, newFrom],
  );

  const [openedAt] = useState(() => ({ opens: catchUpOpens(rows, newFrom), newFrom }));
  const landedNew = openedAt.newFrom === undefined ? newFrom : undefined;

  const draw = useCallback(
    (row: ThreadRow, column: number) => (
      <ThreadRowView
        row={row}
        column={column}
        drawing={drawing}
        asking={asking}
        replies={undefined}
        older={older}
      />
    ),
    [drawing, asking, older],
  );

  const mediaOf = useCallback(
    (row: ThreadRow) => threadRowMedia(row, drawing, asking),
    [drawing, asking],
  );

  return (
    <View style={styles.fill}>
      <ThreadList
        rows={rows}
        draw={draw}
        mediaOf={mediaOf}
        head={
          <View style={{ paddingTop: SPACE.S2, gap: PAGE_GAP }}>
            {title === undefined ? null : <ThreadHead title={title} />}
            {hasEarlierReplies(earlier) ? (
              <View style={styles.item}>
                <EarlierRepliesRow
                  earlier={{
                    ...earlier,
                    onOpen: () => {
                      setOpenedFrom(messages[0]?.id);
                      earlier.onOpen();
                    },
                  }}
                />
              </View>
            ) : null}
          </View>
        }
        footRoom={SPACE.S4 + behindFoot}
        opens={openedAt.opens}
        reveal={openedFrom === undefined ? landedNew : lastEarlier}
        onOlderShown={olderShows ? older.onShown : undefined}
        bar={0}
        docked={false}
        clear
        style={{ marginBottom: -behindFoot }}
      />
      {foot === undefined ? null : (
        <InlineHost matchContents={{ vertical: true }}>
          <Group modifiers={[tint(colors.TEXT)]}>{foot}</Group>
        </InlineHost>
      )}
    </View>
  );
}
