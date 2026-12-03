// feed-card.tsx -- the Inbox as one feed: each thread the reader is in as one block, headed by its place's mark and name on a tinted band, its root, a fold of its earlier replies, New, its latest replies, and its foot; and the list that scrolls them.

import { Button, Divider, HStack, List, Overlay, Spacer, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  background,
  buttonStyle,
  foregroundStyle,
  frame,
  labelStyle,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  onAppear,
  onDisappear,
  onGeometryChange,
  overlay,
  padding,
  refreshable,
  scrollContentBackground,
} from "@expo/ui/swift-ui/modifiers";
import { standsInView } from "@repo/features/feed-view-dwell";
import { earlierRepliesWords } from "@repo/features/inbox-feed-model";
import { CHAT_NEW_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { type ListScopes, ScopeControl } from "./button.js";
import { FloatingRoomRow } from "./floating-action.js";
import { font } from "./font.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { MessageWashProvider, PictureSetProvider } from "./held-menu.js";
import { holdsPlace, keepsFieldInView, stackScrollEdge } from "./interactions.js";
import { useRowSwipes } from "./list-row.js";
import { AgentTile, FailedMark, TaskStatusMark } from "./marks.js";
import { MetaReasonText } from "./meta-reason.js";
import { NewAbovePill, useListNewAbove } from "./new-above.js";
import { RecycledRow, useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { type MessageReminded, REMINDER_MARK_TONE, ReminderMark } from "./reminder-mark.js";
import type { RowSwipe } from "./row-menu-model.js";
import { InsidePageScroll } from "./scroll.js";
import { Text } from "./text.js";
import {
  EventLine,
  MessageView,
  THREAD_WORDS_INSET,
  type ThreadDrawing,
  type ThreadMessage,
} from "./thread-page.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** What a press on a card's place is heard to do. */
const PLACE_HINT = "Opens where the thread stands";

/** How far a card's band stands its place's words from its top and foot. */
const BAND_INSET = 6;

/** What a press on a card's fold is heard to do. */
const EARLIER_HINT = "Opens the whole thread";

/** Between one block of the feed and the next, over the hairline that parts them. */
const CARD_GAP = SPACE.EDGE;

/** How round a card's reply press stands, as the composer's field. */
const FOOT_RADIUS = 18;

const FOOT_HEIGHT = 36;

/** A card's acts at its head's end, each its glyph alone in the system's plain button, a little under the place's words. */
const _HEAD_ACT = [buttonStyle("borderless"), labelStyle("iconOnly")];

/** What a swipe across a feed's card reveals from either edge, as a list's row reveals its acts: from the trailing edge, such as Resolve, and from the leading, such as Mark as read; the first of each on a full swipe. */
export interface FeedSwipes {
  readonly trailing: readonly RowSwipe[];
  readonly leading: readonly RowSwipe[];
}

/** No swipe from either edge. */
const NO_SWIPES: FeedSwipes = { trailing: [], leading: [] };

/** A row's edges, which a feed's rows draw none of, its cards standing plain on the ground, parted by their own hairline. */
const PLAIN_ROW = [
  listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
  listRowSeparator("hidden"),
  listRowBackground("clear"),
];

/** One card as the feed's row: in the reading column of a wide window, the gap to the next under it, and its swipes. */
function FeedRow({
  swipes,
  children,
}: {
  readonly swipes: FeedSwipes;
  readonly children: ReactNode;
}) {
  const swiped = useRowSwipes(swipes.trailing, swipes.leading);

  return (
    <HStack
      modifiers={[
        ...(swiped === undefined ? [] : [swiped]),
        ...PLAIN_ROW,
        padding({ bottom: CARD_GAP }),
        frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      {children}
    </HStack>
  );
}

/**
 * The feed's list: every card, one under the next, parted by a hairline, in
 * the reading column of a wide window, as a thread's page centers its
 * messages, each card a row of SwiftUI's own plain list so it carries its
 * acts behind a swipe from either edge (`swipesOf`), as a list's rows do;
 * read again on a pull. Note that only the cards near the screen are
 * mounted, React's tree included, each slot reused for another entry as the
 * list scrolls (`List.ForEach`'s recycling), as `RowForEach` mounts a list's
 * rows, because a feed of six hundred threads mounting every card at once
 * blocks the main thread for seconds; a slot keeps its views for the next
 * entry, and what a card's pieces held of the last is let go
 * (`RecycledRow`), so nothing one card held carries over to the next. Where it holds
 * no entry it stands `empty` in their place, so a pull still reads it
 * again. A card landing above a reader scrolled down leaves the card they
 * read where it stood, and "↑ N new" stands over the list's top until they
 * go up (`useListNewAbove`, over the list's own hold, on iOS 27 only); a
 * reader at the top sees it land there. While a card's box holds the
 * keyboard, that card is the one held, and its box stays over the keyboard as
 * the card grows, such as while an `@` stands its list over the field
 * (`keepsFieldInView`).
 * Its pictures are one set the viewer swipes through, every card's
 * together.
 */
export function FeedList<Entry>({
  entries,
  keyOf,
  card,
  swipesOf,
  onRefresh,
  empty,
  narrowing,
  scopes,
}: {
  /** The entries in the order they stand: the same array until they change. */
  readonly entries: readonly Entry[];
  /** Whether the entries are narrowed, as Needs you or Unread narrows them; a turn of it brings in no entry counted as new. */
  readonly narrowing?: boolean | undefined;
  /** The feed's lists as the system's segmented control, standing first under the title so they scroll away with the cards, and over the empty state where no card is; none where the feed offers none. */
  readonly scopes?: ListScopes | undefined;
  /** Each entry's key, unique in the feed. */
  readonly keyOf: (entry: Entry) => string;
  /** Draws one entry's card, its pieces that hold something of their entry letting it go as the slot is handed another (`RecycledRow`); the same function until what it draws from changes, since a new one draws every card again. */
  readonly card: (entry: Entry) => ReactElement;
  /** What a swipe across an entry's card reveals; none where the feed's cards offer no swipe. */
  readonly swipesOf?: ((entry: Entry) => FeedSwipes) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  /** What stands where no card is, such as the feed's empty state; none where cards stand. */
  readonly empty?: ReactNode | undefined;
}) {
  const colors = useColors();
  const keys = useMemo(() => entries.map(keyOf), [entries, keyOf]);
  const narrowed = useMemo(() => [narrowing === true], [narrowing]);
  const landed = useListNewAbove(keys, narrowed, undefined);
  // Note that the list's place is held by its cards' keys only while it draws them, since the empty state stands in their place.
  const shown = empty === undefined || empty === null;

  // Note that a slot handed another entry as the feed scrolls keeps its views, SwiftUI's among them, as Slack's and UIKit's lists reuse a cell, and only what a card's pieces held of the entry they drew is let go (`RecycledRow`).
  const draw = useCallback(
    ({ item }: { readonly item: Entry }) => (
      <RecycledRow value={keyOf(item)}>
        <FeedRow swipes={swipesOf?.(item) ?? NO_SWIPES}>{card(item)}</FeedRow>
      </RecycledRow>
    ),
    [card, swipesOf, keyOf],
  );

  return (
    <PictureSetProvider>
      {/* Note that the pill stands over the list rather than in it, so it moves no card as it comes and goes. */}
      <Overlay alignment="top">
        {/* Note that the feed is its page's own scroll, so the stack's bar follows it, inline bar or large (`inline`): the Activity tab's large title collapses as its cards scroll (STAG-6580), and an iPad's inline title stands over the cards' scroll edge. */}
        {/* Note that the list is drawn anew as the way up to cards landed above is pressed (`useListNewAbove`'s `drawn`), since a `List` takes no scroll of ours and stands at its top as it is drawn. */}
        <List
          key={landed.drawn}
          modifiers={[
            listStyle("plain"),
            scrollContentBackground("hidden"),
            background(colors.GROUND),
            stackScrollEdge({ inline: true }),
            holdsPlace(shown ? { keys, lead: scopes === undefined ? 0 : 1 } : undefined),
            keepsFieldInView(),
            landed.scroll,
            ...(onRefresh === undefined ? [] : [refreshable(onRefresh)]),
          ]}
        >
          {scopes === undefined ? null : (
            <HStack modifiers={[...PLAIN_ROW, padding({ bottom: CARD_GAP })]}>
              <ScopeControl {...scopes} />
            </HStack>
          )}
          {!shown ? (
            <HStack modifiers={PLAIN_ROW}>
              <InsidePageScroll>{empty}</InsidePageScroll>
            </HStack>
          ) : (
            <List.ForEach data={entries} keyExtractor={keyOf}>
              {draw}
            </List.ForEach>
          )}
          {/* Note that the page's foot stands under the last card, and a round floating over the feed leaves its room under that, so the card's Send scrolls clear of it. */}
          <Spacer
            modifiers={[frame({ height: SPACE.PAGE }), ...PLAIN_ROW, accessibilityHidden()]}
          />
          <FloatingRoomRow />
        </List>
        <Overlay.Content>
          <NewAbovePill count={landed.count} onShow={landed.onShow} />
        </Overlay.Content>
      </Overlay>
    </PictureSetProvider>
  );
}

/** What leads a card's place on its band, as a mention of the place leads with it: its task's status ring, or, on no task, the agent's tile, a Manager's face in its place. */
export type FeedPlaceMark =
  | { readonly status: TaskStatus }
  | {
      readonly status?: undefined;
      readonly face?: ManagerFaceValue | undefined;
      readonly harness?: ModelProvider | undefined;
    };

/** A place's mark on a card's band, at a chip's glyph size beside its words. */
function PlaceMark({ mark }: { readonly mark: FeedPlaceMark }) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (mark.status !== undefined) return <TaskStatusMark status={mark.status} />;

  return <AgentTile face={mark.face} harness={mark.harness} size={size} />;
}

/**
 * A card's head: a band across its top, as the panel's card stands its head
 * (#11892), tinted in the attention ink while the card needs the reader
 * (`need` or `reminder`) and in a card's gray otherwise (`CARD`, the
 * panel's well standing on its lifted card), so the head alone says which; on it the place's mark and name, one press that opens it,
 * VoiceOver hearing it as a link, the name semibold while something of it is
 * new; then why it needs the reader in copper (`need`), or a reminder come
 * due said with when it was for (`reminder`), and no acts; and a hairline
 * under it, as the panel's head stands on its card's edge.
 */
function FeedHead({
  place,
  mark,
  onOpenPlace,
  unread,
  need,
  reminder,
}: {
  readonly place: string;
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  readonly unread: boolean;
  /** Why the thread needs the reader ("Asked you", "Mentioned you", "Reminder"); none where it needs nothing. */
  readonly need?: string | undefined;
  /** The reader's reminder come due, where it is why the thread needs them, said in `need`'s place with when it was for. */
  readonly reminder?: MessageReminded | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const asks = need !== undefined || reminder !== undefined;

  return (
    <VStack alignment="leading" spacing={0}>
      <HStack
        spacing={SPACE.ROW}
        modifiers={[
          padding({ horizontal: SPACE.EDGE, vertical: BAND_INSET }),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          // Note that a band that asks nothing stands on a card's fill rather than the panel's well, since the panel's band stands on a lifted card where ours stands on the page's own ground, which the well matches in the dark.
          background(asks ? colors.ATTENTION_TINT : colors.CARD),
        ]}
      >
        <Button
          onPress={onOpenPlace}
          modifiers={[
            buttonStyle("plain"),
            accessibilityElement("combine"),
            accessibilityAddTraits(["isLink"]),
            accessibilityHint(PLACE_HINT),
          ]}
        >
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {mark === undefined ? null : <PlaceMark mark={mark} />}
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE, weight: unread ? "semibold" : "regular" }),
                foregroundStyle(colors.TEXT),
                lineLimit(large ? 3 : 1),
              ]}
            >
              {place}
            </Text>
          </HStack>
        </Button>
        {reminder === undefined ? null : (
          <HStack spacing={GLYPH_GAP.COMPACT}>
            <Text
              modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
            >
              ·
            </Text>
            <ReminderMark
              at={reminder.at}
              tone={REMINDER_MARK_TONE.ATTENTION}
              onRemove={reminder.onRemove}
            />
          </HStack>
        )}
        {need === undefined || reminder !== undefined ? null : (
          <MetaReasonText reason={{ words: need, needsReader: true }} />
        )}
        <Spacer />
      </HStack>
      <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE)]} />
    </VStack>
  );
}

