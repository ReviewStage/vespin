import { requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

export interface NativePill {
  readonly markdown: string;
  readonly words: string;
  readonly glyph: string;
  readonly heard: string;
  readonly thumbnail?: string | undefined;
  readonly video?: string | undefined;
  readonly emoji?: string | undefined;
  readonly emojiFill?: string | undefined;
  readonly emojiFillDark?: string | undefined;
  readonly emojiEdge?: string | undefined;
  readonly faceLetter?: string | undefined;
  readonly faceHue?: string | undefined;
  readonly faceHueDark?: string | undefined;
  readonly faceInk?: string | undefined;
  readonly facePicture?: string | undefined;
  readonly faceRound?: boolean | undefined;
  readonly tint?: ColorValue | undefined;
  readonly dot?: ColorValue | undefined;
}

export type NativeRun = { readonly text: string } | { readonly pill: NativePill };

export interface NativeValue {
  readonly runs: readonly NativeRun[];
  readonly seen: number;
}

export interface NativeLook {
  readonly text: ColorValue;
  readonly placeholder: ColorValue;
  readonly tint: ColorValue;
  readonly pillFill: ColorValue;
  readonly pillWords: ColorValue;
  readonly pillGlyph: ColorValue;
  readonly well?: ColorValue | undefined;
  readonly edge?: ColorValue | undefined;
}

export type NativeToldRun =
  | { readonly text: string }
  | { readonly pill: { readonly markdown: string } };

export interface NativeWords {
  readonly runs?: readonly NativeToldRun[] | undefined;
  readonly before: string;
  readonly after: string;
  readonly bareBefore?: string | undefined;
  readonly bareAfter?: string | undefined;
  readonly caret: number;
  readonly selected: boolean;
  readonly changes: number;
  readonly typedAt?: number | undefined;
}

export interface NativeBareHighlight {
  readonly start: number;
  readonly length: number;
}

export interface NativeWord {
  readonly start: number;
  readonly text: string;
}

interface NativeTaken {
  readonly runs: readonly NativeToldRun[];
  readonly changes: number;
}

export interface NativePillFieldDoors {
  take(): Promise<NativeTaken>;
  putBack(runs: readonly NativeRun[]): Promise<void>;
  insertPills(pills: readonly NativePill[], word: NativeWord | undefined): Promise<void>;
  rewriteWord(words: string, word: NativeWord | undefined): Promise<void>;
  focus(): Promise<void>;
  blur(): Promise<void>;
  pastedPictures(paste: number): Promise<readonly string[]>;
}

interface NativePillFieldProps {
  readonly ref?: Ref<NativePillFieldDoors> | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly value: NativeValue;
  readonly look: NativeLook;
  readonly placeholder?: string | undefined;
  readonly placeholderInReplay?: boolean | undefined;
  readonly maxLines?: number | undefined;
  readonly editable?: boolean | undefined;
  readonly accessibilityElementsHidden: boolean;
  readonly pastesPictures?: boolean | undefined;
  readonly testID?: string | undefined;
  readonly onWords: (event: NativeSyntheticEvent<NativeWords>) => void;
  readonly onHeight: (event: NativeSyntheticEvent<{ readonly height: number }>) => void;
  readonly onFocusChange: (event: NativeSyntheticEvent<{ readonly focused: boolean }>) => void;
  readonly onPillPress?:
    | ((event: NativeSyntheticEvent<{ readonly markdown: string }>) => void)
    | undefined;
  readonly onPastePictures?:
    | ((event: NativeSyntheticEvent<{ readonly paste: number; readonly pasted: number }>) => void)
    | undefined;
  readonly offer?: string | undefined;
  readonly offerBare?: string | undefined;
  readonly bareHighlight?: NativeBareHighlight | undefined;
  readonly bareOffer?: string | undefined;
  readonly onBareOffer?:
    | ((event: NativeSyntheticEvent<{ readonly id: string }>) => void)
    | undefined;
  readonly onOffer?:
    | ((
        event: NativeSyntheticEvent<{
          readonly kind: string;
          readonly sigil: string;
          readonly query: string;
          readonly group?: number;
          readonly id?: string;
        }>,
      ) => void)
    | undefined;
}

const MODULE = "PillField";

export const NativePillField: ComponentType<NativePillFieldProps> =
  requireNativeView<NativePillFieldProps>(MODULE);
