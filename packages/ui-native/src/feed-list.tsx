import { Group } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { PRODUCT_SCROLL_LIST } from "@repo/features/analytics";
import { standsInView } from "@repo/features/feed-view-dwell";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type HostInstance,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion, useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import {
  feedPlaceHeld,
  feedReturn,
  feedRowsDrawn,
  offsetClearOfKeyboard,
} from "./feed-card-model.js";
import { FeedRowsContext, OUT_OF_SIGHT, useFeedSight } from "./feed-rows.js";
import { type FieldRow, FieldRowContext } from "./field-row.js";
import { useDockRoom } from "./glass-bar.js";
import { GLYPH } from "./glyph.js";
import { PictureSetProvider } from "./held-menu.js";
import { InlineHost } from "./inline-host.js";
import { ListOpeningProvider } from "./island.js";
import { useRowInset } from "./layout-margin.js";
import { NativeButton } from "./native-button.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeProblemLine } from "./native-row-marks.js";
import { NativeText } from "./native-text.js";
import {
  type ListNarrowing,
  type ListNewAbove,
  NewAbovePill,
  SCROLLING,
  sameNarrowing,
  useNewAbove,
} from "./new-above.js";
import { useServiceReached } from "./offline-read-model.js";
import { Press } from "./press.js";
import { RecycledRow } from "./recycled-row.js";
import { FOLD_HEARD, FOLD_HINT, FOLD_TURN } from "./row-look.js";
import { InsidePageScroll } from "./scroll.js";
import { scrollBegan } from "./scroll-watch.js";
import type { SectionFold } from "./section-look.js";
import { NO_SWIPES, OpenSwipeProvider, type RowSwipes, SwipeRow } from "./swipe-row.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, READING_WIDTH, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const CARD_GAP = SPACE.S4;

const FIRST_SCREEN_CARD_HEIGHT = 400;

const styles = StyleSheet.create({
  list: { flex: 1 },
  column: { width: "100%", maxWidth: READING_WIDTH, alignSelf: "center" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.REGULAR,
    paddingVertical: SPACE_OFF_GRID.S2_5,
  },
  headWords: { flexShrink: 1, fontSize: ROLE_SIZE.TIME, fontWeight: "500" },
  chevron: { marginLeft: "auto" },
  count: { fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"] },
  quiet: {
    fontSize: ROLE_SIZE.ROW_LINE,
    paddingHorizontal: SPACE.S4,
    paddingBottom: CARD_GAP,
  },
  failed: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.S2,
    paddingHorizontal: SPACE.S4,
    paddingBottom: CARD_GAP,
  },
  empty: { flex: 1 },
  pill: { position: "absolute", left: 0, right: 0, alignItems: "center" },
});

export interface FeedReadFailure {
  readonly label: string;
  readonly act: string;
  readonly onPress: () => void;
}

function FeedFailed({ failure }: { readonly failure: FeedReadFailure }) {
  return (
    <View style={[styles.column, styles.failed]}>
      <NativeProblemLine text={failure.label} />
      <NativeButton
        label={failure.act}
        look={BUTTON_LOOK.BORDERED}
        size={BUTTON_SIZE.SMALL}
        onPress={failure.onPress}
      />
    </View>
  );
}

export interface FeedListSection<Entry> {
  readonly key: string;
  readonly title?: string | undefined;
  readonly count?: number | undefined;
  readonly entries: readonly Entry[];
  readonly quiet?: string | undefined;
  readonly fold?: SectionFold | undefined;
}

const FEED_ROW = {
  HEAD: "head",
  ENTRY: "entry",
} as const;

type FeedRowOf<Entry> =
  | {
      readonly kind: typeof FEED_ROW.HEAD;
      readonly key: string;
      readonly section: FeedListSection<Entry>;
    }
  | { readonly kind: typeof FEED_ROW.ENTRY; readonly key: string; readonly entry: Entry };

function feedRowKey(row: { readonly key: string }): string {
  return row.key;
}

function feedRowKind<Entry>(row: FeedRowOf<Entry>): string {
  return row.kind;
}

function entryKeys<Entry>(rows: readonly FeedRowOf<Entry>[]): readonly string[] {
  return rows.flatMap((row) => (row.kind === FEED_ROW.ENTRY ? [row.key] : []));
}