/** A line at the words' column under a message, such as the fold of the earlier replies. */
function WordsLine({ children }: { readonly children: ReactNode }) {
  return (
    <HStack modifiers={[padding({ leading: THREAD_WORDS_INSET, trailing: SPACE.EDGE })]}>
      {children}
      <Spacer />
    </HStack>
  );
}

/**
 * The rule over what is new to the reader, as the panel's chat draws it
 * (`NewMessagesRule`): a hairline in copper across the card, from the
 * writers' faces to its edge, saying New at its end. Note that the line
 * stands in a stack of its own, because SwiftUI draws a `Divider` in a row
 * upright, as a tick, and in a column across.
 */
function NewRule() {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        padding({ horizontal: SPACE.EDGE }),
        accessibilityElement("ignore"),
        accessibilityLabel(CHAT_NEW_WORDS),
      ]}
    >
      <VStack>
        <Divider modifiers={[overlay({ color: colors.ACCENT })]} />
      </VStack>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
          foregroundStyle(colors.ACCENT_TEXT),
        ]}
      >
        {CHAT_NEW_WORDS}
      </Text>
    </HStack>
  );
}

/** The thread a card draws: its root, how many replies stand folded before the latest, those latest, and where New stands among them (`feedCardBody`). */
export type FeedCardThread = {
  /** Its first message; none where only its latest are read, the fold then standing over them. */
  readonly root: ThreadMessage | undefined;
  /** How many replies stand folded; none where some are but how many is not known. */
  readonly earlier: number | undefined;
  readonly replies: readonly ThreadMessage[];
  readonly newAt: number | undefined;
};

