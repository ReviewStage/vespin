import { Host, HStack, VStack } from "@expo/ui/swift-ui";
import { frame, padding, tint } from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, type Ref, useEffect, useState } from "react";
import { Animated, type LayoutChangeEvent, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilitySize, useReduceMotion } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { EmptyState } from "./empty-state.js";
import { BAR_GLASS } from "./glass-bar.js";
import type { Glyph } from "./glyph.js";
import { MessageWashProvider } from "./held-menu.js";
import { HostedViews } from "./hosted-views.js";
import { KeyboardDeckArea } from "./keyboard-dock.js";
import { useNoticeDock } from "./notice-floor.js";
import { PillField, type PillFieldHandle } from "./pill-field.js";
import { useColors } from "./tokens/colors.js";
import { PRESS_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";

export interface CatchUpFootAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean | undefined;
}

const END_FADE_MS = 300;

const COMPOSER_LINES = { RESTING: 1, EXPANDED: 5, LARGE: 3 } as const;

const styles = StyleSheet.create({
  page: { flex: 1 },
  deck: { position: "absolute", left: SPACE.S3, right: SPACE.S3 },
  footWrap: { position: "absolute", left: SPACE.S3, right: SPACE.S3 },
  foot: { alignSelf: "stretch" },
});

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
  const colors = useColors();

  return (
    <Host
      style={{ flex: 1, backgroundColor: colors.CARD }}
      ignoreSafeArea="all"
      modifiers={[tint(colors.TEXT)]}
    >
      <MessageWashProvider color={colors.CARD}>{children}</MessageWashProvider>
    </Host>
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
            look={act.primary === true ? BUTTON_LOOK.PROMINENT : BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={act.onPress}
          />
        ))}
      </HStack>
    </Host>
  );
}

export function CatchUpComposer({
  ref,
  words,
  onWords,
  placeholder,
  focused,
  onFocusChange,
  testID = "catch-up-composer-field",
}: {
  readonly ref?: Ref<PillFieldHandle> | undefined;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly placeholder: string;
  readonly focused: boolean;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly testID?: string | undefined;
}) {
  const large = useAccessibilitySize();

  const maxLines = focused
    ? large
      ? COMPOSER_LINES.LARGE
      : COMPOSER_LINES.EXPANDED
    : COMPOSER_LINES.RESTING;

  return (
    <VStack
      alignment="leading"
      modifiers={[
        padding({ horizontal: SPACE.S3, vertical: ROW_INSET.VERTICAL }),
        frame({ minHeight: PRESS_SIZE, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...BAR_GLASS,
        padding({ horizontal: SPACE.S3, bottom: SPACE.S3, top: SPACE.S1 }),
      ]}
    >
      <HostedViews matchContents={{ vertical: true }}>
        <PillField
          ref={ref}
          value={words}
          onChange={onWords}
          placeholder={placeholder}
          maxLines={maxLines}
          onFocusChange={onFocusChange}
          testID={testID}
        />
      </HostedViews>
    </VStack>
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
  const [footHeight, setFootHeight] = useState(PRESS_SIZE);
  const [overlap, setOverlap] = useState(0);
  const [progress, setProgress] = useState(0);

  const restingTop = (barRoom ?? insets.top) + SPACE.S3;
  const raisedTop = insets.top + SPACE.S2;
  const bottomInset = Math.max(insets.bottom, SPACE.S3);
  const restingBottom = bottomInset + footHeight + SPACE.S3;
  const deckTop = restingTop + (raisedTop - restingTop) * progress;
  const deckBottom = overlap > 0 ? Math.max(restingBottom, overlap + SPACE.S2) : restingBottom;

  useNoticeDock(overlap > 0 ? overlap : bottomInset + footHeight);

  const onFootLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;

    if (height > 0 && height !== footHeight) setFootHeight(height);
  };

  return (
    <KeyboardDeckArea
      active={active}
      restingTop={restingTop}
      raisedTop={raisedTop}
      sideInset={SPACE.S3}
      deckGap={SPACE.S3}
      keyboardGap={SPACE.S2}
      style={[styles.page, { backgroundColor: colors.GROUND }]}
      onOverlap={({ nativeEvent }) => {
        setOverlap(nativeEvent.overlap);
        setProgress(nativeEvent.progress);
        onKeyboardChange?.(nativeEvent.overlap > 0);
      }}
    >
      <View
        style={[styles.footWrap, { bottom: bottomInset }]}
        onLayout={onFootLayout}
        collapsable={false}
      >
        <CatchUpFoot acts={acts} />
      </View>
      <View
        style={[styles.deck, { top: deckTop, bottom: deckBottom }]}
        collapsable={false}
        testID={testID}
      >
        {end}
        {children}
      </View>
    </KeyboardDeckArea>
  );
}