function feedRows<Entry>(
  sections: readonly FeedListSection<Entry>[],
  keyOf: (entry: Entry) => string,
): readonly FeedRowOf<Entry>[] {
  return sections.flatMap((section) => [
    ...(section.title === undefined
      ? []
      : [{ kind: FEED_ROW.HEAD, key: section.key, section } as const]),
    ...(section.fold?.folded === true ? [] : section.entries).map(
      (entry) => ({ kind: FEED_ROW.ENTRY, key: keyOf(entry), entry }) as const,
    ),
  ]);
}

interface HeldField {
  readonly key: string;
  readonly scope: string | undefined;
}

function heldAfter(
  was: HeldField | undefined,
  held: HeldField,
  holds: boolean,
): HeldField | undefined {
  if (holds) return was?.key === held.key ? was : held;

  return was?.key === held.key ? undefined : was;
}

function useFeedRowsDrawn<Row extends { readonly key: string }>(
  latest: readonly Row[],
  narrowing: ListNarrowing,
  { motion, drawn: shown }: Pick<ListNewAbove, "motion" | "drawn">,
  holding: string | undefined,
): readonly Row[] {
  const moving = useSyncExternalStore(motion.onMove, motion.moving);

  const [held, setHeld] = useState({ rows: latest, latest, moving, narrowing, shown, holding });

  if (
    held.latest === latest &&
    held.moving === moving &&
    held.narrowing === narrowing &&
    held.shown === shown &&
    held.holding === holding
  ) {
    return held.rows;
  }

  const rows = feedRowsDrawn({
    drawn: held.rows,
    latest,
    moving,
    released: held.shown !== shown || !sameNarrowing(held.narrowing, narrowing),
    holding,
  });

  setHeld({ rows, latest, moving, narrowing, shown, holding });

  return rows;
}

function FeedSectionHead<Entry>({ section }: { readonly section: FeedListSection<Entry> }) {
  const colors = useColors();
  const inset = useRowInset();
  const chevron = useScaledSize(MARK_SIZE.FOLD);
  const { title = "", fold } = section;
  const count = section.count === 0 ? undefined : section.count;
  const quiet = section.entries.length === 0 ? section.quiet : undefined;
  const muted = { color: colors.TEXT_MUTED };
  const place = { paddingLeft: inset.lead, paddingRight: inset.margin };
  const heard = count === undefined ? title : `${title}, ${count}`;

  const words = (
    <>
      <NativeText style={[styles.headWords, muted]}>{title}</NativeText>
      {count === undefined ? null : (
        <NativeText style={[styles.count, muted]}>{String(count)}</NativeText>
      )}
    </>
  );

  return (
    <View style={styles.column}>
      {fold === undefined ? (
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={heard}
          style={[styles.head, place]}
        >
          {words}
        </View>
      ) : (
        <Press
          onPress={() => fold.onFold(!fold.folded)}
          accessibilityRole="header"
          accessibilityLabel={heard}
          accessibilityValue={{ text: fold.folded ? FOLD_HEARD.SHUT : FOLD_HEARD.OPEN }}
          accessibilityHint={FOLD_HINT}
          style={[styles.head, place]}
        >
          {words}
          <View
            style={[
              styles.chevron,
              {
                transform: [{ rotate: `${fold.folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN}deg` }],
              },
            ]}
          >
            <NativeGlyph glyph={GLYPH.UNFOLDED} size={chevron} color={colors.TEXT_MUTED} />
          </View>
        </Press>
      )}
      {quiet === undefined ? null : <NativeText style={[styles.quiet, muted]}>{quiet}</NativeText>}
    </View>
  );
}