/**
 * One thread of the Inbox feed: its place heading it on a band across its
 * top (`FeedHead`), tinted in the attention ink while it needs the reader
 * and a card's gray otherwise, led by the place's mark (its task's status
 * ring, or the Manager's face), its name semibold while something of it is
 * new, which opens the place (the task, or the Manager's chat), then why it
 * needs the reader in copper ("Asked you", "Mentioned you", "Reminder"), as
 * the panel's card says it, and no acts at its head; then its root under its writer, "N earlier
 * replies" at the words' column, which opens the whole thread, New over the
 * first reply new to the reader, and its latest replies, each message drawn
 * as a thread's page draws it (`MessageView`), its writer and its time
 * once a message; and its `foot`, the one slot a card ends in, such as its
 * reply press (`FeedReplyPress`) or its thread's own box (`ComposerInCard`),
 * told whether the card stands on screen, so a box stands live only there
 * (`feedFootOf`). Plain on the ground, as the app's rows stand, its band
 * parting it from the one above.
 */
export function FeedCard({
  place,
  mark,
  onOpenPlace,
  unread,
  need,
  reminder,
  thread,
  onOpenThread,
  foot,
  onInView,
  drawing,
}: {
  /** Where the thread stands: its task's name, or its Manager's. */
  readonly place: string;
  /** What leads the place's name on the band: its task's status ring, or the Manager's face; none for the name alone. */
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  readonly unread: boolean;
  /** Why the thread needs the reader, which its head says after its place in copper, the card standing on the attention wash; none where it needs nothing. */
  readonly need?: string | undefined;
  /** The reader's reminder come due, where it is why the thread needs them, which its head says with when it was for in `need`'s place. */
  readonly reminder?: MessageReminded | undefined;
  readonly thread: FeedCardThread;
  /** Opens the whole thread, as its fold of earlier replies does. */
  readonly onOpenThread: () => void;
  /** What the card ends in, drawn with whether it stands on screen, such as its reply press, or its thread's own box while on screen. */
  readonly foot?: ((onScreen: boolean) => ReactNode) | undefined;
  /** Told whether the card stands in view, half of it at least (`standsInView`), each time that changes, which a feed reads it by as the reader views it; none where nothing reads it so. */
  readonly onInView?: ((inView: boolean) => void) | undefined;
  /** What the messages' words and files are drawn with. */
  readonly drawing: ThreadDrawing;
}) {
  const colors = useColors();
  const { root, earlier, replies, newAt } = thread;
  const viewed = useInViewModifiers(onInView);
  const row = useRecycledRow();

  // Note that a card that needs the reader stands on a faint wash of the attention ink under its band, beside the words its head says, as the panel's feed card does; the band stands off the wash, since its tint over the wash would drop the copper words on it under 4.5:1.
  const body = [
    padding({ top: SPACE.ROW }),
    frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
    ...(need === undefined ? [] : [background(colors.ATTENTION_WASH)]),
  ];

  return (
    <VStack alignment="leading" spacing={0} modifiers={viewed}>
      <FeedHead
        place={place}
        mark={mark}
        onOpenPlace={onOpenPlace}
        unread={unread}
        need={need}
        reminder={reminder}
      />
      {/* Note that a held message on the wash lifts on it, so its card shows no cut of the page's own ground in the wash at rest. */}
      <MessageWashProvider color={need === undefined ? undefined : colors.ATTENTION_WASH}>
        <VStack alignment="leading" spacing={SPACE.ROW} modifiers={body}>
          {root === undefined ? null : <MessageView message={root} head {...drawing} />}
          {(root?.after ?? []).map((event) => (
            <EventLine key={event.key} event={event} />
          ))}
          {earlier === 0 ? null : (
            <WordsLine>
              <Button
                onPress={onOpenThread}
                modifiers={[
                  buttonStyle("plain"),
                  accessibilityAddTraits(["isLink"]),
                  accessibilityHint(EARLIER_HINT),
                ]}
              >
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {earlierRepliesWords(earlier)}
                </Text>
              </Button>
            </WordsLine>
          )}
          {replies.map((reply, at) => (
            <VStack key={reply.id} alignment="leading" spacing={SPACE.ROW}>
              {at === newAt ? <NewRule /> : null}
              <MessageView message={reply} head {...drawing} />
              {(reply.after ?? []).map((event) => (
                <EventLine key={event.key} event={event} />
              ))}
            </VStack>
          ))}
          {/* Note that whether a foot stands on screen is its entry's, heard as SwiftUI shows it, so a slot handed another entry draws its foot anew and hears it appear, rather than keeping the last entry's off-screen stand-in (`RecycledRow`). */}
          {foot === undefined ? null : <CardFoot key={row} foot={foot} />}
        </VStack>
      </MessageWashProvider>
    </VStack>
  );
}

