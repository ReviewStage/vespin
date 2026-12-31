import type { FlashListRef } from "@shopify/flash-list";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { NativeScrollEvent, ScrollViewInstance } from "react-native";
import {
  dockPinsEnd,
  nextIntent,
  openedIntent,
  SCROLL_EVENT,
  SCROLL_INTENT,
  type ScrollEvent,
} from "./transcript-scroll-model.js";

export function scrolledFromEnd({
  contentOffset,
  contentSize,
  layoutMeasurement,
  contentInset,
}: NativeScrollEvent): number {
  return contentSize.height + contentInset.bottom - (contentOffset.y + layoutMeasurement.height);
}

const NO_LEAD = () => 0;

export const PAST_END = Number.MAX_SAFE_INTEGER;

export function useTranscriptScroll<Item>({
  list,
  keys,
  opensAtEnd,
  revealTop,
  topInset = 0,
  leadOf = NO_LEAD,
  restingFoot,
  reduceMotion,
}: {
  readonly list: RefObject<FlashListRef<Item> | null>;
  readonly keys: readonly string[];
  readonly opensAtEnd: boolean;
  readonly revealTop: number;
  readonly topInset?: number | undefined;
  readonly leadOf?: ((key: string) => number) | undefined;
  readonly restingFoot: RefObject<number>;
  readonly reduceMotion: boolean;
}) {
  const intent = useRef(openedIntent(opensAtEnd));
  const [followsEnd, setFollowsEnd] = useState(opensAtEnd);
  const scrolledTo = useRef(0);
  const keysNow = useRef(keys);
  const revealTopNow = useRef(revealTop);

  useEffect(() => {
    revealTopNow.current = revealTop;
  }, [revealTop]);

  const intend = useCallback(
    (event: ScrollEvent) => {
      const followed = intent.current.kind === SCROLL_INTENT.FOLLOW_END;
      intent.current = nextIntent(intent.current, event);
      const follows = intent.current.kind === SCROLL_INTENT.FOLLOW_END;

      if (followed && !follows) list.current?.prepareForLayoutAnimationRender();
      setFollowsEnd(follows);
    },
    [list],
  );

  useEffect(() => {
    keysNow.current = keys;
    intend({ kind: SCROLL_EVENT.ROWS_CHANGED, keys });
  }, [keys, intend]);

  const isFollowingEnd = useCallback(() => intent.current.kind === SCROLL_INTENT.FOLLOW_END, []);

  const holdEnd = useCallback(() => {
    if (!isFollowingEnd()) return;
    // SAFETY: FlashList's native scroll ref is the mounted React Native ScrollView's instance (`CompatScroller` names its component type).
    const scroller = list.current?.getNativeScrollRef() as ScrollViewInstance | null | undefined;

    if (topInset > 0) scroller?.scrollTo({ y: PAST_END, animated: false });
    else scroller?.scrollToEnd({ animated: false });
  }, [list, isFollowingEnd, topInset]);

  const rowTop = useCallback(
    (key: string) => {
      const index = keysNow.current.indexOf(key);
      const layout = index < 0 ? undefined : list.current?.getLayout(index);
      const first = list.current?.getFirstItemOffset();

      return layout === undefined || first === undefined ? undefined : layout.y + first;
    },
    [list],
  );

  const keepRowAt = useCallback(
    (key: string, at: number | undefined) => {
      const top = rowTop(key);

      if (top === undefined || at === undefined) return;
      list.current?.scrollToOffset({ offset: top - at, animated: false });
    },
    [list, rowTop],
  );

  const revealedOffset = useCallback(
    (key: string) => {
      const top = rowTop(key);
      const first = list.current?.getFirstItemOffset();
      const newest = list.current?.getLayout(keysNow.current.length - 1);
      const windowHeight = list.current?.getWindowSize().height;

      if (
        top === undefined ||
        first === undefined ||
        newest === undefined ||
        windowHeight === undefined
      )
        return undefined;
      const rowsEnd = newest.y + first + newest.height - windowHeight;
      const end = rowsEnd + restingFoot.current;
      const underBar = top + leadOf(key) - revealTopNow.current;

      return {
        offset: Math.max(-topInset, Math.min(underBar, end)),
        atEnd: underBar >= end,
        rowsEnd,
      };
    },
    [list, rowTop, leadOf, restingFoot, topInset],
  );

  const keepRevealed = useCallback(
    (key: string) => {
      const revealed = revealedOffset(key);

      if (revealed === undefined) return;
      list.current?.scrollToOffset({ offset: revealed.offset, animated: false });
    },
    [list, revealedOffset],
  );

  const keepPlace = useCallback(() => {
    const now = intent.current;

    switch (now.kind) {
      case SCROLL_INTENT.FOLLOW_END:
        holdEnd();

        return;
      case SCROLL_INTENT.HOLD_ROW:
        keepRowAt(now.key, now.at);

        return;
      case SCROLL_INTENT.REVEAL:
        keepRevealed(now.key);

        return;
      case SCROLL_INTENT.DRAGGED:
      case SCROLL_INTENT.FREE:
        return;
    }
  }, [holdEnd, keepRowAt, keepRevealed]);

  const contentHeight = useRef(0);

  const keepPlaceAsContentMoves = useCallback(
    (height: number, fromEnd: number) => {
      const content = { was: contentHeight.current, now: height };
      const window = list.current?.getWindowSize().height;
      contentHeight.current = height;

      const pinned = window !== undefined && dockPinsEnd(content, { height: window, fromEnd });

      if (isFollowingEnd() && pinned) return;
      keepPlace();
    },
    [list, isFollowingEnd, keepPlace],
  );

  const settleReveal = useCallback(() => {
    const now = intent.current;

    if (now.kind === SCROLL_INTENT.REVEAL && revealedOffset(now.key)?.atEnd === true)
      intend({ kind: SCROLL_EVENT.SETTLED, fromEnd: 0 });
  }, [intend, revealedOffset]);

  const revealRow = useCallback(
    (index: number) => {
      const key = keysNow.current[index];
      const revealed = key === undefined ? undefined : revealedOffset(key);

      if (key === undefined || revealed === undefined) return;
      const viewOffset = leadOf(key) - revealTopNow.current;
      const animated = !reduceMotion;
      const scrollToIndexStopsShort = revealed.offset > revealed.rowsEnd;

      if (scrollToIndexStopsShort)
        list.current?.scrollToOffset({ offset: revealed.offset, animated });
      else void list.current?.scrollToIndex({ index, viewOffset, animated });
    },
    [list, leadOf, revealedOffset, reduceMotion],
  );

  const holdRow = useCallback(
    (key: string, from = scrolledTo.current) => {
      const top = rowTop(key);

      intend({
        kind: SCROLL_EVENT.ROW_HELD,
        key,
        at: top === undefined ? undefined : top - from,
      });
    },
    [intend, rowTop],
  );

  const toLatest = useCallback(() => {
    intend({ kind: SCROLL_EVENT.TO_LATEST });
    const first = list.current?.getFirstItemOffset() ?? 0;
    const newest = list.current?.getLayout(keysNow.current.length - 1);
    const windowHeight = list.current?.getWindowSize().height ?? 0;
    const rowsFit = newest !== undefined && first + newest.y + newest.height < windowHeight;
    const animated = !reduceMotion;

    if (topInset > 0 && rowsFit) list.current?.scrollToOffset({ offset: PAST_END, animated });
    else list.current?.scrollToEnd({ animated });
  }, [intend, list, reduceMotion, topInset]);

  return {
    followsEnd,
    isFollowingEnd,
    scrolledTo,
    intend,
    holdEnd,
    holdRow,
    keepPlace,
    keepPlaceAsContentMoves,
    settleReveal,
    revealRow,
    rowTop,
    toLatest,
  };
}
