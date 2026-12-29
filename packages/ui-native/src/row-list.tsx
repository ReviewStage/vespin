import { Group } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { standsInView } from "@repo/features/feed-view-dwell";
import { searchTokens } from "@repo/features/search-tokens";
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaListener, useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import type { ListScopes } from "./button.js";
import { FeedRowsContext, OUT_OF_SIGHT, useFeedSight } from "./feed-rows.js";
import { useDockRoom } from "./glass-bar.js";
import { useHostedPage } from "./hosted-views.js";
import { InlineHost } from "./inline-host.js";
import { keyboardInset } from "./keyboard-inset-model.js";
import { useRowInset } from "./layout-margin.js";
import { type ListFilters, ListScopeRows } from "./list-scopes.js";
import { SectionItemView, useSectionItems } from "./list-section.js";
import { type ListNarrowing, NewAbovePill, SCROLLING, useNewAbove } from "./new-above.js";
import { ReadingSidesContext, readingSides } from "./reading-width.js";
import { RecycledRow } from "./recycled-row.js";
import { ListOpeningProvider } from "./row-host.js";
import { ROW_LIST_ITEM, type RowListItem } from "./row-list-items-model.js";
import {
  InRowListContext,
  RowGroupedContext,
  RowListScrollContext,
  RowOpenContext,
  RowSearchedContext,
  RowSelectedContext,
  RowSidebarPickedContext,
  RowSystemLookContext,
  RowWidthContext,
} from "./row-open.js";
import { InsidePageScroll } from "./scroll.js";
import type { ListSectionProps } from "./section-look.js";
import type { BarMenu } from "./split-view.js";
import { OpenSwipeProvider } from "./swipe-row.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";

const NO_NARROWING: ListNarrowing = [];

const HOLDING_PLACE = { disabled: false } as const;

const AT_TOP = { disabled: true } as const;

const EMPTY_SHARE = 3 / 4;

export const LIST_LOOK = {
  PLAIN: "plain",
  DETAIL: "insetGrouped",
  SIDEBAR: "sidebar",
} as const;

export type ListLook = (typeof LIST_LOOK)[keyof typeof LIST_LOOK];

const NO_GROUND = "transparent";

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  column: { width: "100%", alignSelf: "center" },
  pill: { position: "absolute", left: 0, right: 0, alignItems: "center" },
});

type RowListProps = {
  readonly look: ListLook;
  readonly selected?: string | undefined;
  readonly onSelect?: ((id: string) => void) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly searched?: string | undefined;
  readonly lead?: ReactNode | undefined;
  readonly scopes?: ListScopes | undefined;
  readonly scopesMenu?: BarMenu | undefined;
  readonly narrowing?: ListScopes | undefined;
  readonly filters?: ListFilters | undefined;
  readonly empty?: ReactNode | undefined;
  readonly holdsRows?: boolean | undefined;
  readonly headersPin?: boolean | undefined;
  readonly clear?: boolean | undefined;
  readonly bar?: number | undefined;
  readonly newAbove?:
    | {
        readonly keys: readonly string[];
        readonly narrowing: ListNarrowing;
        readonly shown?: readonly string[] | undefined;
        readonly rising?: readonly string[] | undefined;
      }
    | undefined;
  readonly children: ReactNode;
};

type Item = RowListItem<ListSectionProps>;

function itemKey(item: Item): string {
  return item.key;
}

function itemPool(item: Item): string {
  return item.pool;
}

function useListScroll() {
  return useState(() => {
    const watching = new Set<(scrolled: number) => void>();
    let last = 0;

    return {
      watch: (heard: (scrolled: number) => void) => {
        watching.add(heard);
        heard(last);

        return () => {
          watching.delete(heard);
        };
      },
      tell: (scrolled: number) => {
        last = scrolled;

        for (const heard of watching) heard(scrolled);
      },
    };
  })[0];
}

function useRefresh(onRefresh: (() => Promise<void>) | undefined) {
  const [refreshing, setRefreshing] = useState(false);

  if (onRefresh === undefined) return undefined;

  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void onRefresh().finally(() => setRefreshing(false));
      }}
    />
  );
}

function shownKeyboardTop(): number | undefined {
  const metrics = Keyboard.metrics();

  return !metrics || metrics.height === 0 ? undefined : metrics.screenY;
}

function useKeyboardTop(): number | undefined {
  const [top, setTop] = useState(shownKeyboardTop);

  useEffect(() => {
    const moved = Keyboard.addListener("keyboardWillChangeFrame", ({ endCoordinates }) =>
      setTop(endCoordinates.height === 0 ? undefined : endCoordinates.screenY),
    );

    const gone = Keyboard.addListener("keyboardDidHide", () => setTop(undefined));

    return () => {
      moved.remove();
      gone.remove();
    };
  }, []);

  return top;
}

