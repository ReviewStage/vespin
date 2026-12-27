import type { FlashListRef } from "@shopify/flash-list";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import {
  nextIntent,
  openedIntent,
  SCROLL_EVENT,
  SCROLL_INTENT,
  type ScrollEvent,
} from "./transcript-scroll-model.js";

export function useTranscriptScroll<Item>({
  list,
  keys,
  opensAtEnd,
  revealTop,
  reduceMotion,
}: {
  readonly list: RefObject<FlashListRef<Item> | null>;
  readonly keys: readonly string[];
  readonly opensAtEnd: boolean;
  readonly revealTop: number;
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

  const intend = useCallback((event: ScrollEvent) => {
    intent.current = nextIntent(intent.current, event);
    setFollowsEnd(intent.current.kind === SCROLL_INTENT.FOLLOW_END);
  }, []);

  useEffect(() => {
    keysNow.current = keys;
    intend({ kind: SCROLL_EVENT.ROWS_CHANGED, keys });
  }, [keys, intend]);

  const isFollowingEnd = useCallback(() => intent.current.kind === SCROLL_INTENT.FOLLOW_END, []);

  const holdEnd = useCallback(() => {
    if (!isFollowingEnd()) return;
    // SAFETY: FlashList's native scroll ref is the mounted React Native ScrollView's instance (`CompatScroller` names its component type).
    const scroller = list.current?.getNativeScrollRef() as ScrollViewInstance | null | undefined;

    scroller?.scrollToEnd({ animated: false });
  }, [list, isFollowingEnd]);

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
        keepRowAt(now.key, revealTopNow.current);

        return;
      case SCROLL_INTENT.DRAGGED:
      case SCROLL_INTENT.FREE:
        return;
    }
  }, [holdEnd, keepRowAt]);

  const restsAtEnd = useCallback(
    (key: string, foot: number) => {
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
        return false;

      return top - revealTopNow.current >= newest.y + first + newest.height + foot - windowHeight;
    },
    [list, rowTop],
  );

  const settleReveal = useCallback(
    (foot: number) => {
      const now = intent.current;

      if (now.kind === SCROLL_INTENT.REVEAL && restsAtEnd(now.key, foot))
        intend({ kind: SCROLL_EVENT.SETTLED, fromEnd: 0 });
    },
    [intend, restsAtEnd],
  );

  const revealRow = useCallback(
    (index: number, foot: number) => {
      const key = keysNow.current[index];
      const top = key === undefined ? undefined : rowTop(key);

      if (key === undefined || top === undefined) return;
      const animated = !reduceMotion;
      const scrollToIndexStopsShort = restsAtEnd(key, 0);

      if (restsAtEnd(key, foot)) void list.current?.scrollToEnd({ animated });
      else if (scrollToIndexStopsShort)
        list.current?.scrollToOffset({ offset: top - revealTopNow.current, animated });
      else void list.current?.scrollToIndex({ index, viewOffset: -revealTopNow.current, animated });
    },
    [list, rowTop, restsAtEnd, reduceMotion],
  );

  const holdRow = useCallback(
    (key: string) => {
      const top = rowTop(key);

      intend({
        kind: SCROLL_EVENT.ROW_HELD,
        key,
        at: top === undefined ? undefined : top - scrolledTo.current,
      });
    },
    [intend, rowTop],
  );

  const toLatest = useCallback(() => {
    intend({ kind: SCROLL_EVENT.TO_LATEST });
    list.current?.scrollToEnd({ animated: !reduceMotion });
  }, [intend, list, reduceMotion]);

  return {
    followsEnd,
    isFollowingEnd,
    scrolledTo,
    intend,
    holdEnd,
    holdRow,
    keepPlace,
    settleReveal,
    revealRow,
    rowTop,
    toLatest,
  };
}
