import { PRODUCT_SCROLL_LIST } from "@repo/features/analytics";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type HostInstance,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import {
  ASK_SEEN_REACH,
  type DockAsk,
  LATEST_REACH,
  useDockSent,
  useLandedBelow,
  useOfferAsk,
  useOfferLatest,
} from "./dock-latest.js";
import { useDockKeyboard, useDockRoom } from "./glass-bar.js";
import { ThreadPicturesProvider, usePictureOrigin } from "./held-menu.js";
import { KeyboardDockScroll } from "./keyboard-dock.js";
import { readingSides } from "./reading-width.js";
import { RecycledRow } from "./recycled-row.js";
import { scrollBegan } from "./scroll-watch.js";
import { useStackSideInset } from "./stack-side-inset.js";
import {
  THREAD_ASK_KEY,
  THREAD_ITEM,
  THREAD_OLDER_KEY,
  type ThreadItem,
} from "./thread-items-model.js";
import { listedPictures, type RowMedia } from "./thread-media-model.js";
import { messageOrigin, type ThreadEvent, type ThreadMessage } from "./thread-message.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { PAST_END, scrolledFromEnd, useTranscriptScroll } from "./transcript-scroll.js";
import {
  dockedInset,
  offsetShowing,
  rowBelowView,
  rowInView,
  SCROLL_EVENT,
} from "./transcript-scroll-model.js";
import { TypedFieldContext, type TypedFieldHolder } from "./typed-field.js";

const CONTENT_EDGE = SPACE.S3;

const FOLLOWING_END = {
  autoscrollToBottomThreshold: 0.1,
  animateAutoScrollToBottom: false,
} as const;

const DOCK_HOLDS_END = { disabled: true } as const;

const HOLDING_PLACE = { disabled: false } as const;

const SIDE_EDGES = ["left", "right"] as const;

const NO_EDGES = [] as const;

const NO_ARRIVALS = 0;

export const THREAD_OPENS = { END: "end", START: "start" } as const;

export type ThreadOpens =
  | (typeof THREAD_OPENS)[keyof typeof THREAD_OPENS]
  | { readonly key: string };

export type ThreadRow = ThreadItem<ThreadMessage, ThreadEvent>;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  unplaced: { opacity: 0 },
});

function rowKey(row: ThreadRow): string {
  return row.key;
}

function rowKind(row: ThreadRow): string {
  return row.kind;
}