/** The modifiers that tell `onInView` whether a card stands half in view of the window as it moves, and out of it as the list lets it go; none without one. */
function useInViewModifiers(onInView: ((inView: boolean) => void) | undefined) {
  const { height: viewport } = useWindowDimensions();
  // Note that whether a card stands in view is its entry's, so a slot handed another entry starts it unknown (`RecycledRow`).
  const row = useRecycledRow();
  const [inView, setInView] = useRecycledRowState<boolean | undefined>(undefined);
  const heard = useRef(onInView);
  const watched = onInView !== undefined;

  useLayoutEffect(() => {
    heard.current = onInView;
  });

  // Note that the card is told only as whether it stands in view changes, since its geometry moves with every scroll.
  const told = useRef(false);

  useEffect(() => {
    if (inView === undefined) return;
    told.current = inView;
    heard.current?.(inView);
  }, [inView]);

  // Note that a card the list lets go of with its tree, as the list is drawn anew at its top, hears no disappearance of its own, so it says it left view as it goes; and so does the entry a slot drew as the slot is handed another, under that entry's own `onInView`, so a dwell it started never runs on to settle it off screen.
  useEffect(() => {
    const drawn = heard.current;

    return () => {
      if (told.current) drawn?.(false);
      told.current = false;
    };
  }, [row]);

  return useMemo(
    () =>
      watched
        ? [
            onGeometryChange(({ y, height }) => setInView(standsInView(y, height, viewport))),
            onDisappear(() => setInView(false)),
          ]
        : [],
    [watched, viewport],
  );
}

