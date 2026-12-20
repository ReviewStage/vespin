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
  readonly hardTop: boolean;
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

const MODULE = "KeyboardDock";
const DECK_VIEW = "KeyboardDeckView";

export const KeyboardDockArea: ComponentType<KeyboardDockAreaProps> =
  requireNativeView<KeyboardDockAreaProps>(MODULE);

export const KeyboardDeckArea: ComponentType<KeyboardDeckAreaProps> =
  requireNativeView<KeyboardDeckAreaProps>(MODULE, DECK_VIEW);
