import { Host, HStack, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  animation,
  defaultScrollAnchorForRole,
  frame,
  glassEffect,
  type ModifierConfig,
  onGeometryChange,
  opacity,
  padding,
  scrollDisabled,
} from "@expo/ui/swift-ui/modifiers";
import {
  createContext,
  isValidElement,
  type ReactNode,
  useCallback,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import {
  DOCK_GUEST_GAP,
  DockGuestRoom,
  useDockGuest,
  useDockGuestFoot,
  useDockSeat,
} from "./dock-guest-room.js";
import { DockLatestProvider } from "./dock-latest.js";
import { DockLatestAfloat } from "./dock-latest-afloat.js";
import { DOCK_SPRING } from "./dock-spring.js";
import { type MeasuredDockRoom, resolvedDockRoom } from "./glass-dock-model.js";
import { HostedRoomInset } from "./hosted-views.js";
import { KeyboardDockArea } from "./keyboard-dock.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { useStackSideInset } from "./stack-side-inset.js";
import {
  BAR_LINE_HEIGHT,
  BAR_RADIUS,
  READING_WIDTH,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";

const KEPT_ROOMS = new Map<unknown, number>();

export const DockRoom = createContext(0);

const DockRoomKnown = createContext(true);

const DockKeyboard = createContext(0);

const DockInset = createContext<number | undefined>(undefined);

const DockMeasure = createContext<((room: number) => void) | undefined>(undefined);

export const DockBarMeasure = createContext<((height: number) => void) | undefined>(undefined);

const ABOVE_GAP = SPACE.S2;

export const BAR_EDGE = SPACE_OFF_GRID.S0_5;

export const BAR_MARGIN = SPACE.S4;

export const DECK_BAR_MARGIN = SPACE.S3;

export const BAR_ROW_SPACING = 0;

export const BAR_FOOT_GAP = SPACE.S1;

const BAR_HEAD_INSET = {
  leading: SPACE.S3,
  trailing: SPACE_OFF_GRID.S1_5,
  top: SPACE_OFF_GRID.S1_5,
} as const;

const HEAD_SHARE = 0.35;

const styles = StyleSheet.create({
  gap: { paddingBottom: SPACE_OFF_GRID.S2_5 },
  content: { flexGrow: 1 },
  dock: { flex: 1 },
  docked: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
  column: { width: "100%", alignSelf: "center" },
});

function currentKeyboardHeight(): number {
  return Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0;
}

function useKeyboardHeight(): number {
  const height = useRef(currentKeyboardHeight());

  const subscribe = useCallback((notify: () => void) => {
    const update = (next: number) => {
      if (height.current === next) return;
      height.current = next;
      notify();
    };

    update(currentKeyboardHeight());

    const rising = Keyboard.addListener("keyboardWillShow", (event) =>
      update(event.endCoordinates.height),
    );

    const falling = Keyboard.addListener("keyboardWillHide", () => update(0));

    const stood = Keyboard.addListener("keyboardDidShow", (event) =>
      update(event.endCoordinates.height),
    );

    const gone = Keyboard.addListener("keyboardDidHide", () => update(0));

    return () => {
      rising.remove();
      falling.remove();
      stood.remove();
      gone.remove();
    };
  }, []);

  return useSyncExternalStore(
    subscribe,
    () => height.current,
    () => 0,
  );
}

export const BAR_GLASS: readonly ModifierConfig[] = [
  glassEffect({
    glass: { variant: "regular" },
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
    shape: "roundedRectangle",
    cornerRadius: BAR_RADIUS,
  }),
];

export function BarHead({
  children,
  inPlace = true,
}: {
  readonly children: ReactNode;
  readonly inPlace?: boolean | undefined;
}) {
  const body = (
    <HostedRoomInset inset={BAR_HEAD_INSET.leading}>
      <HostedRoomInset inset={BAR_HEAD_INSET.trailing}>{children}</HostedRoomInset>
    </HostedRoomInset>
  );

  if (!inPlace) {
    return (
      <VStack alignment="leading" modifiers={[padding(BAR_HEAD_INSET)]}>
        {body}
      </VStack>
    );
  }

  return <ScrolledHead>{body}</ScrolledHead>;
}

function ScrolledHead({ children }: { readonly children: ReactNode }) {
  const { height: window } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [tall, setTall] = useState(0);
  const most = Math.round(Math.max(0, window - keyboard) * HEAD_SHARE);
  const scrolls = tall > most;

  return (
    <Scroll
      bar={SCROLL_BAR.APART}
      modifiers={[
        frame({ height: Math.min(tall, most) }),
        scrollDisabled(!scrolls),
        defaultScrollAnchorForRole("bottom", "sizeChanges"),
      ]}
    >
      <VStack
        alignment="leading"
        modifiers={[padding(BAR_HEAD_INSET), onGeometryChange(({ height }) => setTall(height))]}
      >
        {children}
      </VStack>
    </Scroll>
  );
}

const FOOT_EDGES = {
  SIDES: ["left", "right"],
  BOTTOM_SIDES: ["bottom", "left", "right"],
  BOTTOM: ["bottom"],
  NONE: [],
} as const;

function footEdges(told: boolean, sidesInset: boolean) {
  if (sidesInset) return told ? FOOT_EDGES.NONE : FOOT_EDGES.BOTTOM;

  return told ? FOOT_EDGES.SIDES : FOOT_EDGES.BOTTOM_SIDES;
}

function DockedFoot({
  children,
  unsized,
}: {
  readonly children: ReactNode;
  readonly unsized: number;
}) {
  const inset = useContext(DockInset);
  const measure = useContext(DockMeasure);
  const told = inset !== undefined;
  const sidesInset = useStackSideInset();

  const onLayout =
    measure === undefined
      ? undefined
      : (event: LayoutChangeEvent) => {
          const { height } = event.nativeEvent.layout;

          if (height > unsized) measure(height + SPACE_OFF_GRID.S2_5);
        };

  return (
    <SafeAreaView
      edges={footEdges(told, sidesInset)}
      style={told ? [styles.gap, { paddingBottom: SPACE_OFF_GRID.S2_5 + inset }] : styles.gap}
    >
      <View onLayout={onLayout}>{children}</View>
    </SafeAreaView>
  );
}

export function DockedRow({ children }: { readonly children: ReactNode }) {
  return (
    <DockedFoot unsized={-1}>
      {children === undefined ? null : (
        <Host
          matchContents={{ vertical: true }}
          alignment="bottomLeading"
          ignoreSafeArea="all"
          style={styles.content}
        >
          {children}
        </Host>
      )}
    </DockedFoot>
  );
}

export function GlassBar({
  children,
  head,
  foot,
  above,
  modifiers = [],
  motion = [],
  heads = false,
  givesSeat = false,
}: {
  readonly children: ReactNode;
  readonly foot?: ReactNode;
  readonly above?: ReactNode;
  readonly head?: ReactNode;
  readonly modifiers?: readonly ModifierConfig[];
  readonly motion?: readonly ModifierConfig[];
  readonly heads?: boolean;
  readonly givesSeat?: boolean;
}) {
  const measureBar = useContext(DockBarMeasure);
  const still = useReduceMotion();
  useDockSeat(givesSeat);

  const glass = [
    frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
    padding({ all: BAR_EDGE }),
    ...BAR_GLASS,
  ];

  const alone = !heads && head === undefined && foot === undefined;
  const rowModifiers = alone ? [...modifiers, ...glass] : [];

  const row =
    foot === undefined ? (
      <HStack alignment="bottom" spacing={BAR_ROW_SPACING} modifiers={rowModifiers}>
        {children}
      </HStack>
    ) : (
      <VStack alignment="leading" spacing={BAR_ROW_SPACING} modifiers={rowModifiers}>
        {children}
      </VStack>
    );

  const bar = (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[
        padding({ horizontal: BAR_MARGIN }),
        ...(measureBar === undefined ? [] : [onGeometryChange(({ height }) => measureBar(height))]),
        opacity(givesSeat ? 0 : 1),
        accessibilityHidden(givesSeat),
        ...(still ? [] : [animation(DOCK_SPRING, givesSeat)]),
      ]}
    >
      {alone ? (
        row
      ) : (
        <VStack alignment="leading" spacing={SPACE.S2} modifiers={[...modifiers, ...glass]}>
          {head === undefined ? null : <BarHead>{head}</BarHead>}
          {foot === undefined ? (
            row
          ) : (
            <VStack alignment="leading" spacing={BAR_FOOT_GAP}>
              {row}
              {foot}
            </VStack>
          )}
        </VStack>
      )}
    </VStack>
  );

  return (
    <DockedFoot unsized={0}>
      <Host
        matchContents={{ vertical: true }}
        alignment="bottomLeading"
        ignoreSafeArea="all"
        style={styles.content}
      >
        <VStack alignment="leading" spacing={ABOVE_GAP} modifiers={[...motion]}>
          {above ?? null}
          {bar}
        </VStack>
      </Host>
    </DockedFoot>
  );
}

interface DockProps {
  readonly children: ReactNode;
  readonly bar: ReactNode;
}

export function useDockColumn() {
  const { left, right } = useSafeAreaInsets();

  return [styles.column, { maxWidth: READING_WIDTH + left + right }];
}

function DockColumn({
  bar,
  onRoom,
}: {
  readonly bar: ReactNode;
  readonly onRoom: (room: number) => void;
}) {
  return (
    <View style={useDockColumn()}>
      <DockMeasure value={onRoom}>{bar}</DockMeasure>
    </View>
  );
}

export function GlassDock({ children, bar }: DockProps) {
  const [overlap, setOverlap] = useState(0);
  const [inset, setInset] = useState<number | undefined>(undefined);
  const [barHeight, setBarHeight] = useState(0);
  const hasBar = bar !== null && bar !== undefined && bar !== false && bar !== true;
  const kind = isValidElement(bar) ? bar.type : undefined;

  const [measuredRoom, setMeasuredRoom] = useState<MeasuredDockRoom<unknown> | undefined>(
    undefined,
  );

  const column = useDockColumn();
  const guest = useDockGuest();
  const seated = guest?.seated === true;
  const barRoom = resolvedDockRoom(KEPT_ROOMS, measuredRoom, kind, hasBar);
  const guestRoom = guest?.room ?? 0;
  const barStands = barHeight === 0 ? BAR_LINE_HEIGHT : barHeight;
  const seatRoom = seated ? Math.max(0, guestRoom - DOCK_GUEST_GAP - barStands) : 0;
  const overRoom = seated ? 0 : guestRoom;
  const room = barRoom + seatRoom + overRoom;
  useDockGuestFoot(seated ? 0 : barRoom - SPACE_OFF_GRID.S2_5);

  const measure = (measured: number) => {
    KEPT_ROOMS.set(kind, measured);
    setMeasuredRoom((was) =>
      was !== undefined && was.kind === kind && was.room === measured
        ? was
        : { kind, room: measured },
    );
  };

  return (
    <DockLatestProvider>
      <KeyboardDockArea
        style={styles.dock}
        dismissPadding={barHeight === 0 ? 0 : barHeight + SPACE_OFF_GRID.S2_5}
        onOverlap={(event) => {
          setOverlap(event.nativeEvent.overlap);
          setInset(event.nativeEvent.inset);
        }}
      >
        <DockKeyboard value={overlap}>
          <DockRoom value={room}>
            <DockRoomKnown value>{children}</DockRoomKnown>
          </DockRoom>
          <View style={styles.docked} collapsable={false}>
            <DockInset value={inset}>
              <DockBarMeasure value={setBarHeight}>
                {hasBar ? (
                  <DockLatestAfloat column={column} margin={BAR_MARGIN} gap={ABOVE_GAP} />
                ) : null}
                <DockGuestRoom room={overRoom} />
                <DockColumn bar={bar} onRoom={measure} />
                <DockGuestRoom room={seatRoom} />
              </DockBarMeasure>
            </DockInset>
          </View>
        </DockKeyboard>
      </KeyboardDockArea>
    </DockLatestProvider>
  );
}

export function useDockRoom(): number {
  return useContext(DockRoom);
}

export function useClearOfDock() {
  const room = useDockRoom();
  const { bottom } = useSafeAreaInsets();

  return { paddingBottom: room === 0 ? 0 : room + bottom };
}

export function useDockRoomKnown(): boolean {
  return useContext(DockRoomKnown);
}

export function useDockKeyboard(): number {
  return useContext(DockKeyboard);
}