/** A card's foot at the words' column, told whether it stands on screen as the list's lazy stack builds it and lets it go, so what it draws can stand live there alone. */
function CardFoot({ foot }: { readonly foot: (onScreen: boolean) => ReactNode }) {
  const [onScreen, show] = useState(false);

  const modifiers = useMemo(
    () => [
      padding({ leading: THREAD_WORDS_INSET, trailing: SPACE.EDGE }),
      onAppear(() => show(true)),
      onDisappear(() => show(false)),
    ],
    [],
  );

  return <HStack modifiers={modifiers}>{foot(onScreen)}</HStack>;
}

/**
 * A card's reply press, standing where its thread's box would: a field's
 * capsule saying what the box is for, "Reply…", or the open ask that waits
 * on the reader, led by its glyph, which opens the thread with its box:
 * what a card stands off screen, and while its thread's box stands
 * elsewhere.
 */
export function FeedReplyPress({
  words,
  glyph = GLYPH.REPLY,
  asks = false,
  onPress,
}: {
  readonly words: string;
  readonly glyph?: Glyph | undefined;
  /** Whether it stands for an ask waiting on the reader, its glyph in copper as an ask's is. */
  readonly asks?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();

  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: FOOT_HEIGHT, alignment: "leading" }),
        background(
          colors.WELL,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: FOOT_RADIUS }),
        ),
        accessibilityLabel(words),
      ]}
    >
      <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[padding({ horizontal: SPACE.ROW + 2 })]}>
        <GlyphImage
          glyph={glyph}
          textStyle={TYPE_ROLE.ROW_LINE}
          color={asks ? colors.ACCENT : colors.TEXT_MUTED}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(asks ? colors.TEXT : colors.TEXT_MUTED),
            lineLimit(1),
          ]}
        >
          {words}
        </Text>
        <Spacer />
      </HStack>
    </Button>
  );
}

