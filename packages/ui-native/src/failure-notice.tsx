import { Divider, Host, HStack, Image, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityElement,
  accessibilityIdentifier,
  animation,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  offset,
  opacity,
  overlay,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, PanResponder, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilitySize, useReduceMotion } from "./accessibility.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import {
  NO_NOTICE,
  NOTICE_KIND,
  type NoticeAsk,
  noticeAsked,
  noticeBottom,
  noticeCleared,
  noticeGone,
  noticeOnline,
  noticeWithdrawn,
  type ShownNotice,
} from "./failure-notice-model.js";
import { font } from "./font.js";
import { BAR_GLASS, useKeyboardHeight } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import {
  NoticeFloorContext,
  NoticeScreenFocus,
  useNoticeFloorState,
  useNoticeTabs,
} from "./notice-floor.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const UNDO = "Undo";

const STANDS_FOR = {
  WORDS: 4_000,
  WITH_PRESS: 6_000,
  SCREEN_READER: 10_000,
} as const;

const ARRIVAL = LAYOUT_SIZE.NOTICE_RISE;

const SLIDE_MS = 500;

const PILL_INSET = SPACE.S2;

const SWIPE_AWAY = 24;

const NOTICE_SYMBOL = {
  [NOTICE_KIND.REFUSED]: GLYPH.FAILED,
  [NOTICE_KIND.OFFLINE]: GLYPH.OFFLINE,
  [NOTICE_KIND.DONE]: GLYPH.RESOLVED,
} as const satisfies Record<ShownNotice["kind"], Glyph>;

const styles = StyleSheet.create({
  edge: { position: "absolute", left: 0, right: 0 },
  lane: { paddingHorizontal: SPACE.S4, alignItems: "center" },
  banner: { width: "100%", maxWidth: LAYOUT_SIZE.NOTICE_WIDTH },
  layer: { flex: 1 },
});

export interface FailureNotices {
  readonly say: (asked: NoticeAsk) => () => void;
  readonly online: () => void;
  readonly clear: () => void;
  readonly pressedColumn: () => string | undefined;
}

const Notices = createContext<FailureNotices | undefined>(undefined);

interface NoticeStage {
  readonly shown: ShownNotice | undefined;
  readonly top: string | undefined;
  readonly gone: (serial: number) => void;
  readonly enter: (layer: string) => () => void;
  readonly columns: ReadonlySet<string>;
  readonly standColumn: (column: string) => () => void;
  readonly pressIn: (column: string) => void;
}

const Stage = createContext<NoticeStage | undefined>(undefined);

const Held = createContext(false);

export function useFailureNotices(): FailureNotices {
  const notices = useContext(Notices);

  if (notices === undefined) throw new Error("A screen asked for a notice outside its provider.");

  return notices;
}

function noticePress(
  notice: ShownNotice,
): { readonly label: string; readonly identifier: string; readonly act: () => void } | undefined {
  if (notice.retry !== undefined) {
    return { label: TRY_AGAIN_WORDS, identifier: "failure-notice-retry", act: notice.retry };
  }

  return notice.undo === undefined
    ? undefined
    : { label: UNDO, identifier: "failure-notice-undo", act: notice.undo };
}

