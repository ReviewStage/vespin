import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type {
  LayoutChangeEvent,
  NativeSyntheticEvent,
  StyleProp,
  ViewProps,
  ViewStyle,
} from "react-native";

interface KeyboardOverlap {
  readonly overlap: number;
  readonly inset: number;
}

interface KeyboardDeckOverlap extends KeyboardOverlap {
  readonly progress: number;
}

interface KeyboardDockAreaProps {
  readonly bottomEdge?: boolean | undefined;
  readonly dismissPadding?: number | undefined;
  readonly rise?: number | undefined;
  readonly riseDuration?: number | undefined;
  readonly riseBounce?: number | undefined;
  readonly pointerEvents?: ViewProps["pointerEvents"];
  readonly style?: StyleProp<ViewStyle>;
  readonly onOverlap: (event: NativeSyntheticEvent<KeyboardOverlap>) => void;
  readonly children: ReactNode;
}

interface KeyboardDeckAreaProps {
  readonly active?: boolean | undefined;
  readonly dismissPadding?: number | undefined;
  readonly restingTop: number;
  readonly raisedTop: number;
  readonly sideInset: number;
  readonly deckGap: number;
  readonly keyboardGap: number;
  readonly style?: StyleProp<ViewStyle>;
  readonly onOverlap: (event: NativeSyntheticEvent<KeyboardDeckOverlap>) => void;
  readonly children: ReactNode;
}

interface KeyboardDockScrollProps {
  readonly follows: boolean;
  readonly arrivals: number;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}

interface KeyboardDockHeadProps {
  readonly stands: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly onLayout?: ((event: LayoutChangeEvent) => void) | undefined;
  readonly children: ReactNode;
}

const MODULE = "KeyboardDock";
const DECK_VIEW = "KeyboardDeckView";
const HEAD_VIEW = "KeyboardDockHeadView";
const SCROLL_VIEW = "KeyboardDockScrollView";

export const KeyboardDockArea: ComponentType<KeyboardDockAreaProps> =
  requireNativeView<KeyboardDockAreaProps>(MODULE);

export const KeyboardDeckArea: ComponentType<KeyboardDeckAreaProps> =
  requireNativeView<KeyboardDeckAreaProps>(MODULE, DECK_VIEW);

export const KeyboardDockHead: ComponentType<KeyboardDockHeadProps> =
  requireNativeView<KeyboardDockHeadProps>(MODULE, HEAD_VIEW);

export const KeyboardDockScroll: ComponentType<KeyboardDockScrollProps> =
  requireNativeView<KeyboardDockScrollProps>(MODULE, SCROLL_VIEW);