/**
 * What happened to something of the reader's that no thread tells, such as
 * an agent they started that failed: headed by its place's name as a
 * thread's card is, then the failed mark, what happened, and when, the whole
 * line a press that opens it.
 */
export function FeedNotice({
  place,
  mark,
  onOpenPlace,
  words,
  at,
  now,
  onOpen,
  onInView,
}: {
  readonly place: string;
  /** What leads the place's name on the band: its task's status ring, or the agent's tile. */
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  /** What happened, such as "Fix the login flow failed". */
  readonly words: string;
  readonly at: number;
  readonly now?: number | undefined;
  readonly onOpen: () => void;
  /** Told whether the notice stands in view, as a card's is (`FeedCard`'s `onInView`). */
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const colors = useColors();
  const moment = now ?? Date.now();
  const viewed = useInViewModifiers(onInView);

  return (
    <VStack alignment="leading" spacing={SPACE.ROW} modifiers={viewed}>
      <FeedHead place={place} mark={mark} onOpenPlace={onOpenPlace} unread={false} />
      <Button
        onPress={onOpen}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(`${words}, ${sinceHeard(at, moment)}`),
        ]}
      >
        <HStack
          spacing={GLYPH_GAP.COMPACT}
          modifiers={[padding({ horizontal: SPACE.EDGE }), frame({ minHeight: MARK_SIZE.WRITER })]}
        >
          <FailedMark />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT),
              lineLimit(2),
            ]}
          >
            {words}
          </Text>
          <Spacer />
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {sinceText(at, moment)}
          </Text>
        </HStack>
      </Button>
    </VStack>
  );
}