function EmptyRow({ children }: { readonly children: ReactNode }) {
  const colors = useColors();
  const { height } = useWindowDimensions();

  return (
    <InlineHost style={{ height: height * EMPTY_SHARE }}>
      <Group modifiers={[tint(colors.TEXT)]}>
        <InsidePageScroll>{children}</InsidePageScroll>
      </Group>
    </InlineHost>
  );
}

function RowContexts({
  look,
  selected,
  onSelect,
  searched,
  width,
  children,
}: Pick<RowListProps, "look" | "selected" | "onSelect" | "searched" | "children"> & {
  readonly width: number;
}) {
  const words = useMemo(() => searchTokens(searched ?? ""), [searched]);
  const sidebar = look === LIST_LOOK.SIDEBAR;

  return (
    <InRowListContext value>
      <RowWidthContext value={width}>
        <RowGroupedContext value={look === LIST_LOOK.DETAIL}>
          <RowSystemLookContext value={sidebar}>
            <RowOpenContext value={onSelect}>
              <RowSelectedContext value={sidebar ? undefined : selected}>
                <RowSidebarPickedContext value={sidebar ? selected : undefined}>
                  <RowSearchedContext value={words}>{children}</RowSearchedContext>
                </RowSidebarPickedContext>
              </RowSelectedContext>
            </RowOpenContext>
          </RowSystemLookContext>
        </RowGroupedContext>
      </RowWidthContext>
    </InRowListContext>
  );
}

