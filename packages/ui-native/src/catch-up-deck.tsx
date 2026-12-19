import { GlassEffectContainer, Host, HStack, Namespace } from "@expo/ui/swift-ui";
import { Animation, animation, glassEffectId, tint } from "@expo/ui/swift-ui/modifiers";
import { memo, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Animated, type LayoutChangeEvent, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { CardSurfaceProvider } from "./card.js";
import {
  CATCH_UP_HIGHLIGHT,
  type CatchUpHighlight,
  CatchUpHighlightProvider,
} from "./catch-up-highlight.js";
import { EmptyState, type EmptyStateProps } from "./empty-state.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { MessageWashProvider } from "./held-menu.js";
import { KeyboardDeckArea } from "./keyboard-dock.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, PRESS_SIZE, RADIUS_OFF_GRID, SPACE } from "./tokens/space.js";

export interface CatchUpFootAct {
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean | undefined;
}

export interface CatchUpSendPreview {
  readonly active: boolean;
  readonly ready: boolean;
  readonly blocked: boolean;
  readonly label: string;
  readonly detail?: string | undefined;
}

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

export function CatchUpFace({
  highlight = CATCH_UP_HIGHLIGHT.NONE,
  children,
}: {
  readonly highlight?: CatchUpHighlight | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const askEdge = highlight === CATCH_UP_HIGHLIGHT.NONE ? colors.DECK_ASK_EDGE : colors.DECK_ACCENT;

  return (
    <Host
      style={[
        styles.face,
        { backgroundColor: colors.DECK_CARD, borderColor: colors.DECK_CARD_EDGE },
      ]}
      ignoreSafeArea="all"
      modifiers={[tint(colors.TEXT)]}
    >
      <CatchUpHighlightProvider highlight={highlight}>
        <CardSurfaceProvider fill={colors.DECK_ASK} edge={askEdge}>
          <MessageWashProvider color={colors.DECK_CARD}>{children}</MessageWashProvider>
        </CardSurfaceProvider>
      </CatchUpHighlightProvider>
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

const FOOT_MORPH_MOTION = Animation.snappy({ duration: 0.28 });
const COMMIT_BUMP_SCALE = 1.04;

const CatchUpFoot = memo(function CatchUpFoot({
  acts,
  sendPreview,
}: {
  readonly acts: readonly CatchUpFootAct[];
  readonly sendPreview?: CatchUpSendPreview | undefined;
}) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const namespaceId = useId();
  const previewing = sendPreview?.active === true;
  const commitReady = previewing && sendPreview?.blocked !== true && sendPreview?.ready === true;
  const [commitBump] = useState(() => new Animated.Value(1));
  const wasReady = useRef(false);

  useEffect(() => {
    if (commitReady && !wasReady.current) {
      if (!reduceMotion) {
        commitBump.stopAnimation();
        Animated.sequence([
          Animated.spring(commitBump, {
            toValue: COMMIT_BUMP_SCALE,
            speed: 36,
            bounciness: 0,
            useNativeDriver: true,
          }),
          Animated.spring(commitBump, {
            toValue: 1,
            speed: 24,
            bounciness: 6,
            useNativeDriver: true,
          }),
        ]).start();
      }
    } else if (!commitReady && wasReady.current) {
      commitBump.stopAnimation();

      if (reduceMotion) {
        commitBump.setValue(1);
      } else {
        Animated.spring(commitBump, {
          toValue: 1,
          speed: 30,
          bounciness: 0,
          useNativeDriver: true,
        }).start();
      }
    }

    wasReady.current = commitReady;
  }, [commitReady, reduceMotion, commitBump]);

  const morphLevel = !previewing
    ? 0
    : sendPreview?.blocked === true
      ? 3
      : sendPreview?.ready === true
        ? 2
        : 1;

  const previewLabel =
    sendPreview === undefined
      ? ""
      : sendPreview.blocked
        ? (sendPreview.detail ?? sendPreview.label)
        : sendPreview.detail === undefined
          ? sendPreview.label
          : `${sendPreview.label} · ${sendPreview.detail}`;

  const shownActs = previewing ? acts.filter((act) => act.primary === true) : acts;

  return (
    <Animated.View style={{ transform: [{ scale: commitBump }] }}>
      <Host matchContents={{ vertical: true }} style={styles.foot}>
        <Namespace id={namespaceId}>
          <GlassEffectContainer spacing={SPACE.S3}>
            <HStack
              spacing={SPACE.S3}
              modifiers={reduceMotion ? [] : [animation(FOOT_MORPH_MOTION, morphLevel)]}
            >
              {shownActs.map((act) => {
                const morphing = previewing && act.primary === true && sendPreview !== undefined;
                const blocked = morphing && sendPreview.blocked;
                const filled = act.primary === true && !blocked;

                return (
                  <Button
                    key={act.label}
                    label={morphing ? previewLabel : act.label}
                    symbol={morphing && !blocked && sendPreview.ready ? GLYPH.CHECK : undefined}
                    look={filled ? BUTTON_LOOK.GLASS_PROMINENT : BUTTON_LOOK.GLASS}
                    accent={
                      filled ? { fill: colors.DECK_ACCENT, ink: colors.DECK_ON_ACCENT } : undefined
                    }
                    size={BUTTON_SIZE.LARGE}
                    wide
                    instantLabel
                    modifiers={[glassEffectId(act.primary === true ? "send" : "skip", namespaceId)]}
                    onPress={morphing ? undefined : act.onPress}
                  />
                );
              })}
            </HStack>
          </GlassEffectContainer>
        </Namespace>
      </Host>
    </Animated.View>
  );
});

export function CatchUpDeck({
  active = true,
  barRoom,
  end,
  acts,
  sendPreview,
  onKeyboardChange,
  testID,
  children,
}: {
  readonly active?: boolean | undefined;
  readonly barRoom: number | undefined;
  readonly end: ReactNode;
  readonly acts: readonly CatchUpFootAct[];
  readonly sendPreview?: CatchUpSendPreview | undefined;
  readonly onKeyboardChange?: ((up: boolean) => void) | undefined;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [footHeight, setFootHeight] = useState(footSeen);
  const [overlap, setOverlap] = useState(0);
  const [progress, setProgress] = useState(0);

  const restingTop = (barRoom ?? insets.top) + SPACE.S3;
  const raisedTop = insets.top + SPACE.S2;
  const bottomInset = Math.max(insets.bottom, SPACE.S3);
  const restingBottom = bottomInset + footHeight + SPACE.S3;
  const deckTop = restingTop + (raisedTop - restingTop) * progress;
  const deckBottom = overlap > 0 ? Math.max(restingBottom, overlap + SPACE.S2) : restingBottom;

  const onFootLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;

    if (height <= 0) return;
    footSeen = height;

    if (height !== footHeight) setFootHeight(height);
  };

  return (
    <KeyboardDeckArea
      active={active}
      restingTop={restingTop}
      raisedTop={raisedTop}
      sideInset={SPACE.S3}
      deckGap={SPACE.S3}
      keyboardGap={SPACE.S2}
      style={[styles.page, { backgroundColor: colors.DECK_GROUND }]}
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
        <CatchUpFoot acts={acts} sendPreview={sendPreview} />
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