function NoticeBody({
  notice,
  arrived,
  onPress,
}: {
  readonly notice: ShownNotice;
  readonly arrived: boolean;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const accessibilitySize = useAccessibilitySize();
  const reduceMotion = useReduceMotion();
  const refused = notice.kind === NOTICE_KIND.REFUSED;
  const ink = refused ? colors.ATTENTION : colors.TEXT_MUTED;
  const press = noticePress(notice);

  return (
    <Host matchContents={{ vertical: true }} alignment="center" style={styles.banner}>
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          frame({ minHeight: PRESS_SIZE }),
          padding({ horizontal: SPACE.S4, vertical: PILL_INSET }),
          ...BAR_GLASS,
          accessibilityElement("contain"),
          accessibilityIdentifier("failure-notice"),
          offset({ y: arrived || reduceMotion ? 0 : ARRIVAL }),
          opacity(arrived ? 1 : 0),
          animation(Animation.default, arrived),
        ]}
      >
        <Image {...glyphImage(NOTICE_SYMBOL[notice.kind])} size={MARK_SIZE.GLYPH} color={ink} />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT),
            ...(accessibilitySize ? [] : [lineLimit(2)]),
            layoutPriority(1),
          ]}
        >
          {notice.words}
        </Text>
        {press === undefined ? null : (
          <>
            <Divider
              modifiers={[
                frame({ height: MARK_SIZE.GLYPH }),
                overlay({ color: colors.CHIP_EDGE_STRONG }),
              ]}
            />
            <SwiftUIButton
              onPress={onPress}
              modifiers={[
                buttonStyle("borderless"),
                tint(colors.ACCENT_TEXT),
                fixedSize(),
                padding({ vertical: -PILL_INSET }),
                accessibilityIdentifier(press.identifier),
              ]}
            >
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
                  foregroundStyle(colors.ACCENT_TEXT),
                  frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
                  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
                ]}
              >
                {press.label}
              </Text>
            </SwiftUIButton>
          </>
        )}
      </HStack>
    </Host>
  );
}

function NoticeBanner({
  notice,
  onGone,
  dock,
  tabs,
}: {
  readonly notice: ShownNotice | undefined;
  readonly onGone: (serial: number) => void;
  readonly dock: number;
  readonly tabs: number;
}) {
  const { bottom: windowBottom, left, right } = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const held = useContext(Held);
  const [drawn, setDrawn] = useState<ShownNotice | undefined>(notice);
  const [arrived, setArrived] = useState(false);
  const [leaving, setLeaving] = useState<number | undefined>(undefined);

  const bottom = noticeBottom({
    windowBottom,
    keyboard,
    tabs,
    dock,
    gap: dock > 0 ? SPACE.S2 : SPACE.S3,
  });

  const leave = useCallback((serial: number) => {
    setArrived(false);
    setLeaving(serial);
  }, []);

  useEffect(() => {
    if (leaving === undefined) return;

    const fell = setTimeout(() => onGone(leaving), SLIDE_MS);

    return () => clearTimeout(fell);
  }, [leaving, onGone]);

  useEffect(() => {
    setLeaving(undefined);

    if (notice === undefined) {
      setArrived(false);
      const fell = setTimeout(() => setDrawn(undefined), SLIDE_MS);

      return () => clearTimeout(fell);
    }

    setDrawn(notice);
    setArrived(false);
    AccessibilityInfo.announceForAccessibility(notice.words);
    let live = true;
    let stay: ReturnType<typeof setTimeout> | undefined;

    const arrive = (reading: boolean) => {
      if (!live) return;

      const stands = reading
        ? STANDS_FOR.SCREEN_READER
        : noticePress(notice) === undefined
          ? STANDS_FOR.WORDS
          : STANDS_FOR.WITH_PRESS;

      setArrived(true);

      if (!held) stay = setTimeout(() => leave(notice.serial), SLIDE_MS + stands);
    };

    AccessibilityInfo.isScreenReaderEnabled().then(arrive, () => arrive(false));

    return () => {
      live = false;
      clearTimeout(stay);
    };
  }, [notice, leave, held]);

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
        onPanResponderRelease: (_, { dy }) => {
          if (dy > SWIPE_AWAY && drawn !== undefined) leave(drawn.serial);
        },
      }),
    [drawn, leave],
  );

  if (drawn === undefined) return null;

  const press = () => {
    leave(drawn.serial);
    buzz(BUZZ.SELECTION);
    noticePress(drawn)?.act();
  };

  return (
    <View pointerEvents="box-none" style={[styles.edge, { bottom, left, right }]}>
      <View
        style={styles.lane}
        pointerEvents="box-none"
        accessibilityLiveRegion="polite"
        {...swipe.panHandlers}
      >
        <NoticeBody notice={drawn} arrived={arrived} onPress={press} />
      </View>
    </View>
  );
}

