import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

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
  readonly style?: StyleProp<ViewStyle>;
  readonly onOverlap: (event: NativeSyntheticEvent<KeyboardOverlap>) => void;
  readonly children: ReactNode;
}

interface KeyboardDeckAreaProps {
  readonly active?: boolean | undefined;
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

const MODULE = "KeyboardDock";
const DECK_VIEW = "KeyboardDeckView";
const SCROLL_VIEW = "KeyboardDockScrollView";

export const KeyboardDockArea: ComponentType<KeyboardDockAreaProps> =
  requireNativeView<KeyboardDockAreaProps>(MODULE);

export const KeyboardDeckArea: ComponentType<KeyboardDeckAreaProps> =
  requireNativeView<KeyboardDeckAreaProps>(MODULE, DECK_VIEW);

export const KeyboardDockScroll: ComponentType<KeyboardDockScrollProps> =
  requireNativeView<KeyboardDockScrollProps>(MODULE, SCROLL_VIEW);
