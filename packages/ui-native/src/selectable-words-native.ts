import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ColorValue, StyleProp, ViewStyle } from "react-native";

interface NativeSelectableWordsProps {
  readonly style?: StyleProp<ViewStyle>;
  readonly words: string;
  readonly fontSize: number;
  readonly color: ColorValue;
  readonly fontFamily?: string;
  readonly fontWeight?: number;
  readonly lineHeight?: number;
  readonly onEnd: () => void;
}

const MODULE = "SelectableWords";

export const NativeSelectableWords: ComponentType<NativeSelectableWordsProps> =
  requireNativeView<NativeSelectableWordsProps>(MODULE);
