import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import { requireNativeView } from "expo";
import { type ComponentType, createContext, type ReactNode, useContext, useEffect } from "react";
import { Animated, AppState, StyleSheet, View, type ViewStyle } from "react-native";
import { useReduceMotion, useScaledSize } from "./accessibility.js";
import { type Glyph, glyphSymbol } from "./glyph.js";
import { STATUS_DOT_SCALE, WORKING_SIDE } from "./mark-look.js";
import { FACE_DISC, useFacesShowWork } from "./marks.js";
import { NativeManagerFace } from "./message-row.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { MARK_SIZE } from "./tokens/space.js";
import type { StatusTone } from "./tokens/status-tone.js";
import {
  BREATH,
  BREATH_CELLS,
  BREATH_FRAMES,
  breathStep,
  sharedBreath,
} from "./working-breath-model.js";

interface DottedGlyphProps {
  readonly glyph: string;
  readonly ink: string;
  readonly dotInk: string;
  readonly dotSize: number;
  readonly gap: number;
  readonly style: ViewStyle;
  readonly accessibilityElementsHidden: boolean;
}

const DottedGlyph: ComponentType<DottedGlyphProps> = requireNativeView<DottedGlyphProps>(
  "NativeInteractions",
  "DottedGlyphView",
);

const styles = StyleSheet.create({
  cell: { position: "absolute" },
  disc: { position: "absolute", alignItems: "center", justifyContent: "center" },
});

const breath = new Animated.Value(0);

const breathing = Animated.loop(
  Animated.timing(breath, {
    toValue: BREATH.FRAMES,
    duration: BREATH.FRAMES * BREATH.FRAME_MS,
    easing: breathStep,
    useNativeDriver: true,
    isInteraction: false,
  }),
);

const CELL_INK = BREATH_CELLS.map(({ inks }) =>
  breath.interpolate({ inputRange: [...BREATH_FRAMES], outputRange: [...inks] }),
);

const breathe = sharedBreath({
  start: () => breathing.start(),
  stop: () => breathing.reset(),
  appActive: () => AppState.currentState === "active",
  onAppChange: (heard) => {
    const watched = AppState.addEventListener("change", heard);

    return () => watched.remove();
  },
});

const MarksInFrontContext = createContext(true);

export function MarksInFront({
  inFront,
  children,
}: {
  readonly inFront: boolean;
  readonly children: ReactNode;
}) {
  return <MarksInFrontContext value={inFront}>{children}</MarksInFrontContext>;
}

export function NativeWorkingMark({ side: given }: { readonly side?: number | undefined } = {}) {
  const colors = useColors();
  const scaled = useScaledSize(WORKING_SIDE);
  const still = useReduceMotion();
  const inFront = useContext(MarksInFrontContext);
  const side = given ?? scaled;
  const scale = side / MARK_SIZE.WORKING.SIDE;
  const cell = MARK_SIZE.WORKING.CELL * scale;

  useEffect(() => (still || !inFront ? undefined : breathe()), [still, inFront]);

  return (
    <View
      accessible
      accessibilityLabel={GLYPH_STATE_WORDS[GLYPH_STATE.WORKING]}
      style={{ width: side, height: side }}
    >
      {BREATH_CELLS.map(({ left, top, inks }, at) => (
        <Animated.View
          key={at}
          style={[
            styles.cell,
            {
              left: left * scale,
              top: top * scale,
              width: cell,
              height: cell,
              borderRadius: cell / 4,
              backgroundColor: colors.TEXT_MUTED,
              opacity: still ? inks[0] : CELL_INK[at],
            },
          ]}
        />
      ))}
    </View>
  );
}

export function NativeMachineMark({
  glyph,
  tone,
  size,
}: {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <DottedGlyph
      glyph={glyphSymbol(glyph)}
      ink={colors.TEXT_MUTED}
      dotInk={toneColor(colors, tone)}
      dotSize={size * STATUS_DOT_SCALE}
      gap={MARK_SIZE.CORNER_DOT_GAP}
      style={{ width: size, height: size }}
      accessibilityElementsHidden
    />
  );
}

export function NativeWorkingFace({
  face,
  size,
  working: asked,
}: {
  readonly face: ManagerFace;
  readonly size: number;
  readonly working: boolean;
}) {
  const colors = useColors();
  const showsWork = useFacesShowWork();
  const working = asked && showsWork;
  const disc = Math.max(FACE_DISC.LEAST, size * FACE_DISC.SCALE);

  return (
    <View style={{ width: size, height: size }}>
      <NativeManagerFace face={face} size={size} working={working} />
      {working ? (
        <View
          style={[
            styles.disc,
            {
              right: -FACE_DISC.OUT,
              bottom: -FACE_DISC.OUT,
              width: disc,
              height: disc,
              borderRadius: disc / 2,
              backgroundColor: colors.GROUND,
            },
          ]}
        >
          <NativeWorkingMark side={disc * FACE_DISC.MARK_SCALE} />
        </View>
      ) : null}
    </View>
  );
}