function useRowHeldAboveKeyboard(
  holding: string | undefined,
  place: (key: string) => { readonly top: number; readonly bottom: number } | undefined,
  view: () => { readonly offset: number; readonly height: number } | undefined,
  scrollTo: (offset: number) => void,
  leaves: (room: number) => void,
  returns: () => void,
  gone: () => void,
) {
  const box = useRef<HostInstance>(null);
  const listBottom = useRef<number | undefined>(undefined);
  const keyboard = useRef(0);
  const { height: windowHeight } = useWindowDimensions();

  const onLayout = useCallback(
    () =>
      box.current?.measureInWindow((_x, y, _width, height) => {
        listBottom.current = y + height;
      }),
    [],
  );

  const room = useCallback(
    () => keyboard.current - (windowHeight - (listBottom.current ?? windowHeight)),
    [windowHeight],
  );

  const clear = useCallback(() => {
    const row = holding === undefined ? undefined : place(holding);
    const at = view();

    if (row === undefined || at === undefined) return;
    const offset = offsetClearOfKeyboard({ row, ...at, keyboard: room(), gap: SPACE.S2 });

    if (offset !== undefined) scrollTo(offset);
  }, [holding, place, view, scrollTo, room]);

  useEffect(() => {
    clear();

    const shown = Keyboard.addListener("keyboardWillShow", ({ endCoordinates }) => {
      keyboard.current = endCoordinates.height;
      leaves(Math.max(0, room()));
      clear();
    });

    const hidden = Keyboard.addListener("keyboardWillHide", () => {
      keyboard.current = 0;
      returns();
    });

    const left = Keyboard.addListener("keyboardDidHide", gone);

    return () => {
      shown.remove();
      hidden.remove();
      left.remove();
    };
  }, [clear, room, leaves, returns, gone]);

  return { box, onLayout, clear };
}

