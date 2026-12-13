import { Host, HStack } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { EmptyState } from "./empty-state.js";
import type { Glyph } from "./glyph.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { CARD_SIZE, RADIUS_OFF_GRID, READING_WIDTH, SPACE } from "./tokens/space.js";

export interface CatchUpFootAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean | undefined;
}

const END_FADE_MS = 300;

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: SPACE.S3, gap: SPACE.S3 },
  deck: { flex: 1 },
  reading: { width: "100%", maxWidth: READING_WIDTH, alignSelf: "center" },
  foot: { alignSelf: "stretch" },
  face: {
    flex: 1,
    borderRadius: RADIUS_OFF_GRID.CARD,
    borderWidth: CARD_SIZE.EDGE,
    overflow: "hidden",
  },
  faceHost: { flex: 1 },
});

const UNDER_BARS_EDGES = ["bottom", "left", "right"] as const;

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
          {children}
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
  barRoom,
  end,
  acts,
  underBars = false,
  testID,
  children,
}: {
  readonly barRoom: number | undefined;
  readonly end: ReactNode;
  readonly acts: readonly CatchUpFootAct[];
  readonly underBars?: boolean | undefined;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const paddingTop = (barRoom ?? insets.top) + SPACE.S3;

  const deck = (
    <View
      style={[styles.deck, underBars ? styles.reading : undefined]}
      collapsable={false}
      testID={testID}
    >
      {end}
      {children}
    </View>
  );

  if (underBars) {
    return (
      <SafeAreaView
        edges={UNDER_BARS_EDGES}
        style={[
          styles.page,
          { backgroundColor: colors.GROUND, paddingTop, paddingBottom: SPACE.S3 },
        ]}
      >
        {deck}
        {acts.length === 0 ? null : <CatchUpFoot acts={acts} />}
      </SafeAreaView>
    );
  }

  return (
    <View
      style={[
        styles.page,
        {
          backgroundColor: colors.GROUND,
          paddingTop,
          paddingBottom: Math.max(insets.bottom, SPACE.S3),
        },
      ]}
    >
      {deck}
      <CatchUpFoot acts={acts} />
    </View>
  );
}
