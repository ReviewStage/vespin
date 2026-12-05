import { Host, HStack, VStack } from "@expo/ui/swift-ui";
import {
  defaultScrollAnchorForRole,
  frame,
  glassEffect,
  type ModifierConfig,
  onGeometryChange,
  padding,
  scrollDisabled,
} from "@expo/ui/swift-ui/modifiers";
import {
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { DockLatestProvider } from "./dock-latest.js";
import { probe } from "./g09-probe.js";
import { KeyboardDockArea } from "./keyboard-dock.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { clearOf, useColors } from "./tokens/colors.js";
import { BAR_HEIGHT, PRESS_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";

const DOCK_ROOM_UNMEASURED = 72;

const KEPT_ROOMS = new Map<unknown, number>();

const DockRoom = createContext(0);

const DockRoomKnown = createContext(true);

const DockKeyboard = createContext(0);

const DockInset = createContext<number | undefined>(undefined);

const DockMeasure = createContext<((room: number) => void) | undefined>(undefined);

const ABOVE_GAP = SPACE.TIGHT * 2;

export const BAR_RADIUS = BAR_HEIGHT / 2;

export const BAR_EDGE = (BAR_HEIGHT - PRESS_SIZE) / 2;

export const BAR_MARGIN = SPACE.EDGE;

export const BAR_ROW_SPACING = 0;

export const BAR_FOOT_GAP = SPACE.TIGHT;

export const BAR_HEAD_INSET = {
  leading: SPACE.ROW + 2,
  trailing: SPACE.TIGHT + 2,
  top: SPACE.TIGHT + 2,
} as const;

const BACKING_FADE = { ABOVE: SPACE.ROW, INTO: SPACE.TIGHT * 2 } as const;

const HEAD_SHARE = 0.35;

const styles = StyleSheet.create({
  gap: { paddingBottom: SPACE.ROW },
  content: { flexGrow: 1 },
  dock: { flex: 1 },
  docked: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
  backing: {
    position: "absolute",
    left: 0,
    right: 0,
    top: BACKING_FADE.INTO,
    bottom: 0,
  },
  backingFade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -BACKING_FADE.ABOVE,
    height: BACKING_FADE.ABOVE + BACKING_FADE.INTO,
  },
  column: { width: "100%" },
  above: { marginBottom: ABOVE_GAP },
  bar: { marginHorizontal: BAR_MARGIN },
});

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() =>
    Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0,
  );

  useEffect(() => {
    const rising = Keyboard.addListener("keyboardWillShow", (event) =>
      setHeight(event.endCoordinates.height),
    );

    const falling = Keyboard.addListener("keyboardWillHide", () => setHeight(0));

    const stood = Keyboard.addListener("keyboardDidShow", (event) =>
      setHeight(event.endCoordinates.height),
    );

    const gone = Keyboard.addListener("keyboardDidHide", () => setHeight(0));

    return () => {
      rising.remove();
      falling.remove();
      stood.remove();
      gone.remove();
    };
  }, []);

  return height;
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
  const { height: window } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [tall, setTall] = useState(0);
  const share = Math.round(Math.max(0, window - keyboard) * HEAD_SHARE);
  const most = inPlace ? share : Number.POSITIVE_INFINITY;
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

  const onLayout =
    measure === undefined
      ? undefined
      : (event: LayoutChangeEvent) => {
          const { height } = event.nativeEvent.layout;
          probe(`foot${unsized}`, { height, inset });

          if (height > unsized) measure(height + SPACE.ROW);
        };

  return (
    <SafeAreaView
      edges={told ? ["left", "right"] : ["bottom", "left", "right"]}
      style={told ? [styles.gap, { paddingBottom: SPACE.ROW + inset }] : styles.gap}
    >
      <View onLayout={onLayout}>{children}</View>
    </SafeAreaView>
  );
}

export function DockedRow({ children }: { readonly children: ReactNode }) {
  return (
    <DockedFoot unsized={-1}>
      {children === undefined ? null : (
        <Host matchContents={{ vertical: true }} style={styles.content}>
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
  heads = false,
}: {
  readonly children: ReactNode;
  readonly foot?: ReactNode;
  readonly above?: ReactNode;
  readonly head?: ReactNode;
  readonly modifiers?: readonly ModifierConfig[];
  readonly heads?: boolean;
}) {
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
    <Host matchContents={{ vertical: true }} style={[styles.content, styles.bar]}>
      {alone ? (
        row
      ) : (
        <VStack alignment="leading" spacing={SPACE.TIGHT * 2} modifiers={[...modifiers, ...glass]}>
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
    </Host>
  );

  return (
    <DockedFoot unsized={above === undefined ? 0 : ABOVE_GAP}>
      {above === undefined ? null : (
        <Host matchContents={{ vertical: true }} style={[styles.content, styles.above]}>
          {above}
        </Host>
      )}
      {bar}
    </DockedFoot>
  );
}

interface DockProps {
  readonly children: ReactNode;
  readonly bar: ReactNode;
}

function DockBacking() {
  const ground = useColors().GROUND;

  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.backingFade,
          { backgroundImage: `linear-gradient(to bottom, ${clearOf(ground)}, ${ground})` },
        ]}
      />
      <View pointerEvents="none" style={[styles.backing, { backgroundColor: ground }]} />
    </>
  );
}

function DockColumn({
  bar,
  onRoom,
}: {
  readonly bar: ReactNode;
  readonly onRoom: (room: number) => void;
}) {
  const { left, right } = useSafeAreaInsets();

  return (
    <View style={[styles.column, { maxWidth: READING_WIDTH + left + right }]}>
      <DockMeasure value={onRoom}>{bar}</DockMeasure>
    </View>
  );
}

export function GlassDock({ children, bar }: DockProps) {
  const [overlap, setOverlap] = useState(0);
  const [inset, setInset] = useState<number | undefined>(undefined);
  const kind = isValidElement(bar) ? bar.type : undefined;
  const [room, setRoom] = useState(() => KEPT_ROOMS.get(kind));

  const measure = (measured: number) => {
    probe("measure", { measured, kept: KEPT_ROOMS.get(kind) });
    KEPT_ROOMS.set(kind, measured);
    setRoom(measured);
  };

  return (
    <DockLatestProvider>
      <KeyboardDockArea
        style={styles.dock}
        onOverlap={(event) => {
          probe("overlap", event.nativeEvent);
          setOverlap(event.nativeEvent.overlap);
          setInset(event.nativeEvent.inset);
        }}
      >
        <DockKeyboard value={overlap}>
          <DockRoom value={room ?? DOCK_ROOM_UNMEASURED}>
            <DockRoomKnown value={room !== undefined}>{children}</DockRoomKnown>
          </DockRoom>
        </DockKeyboard>
        <View style={styles.docked} collapsable={false}>
          <DockBacking />
          <DockInset value={inset}>
            <DockColumn bar={bar} onRoom={measure} />
          </DockInset>
        </View>
      </KeyboardDockArea>
    </DockLatestProvider>
  );
}

export function useDockRoom(): number {
  return useContext(DockRoom);
}

export function useDockRoomKnown(): boolean {
  return useContext(DockRoomKnown);
}

export function useDockKeyboard(): number {
  return useContext(DockKeyboard);
}
