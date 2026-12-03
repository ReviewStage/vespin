import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

interface KeyboardOverlap {
  readonly overlap: number;
  readonly inset: number;
}

interface KeyboardDockAreaProps {
  readonly style?: StyleProp<ViewStyle>;
  readonly onOverlap: (event: NativeSyntheticEvent<KeyboardOverlap>) => void;
  readonly children: ReactNode;
}

const MODULE = "KeyboardDock";

export const KeyboardDockArea: ComponentType<KeyboardDockAreaProps> =
  requireNativeView<KeyboardDockAreaProps>(MODULE);
