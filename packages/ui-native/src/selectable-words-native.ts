// selectable-words-native.ts -- the app's selected words (`apps/mobile/modules/selectable-words`), UIKit's text view standing a message's words all selected, with the selection's handles and the system's edit menu, as Messages' Select stands a bubble's.

import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ColorValue, StyleProp, ViewStyle } from "react-native";

interface NativeSelectableWordsProps {
  readonly style?: StyleProp<ViewStyle>;
  /** The words, plain, every one of them selected as the view stands. */
  readonly words: string;
  /** Their size in points, already scaled to the reader's text size, as the words drawn beside it are. */
  readonly fontSize: number;
  readonly color: ColorValue;
  /** The family they stand in, as the words drawn beside it are; the system's where it is left out. */
  readonly fontFamily?: string;
  /** Their weight in CSS's numbers, a step heavier under Bold Text as the words drawn beside it are. */
  readonly fontWeight?: number;
  /** How tall each line stands, in points, as the words drawn beside it stand. */
  readonly lineHeight?: number;
  /** The selection let go: a tap outside it, or another view taking the focus. */
  readonly onEnd: () => void;
}

/** The name the native module registers under, which its Swift names too. */
const MODULE = "SelectableWords";

/** The native view, the app's own local module, autolinked into every build of the app. */
export const NativeSelectableWords: ComponentType<NativeSelectableWordsProps> =
  requireNativeView<NativeSelectableWordsProps>(MODULE);
