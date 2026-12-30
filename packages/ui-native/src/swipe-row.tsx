import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import {
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { useScaledSize } from "./accessibility.js";
import { MenuButton } from "./menu-button.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { SWIPE_FILL } from "./row-look.js";
import {
  type HeardAct,
  heardActs,
  isSubmenu,
  ROW_ACTION_TONE,
  type RowAction,
  type RowSwipe,
  submenuGroups,
} from "./row-menu-model.js";
import {
  SWIPE_ACTION_WIDTH,
  SWIPE_EDGE,
  type SwipeEdge,
  swipedInFull,
  swipePanes,
  swipeSettlesAt,
  swipeShown,
} from "./swipe-row-model.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { useSystemColors } from "./tokens/swipe-colors.js";
import { ROLE_SIZE } from "./tokens/type.js";

export interface RowSwipes {
  readonly leading: readonly RowSwipe[];
  readonly trailing: readonly RowSwipe[];
}

export const NO_SWIPES: RowSwipes = { leading: [], trailing: [] };

type OpenSwipe = RefObject<(() => void) | undefined>;

const OpenSwipeContext = createContext<OpenSwipe | undefined>(undefined);

export const OpenSwipeProvider = OpenSwipeContext.Provider;

const SwipeActionsContext = createContext<readonly HeardAct[]>([]);

export function useSwipeAccessibility() {
  const swipes = useContext(SwipeActionsContext);

  return useMemo(
    () => ({
      accessibilityActions: swipes.map(({ name }) => ({ name, label: name })),
      onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) =>
        swipes.find(({ name }) => name === nativeEvent.actionName)?.onPress(),
    }),
    [swipes],
  );
}

const LEAST_WORDS_SCALE = 0.5;

const styles = StyleSheet.create({
  pane: { overflow: "hidden" },
  acts: { flexDirection: "row" },
  leading: { justifyContent: "flex-end" },
  act: {
    width: SWIPE_ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.S1,
    paddingHorizontal: SPACE.S1,
  },
  face: { alignItems: "center", gap: SPACE.S1 },
  words: { fontSize: ROLE_SIZE.TIME, fontWeight: "500", textAlign: "center" },
});

function SwipePaneView({
  edge,
  actions,
  width,
  shown,
  onAct,
  onPicked,
}: {
  readonly edge: SwipeEdge;
  readonly actions: readonly RowSwipe[];
  readonly width: number;
  readonly shown: boolean;
  readonly onAct: (action: RowAction) => void;
  readonly onPicked: () => void;
}) {
  const fills = useSystemColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const [first] = actions;
  const fillOf = ({ tone = ROW_ACTION_TONE.NEUTRAL }: RowSwipe) => fills[SWIPE_FILL[tone]];

  if (first === undefined) return null;
  const leading = edge === SWIPE_EDGE.LEADING;
  const placed = leading ? [...actions].reverse() : actions;

  return (
    <View
      accessibilityElementsHidden={!shown}
      style={[styles.pane, { width, backgroundColor: fillOf(first) }]}
    >
      <View style={[StyleSheet.absoluteFill, styles.acts, leading ? styles.leading : undefined]}>
        {placed.map((action) => {
          const ground = { backgroundColor: fillOf(action) };

          const face = (
            <>
              {action.symbol === undefined ? null : (
                <NativeGlyph glyph={action.symbol} size={glyph} color={ON_IDENTITY} />
              )}
              <NativeText
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={LEAST_WORDS_SCALE}
                style={[styles.words, { color: ON_IDENTITY }]}
              >
                {action.label}
              </NativeText>
            </>
          );

          return isSubmenu(action) ? (
            <MenuButton
              key={action.label}
              label={action.label}
              groups={submenuGroups(action)}
              onPicked={onPicked}
              style={[styles.act, ground]}
            >
              <View style={styles.face}>{face}</View>
            </MenuButton>
          ) : (
            <Press
              key={action.label}
              onPress={() => onAct(action)}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={[styles.act, ground]}
            >
              {face}
            </Press>
          );
        })}
      </View>
    </View>
  );
}

export function SwipeRow({
  swipes,
  width,
  children,
}: {
  readonly swipes: RowSwipes;
  readonly width: number;
  readonly children: ReactNode;
}) {
  const row = useRecycledRow();
  const open = useContext(OpenSwipeContext);
  const scroller = useRef<ScrollViewInstance>(null);
  const panes = useMemo(() => swipePanes(swipes, width), [swipes, width]);
  const { rest } = panes;
  const [shown, show] = useRecycledRowState<SwipeEdge | undefined>(undefined);
  const start = useMemo(() => ({ x: rest, y: 0 }), [rest]);
  const heard = useMemo(() => heardActs([swipes.leading, swipes.trailing]), [swipes]);

  const close = useCallback(() => scroller.current?.scrollTo({ x: rest, animated: true }), [rest]);

  useLayoutEffect(() => {
    scroller.current?.scrollTo({ x: rest, animated: false });

    return () => {
      if (open?.current === close) open.current = undefined;
    };
  }, [row, rest, open, close]);

  const act = (action: RowAction) => {
    close();
    action.onPress();
  };

  const onScrollBegin = () => {
    if (open === undefined || open.current === close) return;
    open.current?.();
    open.current = close;
  };

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) =>
    show(swipeShown(panes, nativeEvent.contentOffset.x));

  const onLetGo = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const edge = swipedInFull(panes, nativeEvent.contentOffset.x, width);
    const action = edge === undefined ? undefined : swipes[edge][0];

    if (action !== undefined && !isSubmenu(action)) {
      act(action);

      return;
    }

    const settles = swipeSettlesAt(panes, nativeEvent.contentOffset.x);

    if (settles !== undefined) scroller.current?.scrollTo({ x: settles, animated: true });
  };

  return (
    <ScrollView
      ref={scroller}
      horizontal
      contentOffset={start}
      scrollEnabled={heard.length > 0}
      directionalLockEnabled
      bounces={false}
      decelerationRate="fast"
      snapToOffsets={panes.snaps}
      snapToStart={false}
      snapToEnd={false}
      scrollsToTop={false}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      scrollEventThrottle={16}
      onScrollBeginDrag={onScrollBegin}
      onScroll={onScroll}
      onScrollEndDrag={onLetGo}
    >
      <SwipePaneView
        edge={SWIPE_EDGE.LEADING}
        actions={swipes.leading}
        width={panes.leading.width}
        shown={shown === SWIPE_EDGE.LEADING}
        onAct={act}
        onPicked={close}
      />
      <View style={{ width }}>
        <SwipeActionsContext value={heard}>{children}</SwipeActionsContext>
      </View>
      <SwipePaneView
        edge={SWIPE_EDGE.TRAILING}
        actions={swipes.trailing}
        width={panes.trailing.width}
        shown={shown === SWIPE_EDGE.TRAILING}
        onAct={act}
        onPicked={close}
      />
    </ScrollView>
  );
}