function useTypedFieldHeld({
  scrolledTo,
  isFollowingEnd,
  holdRow,
  endHold,
  scrollTo,
  top,
  foot,
}: {
  readonly scrolledTo: RefObject<number>;
  readonly isFollowingEnd: () => boolean;
  readonly holdRow: (key: string, scrolledTo?: number) => void;
  readonly endHold: (key: string) => void;
  readonly scrollTo: (offset: number) => void;
  readonly top: number;
  readonly foot: number;
}) {
  const box = useRef<HostInstance>(null);
  const field = useRef<HostInstance>(null);
  const keyboard = useRef(0);
  const holds = useRef(false);
  const { height: windowHeight } = useWindowDimensions();

  const show = useCallback(() => {
    const typing = field.current;

    if (typing === null || keyboard.current === 0) return;

    box.current?.measureInWindow((_boxX, boxTop, _boxWidth, boxHeight) =>
      typing.measureInWindow((_x, y, _width, height) => {
        const offset = offsetShowing(
          { top: y, bottom: y + height },
          {
            top: boxTop + top,
            bottom: Math.min(boxTop + boxHeight, windowHeight - keyboard.current) - foot,
          },
          scrolledTo.current,
          SPACE.S2,
          -top,
        );

        if (offset === undefined) return;

        if (holds.current) holdRow(THREAD_ASK_KEY, offset);
        scrollTo(offset);
      }),
    );
  }, [foot, holdRow, scrollTo, scrolledTo, top, windowHeight]);

  useEffect(() => {
    show();

    const shown = Keyboard.addListener("keyboardWillShow", ({ endCoordinates }) => {
      keyboard.current = endCoordinates.height;
      show();
    });

    const hidden = Keyboard.addListener("keyboardWillHide", () => {
      keyboard.current = 0;

      if (holds.current) endHold(THREAD_ASK_KEY);
      holds.current = false;
    });

    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [show, endHold]);

  const holder = useMemo((): TypedFieldHolder => {
    const hold = () => {
      if (!isFollowingEnd()) return;
      holds.current = true;
      holdRow(THREAD_ASK_KEY);
    };

    return {
      onPressIn: hold,
      onFocus: (typing) => {
        hold();
        field.current = typing;
        show();
      },
      onBlur: () => {
        field.current = null;
      },
    };
  }, [holdRow, isFollowingEnd, show]);

  return { box, holder, show };
}

export function ThreadList({
  rows,
  draw,
  mediaOf,
  head,
  foot,
  footRoom,
  opens,
  reveal,
  onOlderShown,
  asking,
  bar,
  docked,
  clear = false,
  style,
}: {
  readonly rows: readonly ThreadRow[];
  readonly draw: (row: ThreadRow, column: number) => ReactElement;
  readonly mediaOf: (row: ThreadRow) => readonly RowMedia[];
  readonly head: ReactElement;
  readonly foot?: ReactElement | undefined;
  readonly footRoom: number;
  readonly opens: ThreadOpens;
  readonly reveal?: string | undefined;
  readonly onOlderShown?: (() => void) | undefined;
  readonly asking?: (Pick<DockAsk, "glyph" | "words"> & { readonly messageId: string }) | undefined;
  readonly bar?: number | undefined;
  readonly docked: boolean;
  readonly clear?: boolean | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const sidesInset = useStackSideInset();
  const { bottom } = useSafeAreaInsets();
  const list = useRef<FlashListRef<ThreadRow>>(null);
  const [width, setWidth] = useState(0);
  const sides = readingSides(width);
  const column = width - sides * 2;
  const keys = useMemo(() => rows.map(rowKey), [rows]);
  const keysNow = useRef(keys);

  useLayoutEffect(() => {
    keysNow.current = keys;
  }, [keys]);

  const [opened] = useState(() => ({
    end: opens === THREAD_OPENS.END,
    at: opens === THREAD_OPENS.END || opens === THREAD_OPENS.START ? undefined : opens.key,
  }));

  const openedAt = opened.at === undefined ? -1 : keys.indexOf(opened.at);
  const rowsNow = useRef(rows);

  useLayoutEffect(() => {
    rowsNow.current = rows;
  }, [rows]);

  const leadOf = useCallback(
    (key: string) => rowsNow.current.find((row) => row.key === key)?.gap ?? 0,
    [],
  );

  const topInset = bar ?? 0;
  const revealTop = topInset + CONTENT_EDGE;
  const [openedOffset] = useState(() => ({ x: 0, y: -topInset }));
  const restingFoot = useRef<number>(footRoom);

  const scroll = useTranscriptScroll({
    list,
    keys,
    opensAtEnd: opened.end,
    revealTop,
    topInset,
    leadOf,
    restingFoot,
    reduceMotion,
  });

  const { followsEnd, isFollowingEnd, scrolledTo, intend, holdRow, rowTop, toLatest } = scroll;
  const { holdEnd, keepPlace, revealRow, settleReveal } = scroll;
  const [placed, setPlaced] = useState(false);
  const [away, setAway] = useState(false);
  const [askShown, setAskShown] = useState(true);
  const keyboard = useDockKeyboard();
  const dock = useDockRoom();
  const covered = Math.max(0, bottom - keyboard) + dock;

  const insetNow =
    docked && bar !== undefined
      ? dockedInset(topInset, { dock, safeArea: bottom, keyboard })
      : { top: topInset, bottom: 0 };

  const [inset, setInset] = useState(insetNow);

  if (inset.top !== topInset) setInset(insetNow);

  const coveredNow = useRef(covered);

  useEffect(() => {
    coveredNow.current = covered;

    if (!away) restingFoot.current = covered + footRoom;
  }, [covered, footRoom, away]);

  const boundsOf = useCallback(
    (key: string) => {
      const index = keysNow.current.indexOf(key);
      const layout = index < 0 ? undefined : list.current?.getLayout(index);
      const last = list.current?.getLayout(keysNow.current.length - 1);
      const top = rowTop(key);
      const window = list.current?.getWindowSize().height;

      if (layout === undefined || last === undefined || top === undefined || window === undefined)
        return undefined;

      return {
        key,
        index,
        top,
        height: layout.height,
        bottom: top + layout.height,
        end: top - layout.y + last.y + last.height,
        window,
      };
    },
    [rowTop],
  );

  const inView = useCallback(
    (key: string, reach: number) => {
      const bounds = boundsOf(key);

      return (
        bounds !== undefined &&
        rowInView(
          bounds,
          { height: bounds.window, foot: coveredNow.current },
          isFollowingEnd() ? undefined : scrolledTo.current,
          reach,
        )
      );
    },
    [boundsOf, isFollowingEnd, scrolledTo],
  );

  const fromEnd = useRef(0);

  const lookAway = useCallback(() => {
    const newest = rowsNow.current.findLast(({ kind }) => kind === THREAD_ITEM.MESSAGE);
    const bounds = newest === undefined ? undefined : boundsOf(newest.key);

    const below =
      bounds !== undefined &&
      rowBelowView(
        { top: bounds.top + leadOf(bounds.key) },
        { height: bounds.window, foot: coveredNow.current },
        scrolledTo.current,
      );

    setAway(fromEnd.current > LATEST_REACH || (below && !isFollowingEnd()));
  }, [boundsOf, leadOf, isFollowingEnd, scrolledTo]);

  const endHold = useCallback(
    (key: string) => intend({ kind: SCROLL_EVENT.HOLD_ENDED, key }),
    [intend],
  );

  const scrollTo = useCallback(
    (offset: number) => list.current?.scrollToOffset({ offset, animated: !reduceMotion }),
    [reduceMotion],
  );

  const typed = useTypedFieldHeld({
    scrolledTo,
    isFollowingEnd,
    holdRow,
    endHold,
    scrollTo,
    top: topInset,
    foot: docked ? dock : 0,
  });

  const olderNow = useRef(onOlderShown);
  const olderTold = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    olderNow.current = onOlderShown;
  }, [onOlderShown]);

  const settled = placed || rows.length === 0;

  useEffect(() => {
    if (settled) keepPlace();
  }, [settled, keepPlace]);

  const look = useCallback(() => {
    lookAway();
    setAskShown(
      !keysNow.current.includes(THREAD_ASK_KEY) || inView(THREAD_ASK_KEY, ASK_SEEN_REACH),
    );

    const older = inView(THREAD_OLDER_KEY, 0) ? olderNow.current : undefined;

    if (olderTold.current === older) return;
    olderTold.current = older;
    older?.();
  }, [inView, lookAway]);

  useEffect(() => {
    if (placed) look();
  }, [placed, look, rows, onOlderShown]);

  const holdUnderOlder = useCallback(() => {
    if (isFollowingEnd() || !inView(THREAD_OLDER_KEY, 0)) return;
    const under = keysNow.current[keysNow.current.indexOf(THREAD_OLDER_KEY) + 1];

    if (under !== undefined) holdRow(under);
  }, [isFollowingEnd, inView, holdRow]);

  const messageKeys = useMemo(
    () => rows.flatMap((row) => (row.kind === THREAD_ITEM.MESSAGE ? [row.key] : [])),
    [rows],
  );

  const landed = useLandedBelow(messageKeys, away);
  const offerLatest = useOfferLatest();

  useEffect(() => {
    if (offerLatest === undefined || !away) return undefined;
    offerLatest({ onPress: toLatest, count: landed });

    return () => offerLatest(undefined);
  }, [offerLatest, away, toLatest, landed]);

  const sent = useDockSent();
  const sentBefore = useRef(sent);

  useEffect(() => {
    if (sentBefore.current === sent) return;
    sentBefore.current = sent;
    toLatest();
  }, [sent, toLatest]);

  const offerAsk = useOfferAsk();
  const askedBy = asking?.messageId;
  const askGlyph = asking?.glyph;
  const askWords = asking?.words;

  useEffect(() => {
    if (offerAsk === undefined || askShown) return undefined;

    if (askedBy === undefined || askGlyph === undefined || askWords === undefined) return undefined;

    offerAsk({
      glyph: askGlyph,
      words: askWords,
      onPress: () => {
        const ask = boundsOf(THREAD_ASK_KEY);
        const message = boundsOf(askedBy);

        if (ask === undefined) return;
        const room = ask.window - coveredNow.current - revealTop;
        const whole = message !== undefined && ask.bottom - message.top <= room;
        const to = whole ? message : ask;
        const key = whole ? askedBy : THREAD_ASK_KEY;
        intend({ kind: SCROLL_EVENT.ROW_HELD, key, at: undefined });
        revealRow(to.index);
      },
    });

    return () => offerAsk(undefined);
  }, [offerAsk, askShown, askedBy, askGlyph, askWords, boundsOf, intend, revealRow, revealTop]);

  const revealed = useRef<string | undefined>(undefined);
  const revealing = reveal !== undefined && keys.includes(reveal) ? reveal : undefined;
  const ready = width > 0;

  useEffect(() => {
    if (!ready || revealing === undefined || revealed.current === revealing) return undefined;
    revealed.current = revealing;
    const index = keysNow.current.indexOf(revealing);

    intend({
      kind: SCROLL_EVENT.ROW_REVEALED,
      key: revealing,
      beforeNewest: index < keysNow.current.length - 1,
      wholeAtEnd: false,
    });

    if (revealing === opened.at) return undefined;
    const frame = requestAnimationFrame(() => revealRow(index));

    return () => cancelAnimationFrame(frame);
  }, [ready, revealing, opened, intend, revealRow]);

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolledTo.current = nativeEvent.contentOffset.y;
    fromEnd.current = scrolledFromEnd(nativeEvent);
    look();
  };

  const onSettled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    intend({ kind: SCROLL_EVENT.SETTLED, fromEnd: scrolledFromEnd(nativeEvent) });
    holdUnderOlder();
  };

  const onDragEnd = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const coasting = (nativeEvent.velocity?.y ?? 0) !== 0;
    intend({
      kind: SCROLL_EVENT.READER_LET_GO,
      fromEnd: scrolledFromEnd(nativeEvent),
      coasting,
    });

    if (!coasting) holdUnderOlder();
  };

  const onLoad = () => {
    keepPlace();
    settleReveal();
    setPlaced(true);
  };

  const renderItem = useCallback(
    ({ item }: { readonly item: ThreadRow }) => (
      <RecycledRow value={item.key}>
        <View style={{ paddingTop: item.gap }}>{draw(item, column)}</View>
      </RecycledRow>
    ),
    [draw, column],
  );

  const origin = usePictureOrigin();

  const pictureRows = useCallback(
    () =>
      rows.map((row) => ({
        key: row.key,
        media: () =>
          listedPictures(
            mediaOf(row),
            row.kind === THREAD_ITEM.MESSAGE ? messageOrigin(row.message) : origin,
          ),
      })),
    [rows, mediaOf, origin],
  );

  const drawn = ready ? (
    <FlashList
      ref={list}
      style={placed || rows.length === 0 ? undefined : styles.unplaced}
      data={rows}
      keyExtractor={rowKey}
      getItemType={rowKind}
      renderItem={renderItem}
      ListHeaderComponent={head}
      ListFooterComponent={foot}
      contentContainerStyle={{
        paddingLeft: sides,
        paddingRight: sides,
        paddingTop: SPACE.S1,
        paddingBottom: footRoom,
      }}
      contentInset={inset}
      contentOffset={openedOffset}
      contentInsetAdjustmentBehavior={bar === undefined ? "automatic" : "never"}
      initialScrollIndex={
        rows.length === 0
          ? undefined
          : openedAt >= 0
            ? openedAt
            : opened.end
              ? rows.length - 1
              : undefined
      }
      initialScrollIndexParams={{
        viewOffset: openedAt >= 0 ? (rows[openedAt]?.gap ?? 0) - revealTop : PAST_END,
      }}
      maintainVisibleContentPosition={
        followsEnd ? (docked ? DOCK_HOLDS_END : FOLLOWING_END) : HOLDING_PLACE
      }
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={64}
      onScroll={onScroll}
      onScrollBeginDrag={(event) => {
        scrollBegan(PRODUCT_SCROLL_LIST.THREAD, event);
        intend({ kind: SCROLL_EVENT.READER_DRAGGED });
      }}
      onScrollEndDrag={onDragEnd}
      onMomentumScrollEnd={onSettled}
      onContentSizeChange={() => {
        keepPlace();
        look();
      }}
      onLoad={onLoad}
    />
  ) : null;

  return (
    <ThreadPicturesProvider rows={pictureRows}>
      <TypedFieldContext value={typed.holder}>
        <SafeAreaView
          edges={docked && !sidesInset ? SIDE_EDGES : NO_EDGES}
          style={[styles.fill, clear ? undefined : { backgroundColor: colors.GROUND }, style]}
        >
          <View
            ref={typed.box}
            style={styles.fill}
            onLayout={({ nativeEvent }) => {
              setWidth(nativeEvent.layout.width);
              holdEnd();
              typed.show();
            }}
          >
            {docked ? (
              <KeyboardDockScroll follows={followsEnd} arrivals={NO_ARRIVALS} style={styles.fill}>
                {drawn}
              </KeyboardDockScroll>
            ) : (
              drawn
            )}
          </View>
        </SafeAreaView>
      </TypedFieldContext>
    </ThreadPicturesProvider>
  );
}