export function RowList({
  look,
  selected,
  onSelect,
  onRefresh,
  searched,
  lead,
  scopes,
  scopesMenu,
  narrowing,
  filters,
  empty,
  holdsRows = false,
  headersPin = false,
  clear = false,
  bar,
  newAbove,
  children,
}: RowListProps) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const insets = useSafeAreaInsets();
  const hosted = useHostedPage();
  const top = hosted ? 0 : (bar ?? insets.top);
  const dock = useDockRoom();
  const inset = useRowInset();
  const { height: viewport } = useWindowDimensions();
  const [insetAlready, setInsetAlready] = useState(insets.bottom);
  const keyboard = keyboardInset(useKeyboardTop(), viewport, insetAlready);
  const [width, setWidth] = useState(0);
  const list = useRef<FlashListRef<Item>>(null);
  const scroll = useListScroll();
  const refresher = useRefresh(onRefresh);
  const openSwipe = useRef<(() => void) | undefined>(undefined);
  const [placed, setPlaced] = useState(false);
  const { items, onFold } = useSectionItems(children, look === LIST_LOOK.PLAIN);
  const grouped = look === LIST_LOOK.DETAIL;
  const most = READING_WIDTH + (grouped ? inset.margin + inset.margin : 0);
  const column = Math.min(width, most);

  const ground = grouped ? colors.GROUPED : colors.GROUND;
  const seenThrough = clear || look === LIST_LOOK.SIDEBAR;

  const landed = useNewAbove(
    newAbove?.keys,
    newAbove?.narrowing ?? NO_NARROWING,
    newAbove?.shown,
    newAbove?.rising,
  );

  const { heard, away, rest, drawn } = landed;
  const drawnBefore = useRef(drawn);

  useEffect(() => {
    if (drawnBefore.current === drawn) return;
    drawnBefore.current = drawn;
    list.current?.scrollToOffset({ offset: -top, animated: !reduceMotion });
  }, [drawn, reduceMotion, top]);

  const heads = useMemo(
    () =>
      headersPin
        ? items.flatMap((item, at) => (item.kind === ROW_LIST_ITEM.HEAD ? [at] : []))
        : undefined,
    [headersPin, items],
  );

  const keysNow = useRef<readonly string[]>([]);

  useLayoutEffect(() => {
    keysNow.current = items.map(itemKey);
  }, [items]);

  const scrolledTo = useRef(-top);

  const sightOf = useCallback(
    (key: string) => {
      const at = keysNow.current.indexOf(key);
      const layout = at < 0 ? undefined : list.current?.getLayout(at);
      const first = list.current?.getFirstItemOffset();

      if (layout === undefined || first === undefined) return OUT_OF_SIGHT;
      const y = layout.y + first - scrolledTo.current;

      return {
        shown: layout.height > 0 && y < viewport && y + layout.height > 0,
        read: standsInView(y, layout.height, viewport),
      };
    },
    [viewport],
  );

  const { look: lookAround, watch } = useFeedSight(sightOf);

  const feed = useMemo(
    () => ({ column, rest, sight: { watch }, first: () => !placed }),
    [column, rest, watch, placed],
  );

  const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { y } = nativeEvent.contentOffset;
    scrolledTo.current = y;
    scroll.tell(y + top);
    lookAround();

    return y + top;
  };

  const draw = useCallback(
    ({ item, index, target }: ListRenderItemInfo<Item>) => (
      <RecycledRow value={item.key}>
        <View
          style={[
            styles.column,
            { maxWidth: most },
            target === "StickyHeader" ? { backgroundColor: ground } : undefined,
          ]}
        >
          <SectionItemView item={item} leads={index === 0} onFold={onFold} />
        </View>
      </RecycledRow>
    ),
    [onFold, ground, most],
  );

  const holds = holdsRows || (newAbove !== undefined && away);

  return (
    <SafeAreaListener
      style={{ backgroundColor: seenThrough ? NO_GROUND : ground }}
      onChange={({ insets: { bottom } }) => setInsetAlready(bottom)}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {width === 0 ? null : (
        <RowContexts
          look={look}
          selected={selected}
          onSelect={onSelect}
          searched={searched}
          width={grouped ? column - inset.margin - inset.margin : column}
        >
          <ReadingSidesContext value={readingSides(width)}>
            <FeedRowsContext value={feed}>
              <RowListScrollContext value={scroll}>
                <OpenSwipeProvider value={openSwipe}>
                  <ListOpeningProvider value={!placed}>
                    <FlashList
                      ref={list}
                      data={items}
                      keyExtractor={itemKey}
                      getItemType={itemPool}
                      renderItem={draw}
                      stickyHeaderIndices={heads}
                      stickyHeaderConfig={{ offset: top }}
                      ListHeaderComponent={
                        <View style={[styles.column, { maxWidth: most }]}>
                          {lead}
                          <ListScopeRows
                            scopes={scopes}
                            scopesMenu={scopesMenu}
                            narrowing={narrowing}
                            filters={filters}
                          />
                        </View>
                      }
                      ListFooterComponent={
                        empty === undefined || empty === null ? undefined : (
                          <EmptyRow>{empty}</EmptyRow>
                        )
                      }
                      contentContainerStyle={[
                        styles.content,
                        { paddingBottom: dock + (grouped ? SPACE.S5 : 0) },
                      ]}
                      contentInsetAdjustmentBehavior="automatic"
                      maintainVisibleContentPosition={holds ? HOLDING_PLACE : AT_TOP}
                      scrollToOverflowEnabled
                      contentInset={{ bottom: keyboard }}
                      scrollIndicatorInsets={{ bottom: keyboard }}
                      keyboardDismissMode="interactive"
                      keyboardShouldPersistTaps="handled"
                      refreshControl={refresher}
                      scrollEventThrottle={64}
                      onLoad={() => {
                        setPlaced(true);
                        lookAround();
                      }}
                      onContentSizeChange={lookAround}
                      onScroll={scrolled}
                      onScrollBeginDrag={(event) => {
                        openSwipe.current?.();
                        openSwipe.current = undefined;
                        heard(SCROLLING.INTERACTING, scrolled(event));
                      }}
                      onScrollEndDrag={(event) =>
                        heard(
                          (event.nativeEvent.velocity?.y ?? 0) === 0
                            ? SCROLLING.IDLE
                            : SCROLLING.DECELERATING,
                          scrolled(event),
                        )
                      }
                      onMomentumScrollEnd={(event) => heard(SCROLLING.IDLE, scrolled(event))}
                      onScrollToTop={(event) => heard(SCROLLING.IDLE, scrolled(event))}
                    />
                  </ListOpeningProvider>
                </OpenSwipeProvider>
              </RowListScrollContext>
            </FeedRowsContext>
          </ReadingSidesContext>
        </RowContexts>
      )}
      {newAbove === undefined || landed.count === 0 ? null : (
        <View style={[styles.pill, { top }]} pointerEvents="box-none">
          <InlineHost matchContents>
            <NewAbovePill count={landed.count} onShow={landed.onShow} />
          </InlineHost>
        </View>
      )}
    </SafeAreaListener>
  );
}

export function SidebarRule() {
  const colors = useColors();

  return (
    <View
      style={{
        height: LAYOUT_SIZE.SIDEBAR.ROW,
        justifyContent: "center",
        marginHorizontal: LAYOUT_SIZE.SIDEBAR.AGENT_INSET,
      }}
    >
      <View
        style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.CHIP_EDGE_STRONG }}
      />
    </View>
  );
}
