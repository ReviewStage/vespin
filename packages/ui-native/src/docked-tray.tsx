import {
  Divider,
  Host,
  HStack,
  Image,
  Rectangle,
  Button as SwiftUIButton,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  background,
  buttonStyle,
  clipped,
  fixedSize,
  foregroundStyle,
  frame,
  lineLimit,
  onGeometryChange,
  padding,
  scrollDisabled,
  scrollDismissesKeyboard,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { createContext, type ReactNode, useContext, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScaledSize } from "./accessibility.js";
import { useDockGuestFoot } from "./dock-guest-room.js";
import { trayBodyContentWidth, trayBodyMaxHeight, trayColumnWidth } from "./docked-tray-model.js";
import { font } from "./font.js";
import { DockBarMeasure, useClearOfDock, useDockRoom } from "./glass-bar.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { PictureSetProvider } from "./held-menu.js";
import { HostedRoom, HostedViews } from "./hosted-views.js";
import { KeyboardDockArea } from "./keyboard-dock.js";
import { AgentTile } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const TOGGLE_TEST_ID = "page-ask-tray-toggle";

const BODY_FOOT = SPACE.S3;

const FOLD_WORDS = {
  MORE: "Show more",
  LESS: "Show less",
} as const;

interface DockedTrayMetrics {
  readonly overlap: number;
  readonly inset: number | undefined;
}

const DEFAULT_METRICS: DockedTrayMetrics = { overlap: 0, inset: undefined };

const DockedTrayMetricsContext = createContext<DockedTrayMetrics>(DEFAULT_METRICS);

const styles = StyleSheet.create({
  pane: { flex: 1 },
  content: { flex: 1 },
  tray: {
    borderTopLeftRadius: RADIUS.L,
    borderTopRightRadius: RADIUS.L,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  host: { width: "100%" },
});

export interface DockedTrayWords {
  readonly reason: string;
  readonly open: string;
  readonly close: string;
}

export interface DockedTrayPlace {
  readonly label: string;
  readonly face?: ManagerFaceValue | undefined;
  readonly harness?: ModelProvider | undefined;
}

export function DockedPane({
  dock,
  children,
}: {
  readonly dock?: ReactNode;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const [metrics, setMetrics] = useState<DockedTrayMetrics>(DEFAULT_METRICS);
  const [fieldHeight, setFieldHeight] = useState(0);
  const [trayHeight, setTrayHeight] = useState(0);
  const clear = useClearOfDock();
  const room = useDockRoom();
  useDockGuestFoot(trayHeight - (metrics.inset ?? 0) - SPACE_OFF_GRID.S2_5);

  return (
    <KeyboardDockArea
      bottomEdge={false}
      dismissPadding={fieldHeight === 0 ? 0 : fieldHeight + BODY_FOOT}
      style={[styles.pane, { backgroundColor: colors.GROUND }]}
      onOverlap={(event) => {
        setMetrics({
          overlap: event.nativeEvent.overlap,
          inset: event.nativeEvent.inset,
        });
      }}
    >
      <View style={[styles.content, trayHeight > 0 ? { paddingBottom: room } : clear]}>
        {children}
      </View>
      {dock === undefined || dock === null ? null : (
        <View
          collapsable={false}
          onLayout={(event) => setTrayHeight(event.nativeEvent.layout.height)}
        >
          <DockedTrayMetricsContext value={metrics}>
            <DockBarMeasure value={setFieldHeight}>{dock}</DockBarMeasure>
          </DockedTrayMetricsContext>
        </View>
      )}
    </KeyboardDockArea>
  );
}

function TrayContext({ children }: { readonly children: ReactNode }) {
  const colors = useColors();
  const [folded, setFolded] = useState(true);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const foldedCap = LAYOUT_SIZE.DOCKED_TRAY.CONTEXT_FOLDED;
  const clippedContext = naturalHeight > foldedCap;

  const content = (
    <HostedViews matchContents={{ vertical: true }}>
      <View
        onLayout={(event) => {
          const measured = event.nativeEvent.layout.height;

          if (measured > 0) setNaturalHeight(measured);
        }}
      >
        {children}
      </View>
    </HostedViews>
  );

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      {folded && clippedContext ? (
        <ZStack alignment="bottom">
          <VStack
            alignment="leading"
            modifiers={[
              frame({
                maxWidth: Number.POSITIVE_INFINITY,
                maxHeight: foldedCap,
                alignment: "topLeading",
              }),
              clipped(),
            ]}
          >
            {content}
          </VStack>
          <Rectangle
            modifiers={[
              frame({ height: LAYOUT_SIZE.FOLD_FADE }),
              foregroundStyle({
                type: "linearGradient",
                colors: ["clear", colors.GROUND],
                startPoint: { x: 0.5, y: 0 },
                endPoint: { x: 0.5, y: 1 },
              }),
              accessibilityHidden(true),
            ]}
          />
        </ZStack>
      ) : (
        content
      )}
      {clippedContext ? (
        <SwiftUIButton onPress={() => setFolded((was) => !was)} modifiers={[buttonStyle("plain")]}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {folded ? FOLD_WORDS.MORE : FOLD_WORDS.LESS}
          </Text>
        </SwiftUIButton>
      ) : null}
    </VStack>
  );
}

export function DockedTray({
  words,
  place,
  summary,
  open,
  onOpenChange,
  context,
  testId = TOGGLE_TEST_ID,
  children,
}: {
  readonly words: DockedTrayWords;
  readonly place: DockedTrayPlace;
  readonly summary: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly context?: ReactNode;
  readonly testId?: string | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const metrics = useContext(DockedTrayMetricsContext);
  const [paneWidth, setPaneWidth] = useState(windowWidth);
  const [bodyTall, setBodyTall] = useState(0);
  const glyphSize = useScaledSize(MARK_SIZE.GLYPH);
  const chevronSize = useScaledSize(MARK_SIZE.CHEVRON);

  const bottomInset = metrics.inset ?? safe.bottom;

  const columnWidth = trayColumnWidth(paneWidth);

  const bodyContentWidth = trayBodyContentWidth(columnWidth);

  const bodyMaxHeight = trayBodyMaxHeight({
    windowHeight,
    keyboardOverlap: metrics.overlap,
    safeTop: safe.top,
    safeBottom: bottomInset,
    headHeight: LAYOUT_SIZE.DOCKED_TRAY.HEAD_MIN,
  });

  const scrolls = bodyTall > bodyMaxHeight;
  const bodyHeight = Math.min(bodyTall, bodyMaxHeight);

  const headLabel = `${place.label} · ${summary} · ${words.reason}, ${open ? words.close : words.open}`;

  const onLayout = (event: LayoutChangeEvent) => {
    const measured = event.nativeEvent.layout.width;

    if (measured > 0 && measured !== paneWidth) setPaneWidth(measured);
  };

  const toggle = () => {
    buzz(BUZZ.SELECTION);
    onOpenChange(!open);
  };

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.tray,
        {
          borderTopColor: colors.CHIP_EDGE,
          backgroundColor: open ? colors.GROUND : colors.GROUPED,
          paddingBottom: bottomInset,
        },
      ]}
    >
      <PictureSetProvider>
        <Host matchContents={{ vertical: true }} ignoreSafeArea="all" style={styles.host}>
          <VStack
            alignment="center"
            spacing={0}
            modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]}
          >
            <SwiftUIButton
              onPress={toggle}
              modifiers={[
                buttonStyle("plain"),
                accessibilityLabel(headLabel),
                accessibilityAddTraits(["isButton"]),
                accessibilityIdentifier(testId),
                frame({ maxWidth: Number.POSITIVE_INFINITY }),
                background(colors.GROUPED),
              ]}
            >
              <HStack
                alignment="center"
                spacing={GLYPH_GAP.REGULAR}
                modifiers={[
                  padding({ horizontal: SPACE.S4, vertical: SPACE.S2 }),
                  frame({
                    maxWidth: columnWidth,
                    minHeight: LAYOUT_SIZE.DOCKED_TRAY.HEAD_MIN,
                    alignment: "leading",
                  }),
                  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
                ]}
              >
                <AgentTile face={place.face} harness={place.harness} size={glyphSize} />
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
                    foregroundStyle(colors.TEXT_MUTED),
                    lineLimit(1),
                  ]}
                >
                  {place.label}
                </Text>
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                    fixedSize(),
                    accessibilityHidden(true),
                  ]}
                >
                  ·
                </Text>
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT),
                    lineLimit(1),
                    frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
                  ]}
                >
                  {summary}
                </Text>
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.TIME, weight: "medium" }),
                    foregroundStyle(colors.ATTENTION),
                    fixedSize(),
                  ]}
                >
                  {words.reason}
                </Text>
                <Image
                  {...glyphImage(open ? GLYPH.NEXT_ITEM : GLYPH.PREVIOUS_ITEM)}
                  size={chevronSize}
                  color={colors.TEXT_MUTED}
                  modifiers={[accessibilityHidden(true)]}
                />
              </HStack>
            </SwiftUIButton>
            {open ? (
              <>
                <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE)]} />
                <Scroll
                  bar={SCROLL_BAR.APART}
                  modifiers={[
                    frame({ maxWidth: columnWidth }),
                    frame({ height: bodyHeight }),
                    scrollDisabled(!scrolls),
                    scrollDismissesKeyboard("interactively"),
                  ]}
                >
                  <VStack
                    alignment="leading"
                    spacing={SPACE.S3}
                    modifiers={[
                      padding({ horizontal: SPACE.S4, top: SPACE.S3, bottom: BODY_FOOT }),
                      frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
                      onGeometryChange(({ height }) => {
                        if (height > 0) setBodyTall(height);
                      }),
                    ]}
                  >
                    <HostedRoom width={bodyContentWidth}>
                      {context === undefined ? null : <TrayContext>{context}</TrayContext>}
                      {children}
                    </HostedRoom>
                  </VStack>
                </Scroll>
              </>
            ) : null}
          </VStack>
        </Host>
      </PictureSetProvider>
    </View>
  );
}
