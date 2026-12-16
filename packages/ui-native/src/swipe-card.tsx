import { requireNativeView } from "expo";
import { type ComponentType, type ReactNode, type Ref, useImperativeHandle, useRef } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";
import type { Glyph } from "./glyph.js";
import { SWIPE_AXIS_LOCK } from "./swipe-card-model.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS_OFF_GRID } from "./tokens/space.js";

export const SWIPE_SIDE = {
  RIGHT: "right",
  LEFT: "left",
} as const;

export type SwipeSide = (typeof SWIPE_SIDE)[keyof typeof SWIPE_SIDE];

export const SWIPE_PROGRESS_SIDE = {
  ...SWIPE_SIDE,
  NONE: "none",
} as const;

export type SwipeProgressSide = (typeof SWIPE_PROGRESS_SIDE)[keyof typeof SWIPE_PROGRESS_SIDE];

export interface SwipeProgress {
  readonly side: SwipeProgressSide;
  readonly ready: boolean;
  readonly blocked: boolean;
}

export const SWIPE_WAY = {
  DRAG: "drag",
  PRESS: "press",
} as const;

export type SwipeWay = (typeof SWIPE_WAY)[keyof typeof SWIPE_WAY];

export interface SwipeCardFace {
  readonly title: string;
  readonly detail?: string | undefined;
  readonly glyph?: Glyph | undefined;
}

export interface SwipeCardHandle {
  commit(side: SwipeSide): Promise<boolean>;
  bringBack(): Promise<boolean>;
}

interface NativeFace extends SwipeCardFace {
  readonly tint: ColorValue;
  readonly ink: ColorValue;
}

interface NativeSwipeCardDoors {
  commit(side: SwipeSide): Promise<boolean>;
  bringBack(): Promise<boolean>;
}

interface NativeSwipeCardProps {
  readonly ref?: Ref<NativeSwipeCardDoors> | undefined;
  readonly right: NativeFace;
  readonly left: NativeFace;
  readonly blocked?: NativeFace | undefined;
  readonly corner: number;
  readonly label: string;
  readonly swipeEnabled: boolean;
  readonly horizontalActivation: number;
  readonly verticalFail: number;
  readonly horizontalSlope: number;
  readonly rightOverlay: boolean;
  readonly highlightKey: number;
  readonly onCommit: (
    event: NativeSyntheticEvent<{ readonly side: SwipeSide; readonly by: SwipeWay }>,
  ) => void;
  readonly onCancel: (
    event: NativeSyntheticEvent<{ readonly side: SwipeSide; readonly blocked: boolean }>,
  ) => void;
  readonly onGone: (event: NativeSyntheticEvent<{ readonly side: SwipeSide }>) => void;
  readonly onSwipe: (event: NativeSyntheticEvent<SwipeProgress>) => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}

const MODULE = "SwipeCard";

const NativeSwipeCard: ComponentType<NativeSwipeCardProps> =
  requireNativeView<NativeSwipeCardProps>(MODULE);

export function SwipeCard({
  ref,
  label,
  right,
  left,
  rightBlocked,
  swipeEnabled = true,
  rightOverlay = true,
  highlightKey = 0,
  onCommit,
  onCancel,
  onGone,
  onSwipe,
  style,
  testID,
  children,
}: {
  readonly ref?: Ref<SwipeCardHandle> | undefined;
  readonly label: string;
  readonly right: SwipeCardFace;
  readonly left: SwipeCardFace;
  readonly rightBlocked?: SwipeCardFace | undefined;
  readonly swipeEnabled?: boolean | undefined;
  readonly rightOverlay?: boolean | undefined;
  readonly highlightKey?: number | undefined;
  readonly onCommit: (side: SwipeSide, by: SwipeWay) => void;
  readonly onCancel?: ((side: SwipeSide, blocked: boolean) => void) | undefined;
  readonly onGone?: ((side: SwipeSide) => void) | undefined;
  readonly onSwipe?: ((progress: SwipeProgress) => void) | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const native = useRef<NativeSwipeCardDoors>(null);

  useImperativeHandle(
    ref,
    () => ({
      commit: async (side) => (await native.current?.commit(side)) ?? false,
      bringBack: async () => (await native.current?.bringBack()) ?? false,
    }),
    [],
  );

  return (
    <NativeSwipeCard
      ref={native}
      right={{ ...right, tint: colors.DECK_ACCENT, ink: colors.DECK_ON_ACCENT }}
      left={{ ...left, tint: colors.TEXT, ink: colors.DECK_CARD }}
      blocked={
        rightBlocked === undefined
          ? undefined
          : { ...rightBlocked, tint: colors.CHIP_EDGE_STRONG, ink: colors.TEXT_BODY }
      }
      corner={RADIUS_OFF_GRID.CARD}
      label={label}
      swipeEnabled={swipeEnabled}
      horizontalActivation={SWIPE_AXIS_LOCK.horizontalActivation}
      verticalFail={SWIPE_AXIS_LOCK.verticalFail}
      horizontalSlope={SWIPE_AXIS_LOCK.horizontalSlope}
      rightOverlay={rightOverlay}
      highlightKey={highlightKey}
      onCommit={(event) => onCommit(event.nativeEvent.side, event.nativeEvent.by)}
      onCancel={(event) => onCancel?.(event.nativeEvent.side, event.nativeEvent.blocked)}
      onGone={(event) => onGone?.(event.nativeEvent.side)}
      onSwipe={(event) => onSwipe?.(event.nativeEvent)}
      style={style}
      testID={testID}
    >
      {children}
    </NativeSwipeCard>
  );
}