export function FailureNoticeProvider({
  children,
  held = false,
}: {
  readonly children: ReactNode;
  readonly held?: boolean;
}) {
  const [state, setState] = useState(NO_NOTICE);
  const [layers, setLayers] = useState<readonly string[]>([]);
  const [columns, setColumns] = useState<ReadonlySet<string>>(new Set());
  const pressed = useRef<string | undefined>(undefined);
  const { floor, dock, tabs } = useNoticeFloorState();

  const notices = useMemo<FailureNotices>(
    () => ({
      say: (asked) => {
        const placed = { ...asked, column: "column" in asked ? asked.column : pressed.current };
        setState((was) => noticeAsked(was, placed));

        return () => setState((was) => noticeWithdrawn(was, placed));
      },
      online: () => setState(noticeOnline),
      clear: () => setState(noticeCleared),
      pressedColumn: () => pressed.current,
    }),
    [],
  );

  const gone = useCallback((serial: number) => setState((was) => noticeGone(was, serial)), []);

  const enter = useCallback((layer: string) => {
    setLayers((were) => [...were, layer]);

    return () => setLayers((were) => were.filter((was) => was !== layer));
  }, []);

  const standColumn = useCallback((column: string) => {
    setColumns((were) => new Set([...were, column]));

    return () => {
      if (pressed.current === column) pressed.current = undefined;
      setColumns((were) => new Set([...were].filter((was) => was !== column)));
    };
  }, []);

  const pressIn = useCallback((column: string) => {
    pressed.current = column;
  }, []);

  const top = layers.at(-1);
  const { shown } = state;
  const columnStands = shown?.column !== undefined && columns.has(shown.column);

  const stage = useMemo<NoticeStage>(
    () => ({ shown, top, gone, enter, columns, standColumn, pressIn }),
    [shown, top, gone, enter, columns, standColumn, pressIn],
  );

  return (
    <Notices value={notices}>
      <Held value={held}>
        <Stage value={stage}>
          <NoticeFloorContext value={floor}>
            {children}
            <NoticeBanner
              notice={top === undefined && !columnStands ? shown : undefined}
              onGone={gone}
              dock={dock}
              tabs={tabs}
            />
          </NoticeFloorContext>
        </Stage>
      </Held>
    </Notices>
  );
}

export function FailureNoticeLayer({
  children,
  inFront,
}: {
  readonly children: ReactNode;
  readonly inFront: boolean;
}) {
  const stage = useContext(Stage);
  const layer = useId();
  const { floor, dock, tabs } = useNoticeFloorState();

  if (stage === undefined) throw new Error("A sheet drew a notice layer outside its provider.");

  const { enter, top, shown, gone } = stage;

  useEffect(() => (inFront ? enter(layer) : undefined), [enter, layer, inFront]);

  return (
    <NoticeFloorContext value={floor}>
      <View style={styles.layer}>
        {children}
        <NoticeBanner
          notice={top === layer ? shown : undefined}
          onGone={gone}
          dock={dock}
          tabs={tabs}
        />
      </View>
    </NoticeFloorContext>
  );
}

export function FailureNoticeColumn({ children }: { readonly children: ReactNode }) {
  const stage = useContext(Stage);
  const column = useId();
  const { floor, dock, tabs } = useNoticeFloorState();

  if (stage === undefined) throw new Error("A column drew a notice place outside its provider.");

  const { standColumn, pressIn, top, shown, gone, columns } = stage;
  const [wide, setWide] = useState(false);

  useEffect(() => (wide ? standColumn(column) : undefined), [wide, standColumn, column]);

  return (
    <NoticeFloorContext value={floor}>
      <View
        style={styles.layer}
        onTouchStart={() => pressIn(column)}
        onLayout={(event) => setWide(event.nativeEvent.layout.width > 0)}
      >
        {children}
        <NoticeBanner
          notice={
            top === undefined && shown?.column === column && columns.has(column) ? shown : undefined
          }
          onGone={gone}
          dock={dock}
          tabs={tabs}
        />
      </View>
    </NoticeFloorContext>
  );
}

export function FailureNoticeScreen({
  inFront,
  tabsShown,
  children,
}: {
  readonly inFront: boolean;
  readonly tabsShown: boolean;
  readonly children: ReactNode;
}) {
  useNoticeTabs(inFront, tabsShown ? LAYOUT_SIZE.NOTICE_TAB_BAR : 0);

  return <NoticeScreenFocus inFront={inFront}>{children}</NoticeScreenFocus>;
}