export function FeedList<Entry>({
  sections,
  keyOf,
  card,
  swipesOf,
  onRefresh,
  empty,
  failure,
  onAtEnd,
  scope,
  bar,
  testId,
}: {
  readonly sections: readonly FeedListSection<Entry>[];
  readonly failure?: FeedReadFailure | undefined;
  readonly keyOf: (entry: Entry) => string;
  readonly card: (entry: Entry) => ReactElement;
  readonly swipesOf?: ((entry: Entry) => RowSwipes) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly empty?: ReactNode | undefined;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
  readonly scope?: string | undefined;
  readonly bar?: number | undefined;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const dock = useDockRoom();
  const top = bar ?? insets.top;
  const { height: viewport } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const list = useRef<FlashListRef<FeedRowOf<Entry>>>(null);
  const listed = useMemo(() => feedRows(sections, keyOf), [sections, keyOf]);
  const [holding, setHolding] = useState<HeldField | undefined>(undefined);
  const lettingGo = holding !== undefined && holding.scope !== scope ? holding.key : undefined;

  const fieldRows = useMemo(() => {
    const held = new Map<string, FieldRow>();

    return {
      held,
      of: (key: string): FieldRow => {
        const kept = held.get(key);

        if (kept !== undefined) return kept;

        const row = {
          heard: (focused: boolean) => setHolding((was) => heldAfter(was, { key, scope }, focused)),
          letGo: key === lettingGo,
        };

        held.set(key, row);

        return row;
      },
    };
  }, [scope, lettingGo]);

  const listedKeys = useMemo(() => entryKeys(listed), [listed]);

  const folds: ListNarrowing = useMemo(
    () => sections.map((section) => section.fold?.folded),
    [sections],
  );

  const landed = useNewAbove(listedKeys, folds, undefined);
  const { heard, away, rest } = landed;
  const drawnRows = useFeedRowsDrawn(listed, folds, landed, holding?.key);
  const holds = holding !== undefined && drawnRows.some((row) => row.key === holding.key);
  const shown = empty === undefined || empty === null || holds;
  const rows = useMemo(() => (shown ? drawnRows : []), [shown, drawnRows]);
  const rowKeys = useMemo(() => rows.map(feedRowKey), [rows]);

  useEffect(() => {
    const drawnKeys = new Set(rowKeys);

    for (const key of fieldRows.held.keys()) if (!drawnKeys.has(key)) fieldRows.held.delete(key);
  }, [rowKeys, fieldRows]);

  const keysNow = useRef(rowKeys);

  useLayoutEffect(() => {
    keysNow.current = rowKeys;
  }, [rowKeys]);

  const scrolledTo = useRef(-top);
  const listHeight = useRef(0);

  const placeOf = useCallback((key: string) => {
    const layout = list.current?.getLayout(keysNow.current.indexOf(key));
    const first = list.current?.getFirstItemOffset();

    if (layout === undefined || first === undefined) return undefined;

    return { top: layout.y + first, bottom: layout.y + first + layout.height };
  }, []);

  const sightOf = useCallback(
    (key: string) => {
      const place = keysNow.current.includes(key) ? placeOf(key) : undefined;

      if (place === undefined) return OUT_OF_SIGHT;
      const y = place.top - scrolledTo.current;
      const height = place.bottom - place.top;

      return {
        shown: height > 0 && y < listHeight.current && y + height > 0,
        read: standsInView(y, height, listHeight.current),
      };
    },
    [placeOf],
  );

  const { look, watch } = useFeedSight(sightOf);
  const [atEnd, setAtEnd] = useState(false);

  const lookAround = useCallback(() => {
    look();
    const last = keysNow.current.at(-1);
    setAtEnd(last === undefined || sightOf(last).shown);
  }, [look, sightOf]);

  useEffect(() => {
    if (!atEnd || onAtEnd === undefined) return undefined;

    return () => onAtEnd(false);
  }, [atEnd, onAtEnd]);

  useEffect(() => {
    if (atEnd) onAtEnd?.(true);
  }, [atEnd, onAtEnd, rows]);

  const view = useCallback(() => {
    const height = list.current?.getWindowSize().height;

    return height === undefined ? undefined : { offset: scrolledTo.current, height };
  }, []);

  const scrollTo = useCallback(
    (offset: number) => list.current?.scrollToOffset({ offset, animated: !reduceMotion }),
    [reduceMotion],
  );

  const contentHeight = useRef(0);
  const [back] = useState(feedReturn);
  const [room, setRoom] = useState(0);
  const roomHeld = useMemo(() => ({ bottom: room }), [room]);

  const letRoomGo = useCallback((done: boolean) => {
    if (done) setRoom(0);
  }, []);

  const reach = useCallback(() => {
    const at = view();

    return at === undefined
      ? undefined
      : { ...at, content: contentHeight.current, top, bottom: insets.bottom };
  }, [view, top, insets.bottom]);

  const backAtEnd = useCallback(() => {
    const at = reach();
    const end = at === undefined ? undefined : back.begin(at);

    if (end === undefined) setRoom(0);
    else scrollTo(end);
  }, [reach, back, scrollTo]);

  const leaveEnd = useCallback(
    (keyboard: number) => {
      back.over();
      setRoom(keyboard);
    },
    [back],
  );

  const keyboardGone = useCallback(
    () => letRoomGo(back.keyboardGone(scrolledTo.current)),
    [back, letRoomGo],
  );

  const field = useRowHeldAboveKeyboard(
    holding?.key,
    placeOf,
    view,
    scrollTo,
    leaveEnd,
    backAtEnd,
    keyboardGone,
  );

  const { drawn } = landed;
  const drawnBefore = useRef(drawn);

  useEffect(() => {
    if (drawnBefore.current === drawn) return;
    drawnBefore.current = drawn;
    letRoomGo(back.over());
    const fromTop = scrolledTo.current + top;

    if (!reduceMotion && Math.abs(fromTop) >= 1) heard(SCROLLING.ANIMATING, fromTop);
    scrollTo(-top);
  }, [drawn, back, letRoomGo, heard, reduceMotion, scrollTo, top]);

  const openSwipe = useRef<(() => void) | undefined>(undefined);

  const hear = (
    phase: Parameters<typeof heard>[0],
    { nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    scrolledTo.current = nativeEvent.contentOffset.y;

    if (phase === SCROLLING.IDLE) letRoomGo(back.rested(nativeEvent.contentOffset.y));
    else if (phase === SCROLLING.INTERACTING) letRoomGo(back.over());

    heard(phase, nativeEvent.contentOffset.y + top);
    lookAround();
  };

  const onContentSize = (_width: number, height: number) => {
    contentHeight.current = height;
    const at = reach();
    const end = at === undefined ? undefined : back.resized(at);

    if (end !== undefined) scrollTo(end);
    lookAround();
    field.clear();
  };

  const [placed, setPlaced] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = () => {
    if (onRefresh === undefined) return;
    setRefreshing(true);
    void onRefresh().finally(() => setRefreshing(false));
  };

  const firstRows = Math.ceil(viewport / FIRST_SCREEN_CARD_HEIGHT);
  const column = Math.min(width, READING_WIDTH);

  const feed = useMemo(
    () => ({
      column,
      rest,
      sight: { watch },
      first: (key: string) => !placed && keysNow.current.indexOf(key) < firstRows,
    }),
    [column, rest, watch, placed, firstRows],
  );

  const reached = useServiceReached();
  const failed = reached ? failure : undefined;

  const draw = useCallback(
    ({ item: row }: { readonly item: FeedRowOf<Entry> }) =>
      row.kind === FEED_ROW.HEAD ? (
        <FeedSectionHead section={row.section} />
      ) : (
        <RecycledRow value={row.key}>
          <FieldRowContext value={fieldRows.of(row.key)}>
            <SwipeRow swipes={swipesOf?.(row.entry) ?? NO_SWIPES} width={width}>
              {card(row.entry)}
            </SwipeRow>
          </FieldRowContext>
        </RecycledRow>
      ),
    [card, swipesOf, fieldRows, width],
  );

  return (
    <PictureSetProvider>
      <View
        ref={field.box}
        style={[styles.list, { backgroundColor: colors.GROUND }]}
        onLayout={({ nativeEvent }) => {
          setWidth(nativeEvent.layout.width);
          listHeight.current = nativeEvent.layout.height;
          lookAround();
          field.onLayout();
        }}
      >
        {width === 0 ? null : (
          <FeedRowsContext value={feed}>
            <OpenSwipeProvider value={openSwipe}>
              <ListOpeningProvider value={!placed}>
                <FlashList
                  ref={list}
                  data={rows}
                  keyExtractor={feedRowKey}
                  getItemType={feedRowKind}
                  renderItem={draw}
                  ListHeaderComponent={
                    failed === undefined ? undefined : <FeedFailed failure={failed} />
                  }
                  ListEmptyComponent={
                    shown ? undefined : (
                      <InlineHost style={styles.empty}>
                        <Group modifiers={[tint(colors.TEXT)]}>
                          <InsidePageScroll>{empty}</InsidePageScroll>
                        </Group>
                      </InlineHost>
                    )
                  }
                  contentContainerStyle={{
                    minHeight: shown ? undefined : viewport - top - insets.bottom,
                    paddingBottom: SPACE.S5 + dock,
                  }}
                  contentInsetAdjustmentBehavior="automatic"
                  {...feedPlaceHeld(away || holds)}
                  scrollToOverflowEnabled
                  automaticallyAdjustKeyboardInsets
                  contentInset={roomHeld}
                  scrollIndicatorInsets={roomHeld}
                  keyboardDismissMode="interactive"
                  keyboardShouldPersistTaps="always"
                  refreshControl={
                    onRefresh === undefined ? undefined : (
                      <RefreshControl refreshing={refreshing} onRefresh={refresh} />
                    )
                  }
                  scrollEventThrottle={64}
                  onLoad={() => {
                    setPlaced(true);
                    lookAround();
                  }}
                  onScroll={({ nativeEvent }) => {
                    scrolledTo.current = nativeEvent.contentOffset.y;
                    lookAround();
                  }}
                  onScrollBeginDrag={(event) => {
                    scrollBegan(PRODUCT_SCROLL_LIST.FEED, event);
                    openSwipe.current?.();
                    openSwipe.current = undefined;
                    hear(SCROLLING.INTERACTING, event);
                  }}
                  onScrollEndDrag={(event) =>
                    hear(
                      (event.nativeEvent.velocity?.y ?? 0) === 0
                        ? SCROLLING.IDLE
                        : SCROLLING.DECELERATING,
                      event,
                    )
                  }
                  onMomentumScrollEnd={(event) => hear(SCROLLING.IDLE, event)}
                  onScrollToTop={(event) => hear(SCROLLING.IDLE, event)}
                  onContentSizeChange={onContentSize}
                  testID={testId}
                />
              </ListOpeningProvider>
            </OpenSwipeProvider>
          </FeedRowsContext>
        )}
        {landed.count === 0 ? null : (
          <View style={[styles.pill, { top }]} pointerEvents="box-none">
            <InlineHost matchContents>
              <NewAbovePill count={landed.count} onShow={landed.onShow} />
            </InlineHost>
          </View>
        )}
      </View>
    </PictureSetProvider>
  );
}
