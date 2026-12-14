import { Host, HStack } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, type LayoutChangeEvent, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { EmptyState } from "./empty-state.js";
import type { Glyph } from "./glyph.js";
import { MessageWashProvider } from "./held-menu.js";
import { KeyboardDeckArea } from "./keyboard-dock.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { CARD_SIZE, PRESS_SIZE, RADIUS_OFF_GRID, READING_WIDTH, SPACE } from "./tokens/space.js";

export interface CatchUpFootAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean | undefined;
}

const END_FADE_MS = 300;

const styles = StyleSheet.create({
  page: { flex: 1 },
  deck: { position: "absolute" },
  footWrap: { position: "absolute" },
  footRest: { height: SPACE.S1 },
  foot: { alignSelf: "stretch" },
  face: {
    flex: 1,
    borderRadius: RADIUS_OFF_GRID.CARD,
    borderWidth: CARD_SIZE.EDGE,
    overflow: "hidden",
  },
  faceHost: { flex: 1 },
});

const SIDE_EDGES = ["left", "right"] as const;

export function CatchUpSlot({
  front,
  children,
}: {
  readonly front: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <View
      style={StyleSheet.absoluteFill}
      collapsable={false}
      pointerEvents={front ? "box-none" : "none"}
      accessibilityElementsHidden={!front}
      importantForAccessibility={front ? "auto" : "no-hide-descendants"}
    >
      {children}
    </View>
  );
}

export function CatchUpFace({ children }: { readonly children: ReactNode }) {
  const colors = useColors(true);

  return (
    <ElevatedGround>
      <View
        style={[styles.face, { backgroundColor: colors.GROUND, borderColor: colors.CHIP_EDGE }]}
      >
        <Host style={styles.faceHost} ignoreSafeArea="all" modifiers={[tint(colors.TEXT)]}>
          <MessageWashProvider color={colors.GROUND}>{children}</MessageWashProvider>
        </Host>
      </View>
    </ElevatedGround>
  );
}

export function CatchUpEnd({
  title,
  description,
  symbol,
  shown,
}: {
  readonly title: string;
  readonly description: string;
  readonly symbol: Glyph;
  readonly shown: boolean;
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
      <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
        <EmptyState title={title} description={description} symbol={symbol} />
      </Host>
    </Animated.View>
  );
}

function CatchUpFoot({ acts }: { readonly acts: readonly CatchUpFootAct[] }) {
  return (
    <Host matchContents={{ vertical: true }} style={styles.foot}>
      <HStack spacing={SPACE.S3}>
        {acts.map((act) => (
          <Button
            key={act.label}
            label={act.label}
            look={act.primary === true ? BUTTON_LOOK.GLASS_PROMINENT : BUTTON_LOOK.GLASS}
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={act.onPress}
          />
        ))}
      </HStack>
    </Host>
  );
}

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
  const [width, setWidth] = useState(0);
  const [footHeight, setFootHeight] = useState(PRESS_SIZE);
  const [overlap, setOverlap] = useState(0);
  const [progress, setProgress] = useState(0);
  const footed = acts.length > 0;

  const sideInset = Math.max(SPACE.S3, (width - READING_WIDTH) / 2);
  const restingTop = (barRoom ?? insets.top) + SPACE.S3;
  const raisedTop = insets.top + SPACE.S2;
  const bottomInset = Math.max(insets.bottom, SPACE.S3);
  const restingBottom = bottomInset + (footed ? footHeight : SPACE.S1) + SPACE.S3;
  const deckTop = restingTop + (raisedTop - restingTop) * progress;
  const deckBottom = overlap > 0 ? Math.max(restingBottom, overlap + SPACE.S2) : restingBottom;
  const sides = { left: sideInset, right: sideInset };

  const onPageLayout = (event: LayoutChangeEvent) => {
    const laid = event.nativeEvent.layout.width;

    if (laid > 0 && laid !== width) setWidth(laid);
  };

  const onFootLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;

    if (footed && height > 0 && height !== footHeight) setFootHeight(height);
  };

  return (
    <SafeAreaView
      edges={SIDE_EDGES}
      style={[styles.page, { backgroundColor: colors.GROUND }]}
      onLayout={onPageLayout}
    >
      <KeyboardDeckArea
        active={active}
        restingTop={restingTop}
        raisedTop={raisedTop}
        sideInset={sideInset}
        deckGap={SPACE.S3}
        keyboardGap={SPACE.S2}
        style={styles.page}
        onOverlap={({ nativeEvent }) => {
          setOverlap(nativeEvent.overlap);
          setProgress(nativeEvent.progress);
          onKeyboardChange?.(nativeEvent.overlap > 0);
        }}
      >
        <View
          style={[styles.footWrap, sides, { bottom: bottomInset }]}
          onLayout={onFootLayout}
          collapsable={false}
        >
          {footed ? <CatchUpFoot acts={acts} /> : <View style={styles.footRest} />}
        </View>
        <View
          style={[styles.deck, sides, { top: deckTop, bottom: deckBottom }]}
          collapsable={false}
          testID={testID}
        >
          {end}
          {children}
        </View>
      </KeyboardDeckArea>
    </SafeAreaView>
  );
}
