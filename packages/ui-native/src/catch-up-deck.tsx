import { Host, HStack } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { createContext, memo, type ReactNode, useContext, useEffect, useState } from "react";
import { Animated, type LayoutChangeEvent, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { CardSurfaceProvider } from "./card.js";
import { EmptyState, type EmptyStateProps } from "./empty-state.js";
import { DockBarMeasure, DockRoom, useDockRoom } from "./glass-bar.js";
import type { Glyph } from "./glyph.js";
import { MessageWashProvider } from "./held-menu.js";
import { KeyboardDeckArea } from "./keyboard-dock.js";
import { readingSides } from "./reading-width.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, PRESS_SIZE, RADIUS_OFF_GRID, SPACE } from "./tokens/space.js";

export interface CatchUpFootAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean | undefined;
}

const FrontComposerMeasure = createContext<((height: number) => void) | undefined>(undefined);

const END_FADE_MS = 300;

let footSeen: number = PRESS_SIZE;

const styles = StyleSheet.create({
  page: { flex: 1 },
  face: {
    flex: 1,
    borderRadius: RADIUS_OFF_GRID.CARD,
    borderCurve: "continuous",
    borderWidth: CARD_SIZE.EDGE,
    overflow: "hidden",
  },
  deck: { position: "absolute" },
  footWrap: { position: "absolute" },
  foot: { alignSelf: "stretch" },
});

export function CatchUpSlot({
  front,
  children,
}: {
  readonly front: boolean;
  readonly children?: ReactNode;
}) {
  const measureFront = useContext(FrontComposerMeasure);
  const [composerHeight, setComposerHeight] = useState(0);

  useEffect(() => {
    if (!front) return;
    measureFront?.(composerHeight);

    return () => measureFront?.(0);
  }, [front, composerHeight, measureFront]);

  return (
    <View
      style={StyleSheet.absoluteFill}
      collapsable={false}
      pointerEvents={front ? "box-none" : "none"}
      accessibilityElementsHidden={!front}
      importantForAccessibility={front ? "auto" : "no-hide-descendants"}
    >
      <DockBarMeasure value={setComposerHeight}>{children}</DockBarMeasure>
    </View>
  );
}

export function CatchUpFace({ children }: { readonly children: ReactNode }) {
  const colors = useColors();

  return (
    <Host
      style={[
        styles.face,
        { backgroundColor: colors.DECK_CARD, borderColor: colors.DECK_CARD_EDGE },
      ]}
      ignoreSafeArea="all"
      modifiers={[tint(colors.TEXT)]}
    >
      <CardSurfaceProvider fill={colors.DECK_ASK} edge={colors.DECK_ASK_EDGE}>
        <MessageWashProvider color={colors.DECK_CARD}>{children}</MessageWashProvider>
      </CardSurfaceProvider>
    </Host>
  );
}

export const CatchUpEnd = memo(function CatchUpEnd({
  title,
  description,
  symbol,
  shown,
  action,
}: {
  readonly title: string;
  readonly description: string;
  readonly symbol: Glyph;
  readonly shown: boolean;
  readonly action?: EmptyStateProps["action"];
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(shown ? 1 : 0));

  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: shown ? 1 : 0,
      duration: reduceMotion ? 0 : END_FADE_MS,
      useNativeDriver: true,
    });

    fade.start();

    return () => fade.stop();
  }, [opacity, shown, reduceMotion]);

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity }]}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      <Host
        style={{ flex: 1, backgroundColor: colors.DECK_GROUND }}
        modifiers={[tint(colors.TEXT)]}
      >
        <EmptyState title={title} description={description} symbol={symbol} action={action} />
      </Host>
    </Animated.View>
  );
});

const CatchUpFoot = memo(function CatchUpFoot({
  acts,
}: {
  readonly acts: readonly CatchUpFootAct[];
}) {
  const colors = useColors();

  return (
    <Host matchContents={{ vertical: true }} style={styles.foot}>
      <HStack spacing={SPACE.S3}>
        {acts.map((act) => (
          <Button
            key={act.label}
            label={act.label}
            look={act.primary === true ? BUTTON_LOOK.GLASS_PROMINENT : BUTTON_LOOK.GLASS}
            accent={
              act.primary === true
                ? { fill: colors.DECK_ACCENT, ink: colors.DECK_ON_ACCENT }
                : undefined
            }
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={act.onPress}
          />
        ))}
      </HStack>
    </Host>
  );
});

export function CatchUpDeck({
  active = true,
  barRoom,
  end,
  acts,
  onKeyboardChange,
  testID,
  children,
}: {
  readonly active?: boolean | undefined;
  readonly barRoom: number | undefined;
  readonly end: ReactNode;
  readonly acts: readonly CatchUpFootAct[];
  readonly onKeyboardChange?: ((up: boolean) => void) | undefined;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [footHeight, setFootHeight] = useState(footSeen);
  const [overlap, setOverlap] = useState(0);
  const [progress, setProgress] = useState(0);
  const [width, setWidth] = useState(0);
  const [composerHeight, setComposerHeight] = useState(0);

  const side = Math.max(SPACE.S3, readingSides(width));

  const restingTop = (barRoom ?? insets.top) + SPACE.S1;
  const raisedTop = insets.top + SPACE.S2;
  const guestRoom = useDockRoom();
  const keyboardGap = Math.max(SPACE.S2, guestRoom);
  const bottomInset = Math.max(insets.bottom, SPACE.S3) + guestRoom;
  const restingBottom = bottomInset + footHeight + SPACE.S3;
  const deckTop = restingTop + (raisedTop - restingTop) * progress;
  const deckBottom = overlap > 0 ? Math.max(restingBottom, overlap + keyboardGap) : restingBottom;

  const onFootLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;

    if (height <= 0) return;
    footSeen = height;

    if (height !== footHeight) setFootHeight(height);
  };

  return (
    <View style={styles.page} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <KeyboardDeckArea
        active={active}
        dismissPadding={active && composerHeight > 0 ? composerHeight + keyboardGap : 0}
        restingTop={restingTop}
        raisedTop={raisedTop}
        sideInset={side}
        deckGap={SPACE.S3}
        keyboardGap={keyboardGap}
        style={[styles.page, { backgroundColor: colors.DECK_GROUND }]}
        onOverlap={({ nativeEvent }) => {
          setOverlap(nativeEvent.overlap);
          setProgress(nativeEvent.progress);
          onKeyboardChange?.(nativeEvent.overlap > 0);
        }}
      >
        <View
          style={[styles.footWrap, { left: side, right: side, bottom: bottomInset }]}
          onLayout={onFootLayout}
          collapsable={false}
        >
          <CatchUpFoot acts={acts} />
        </View>
        <View
          style={[styles.deck, { left: side, right: side, top: deckTop, bottom: deckBottom }]}
          collapsable={false}
          testID={testID}
        >
          <DockRoom value={0}>
            {end}
            <FrontComposerMeasure value={setComposerHeight}>{children}</FrontComposerMeasure>
          </DockRoom>
        </View>
      </KeyboardDeckArea>
    </View>
  );
}
