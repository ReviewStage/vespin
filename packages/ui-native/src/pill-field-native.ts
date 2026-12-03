// pill-field-native.ts -- the app's native pill field (`apps/mobile/modules/pill-field`), UIKit's text view on TextKit 2 whose mentions and files' markers stand as pills, as JavaScript hands it its words and hears them back.

import { requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

/** A pill as the view draws it: the Markdown it is written back as, its words and glyph, what VoiceOver hears, for a held picture's, the file its thumbnail is drawn from in the glyph's place, and for a Manager's emoji face, its emoji and disc. */
export interface NativePill {
  readonly markdown: string;
  readonly words: string;
  readonly glyph: string;
  readonly heard: string;
  readonly thumbnail?: string | undefined;
  /** A Manager's emoji, drawn on its disc in the glyph's place, the disc in `emojiFill`, or `emojiFillDark` in the dark. */
  readonly emoji?: string | undefined;
  readonly emojiFill?: string | undefined;
  readonly emojiFillDark?: string | undefined;
  /** The hairline the disc stands inside in the light alone. */
  readonly emojiEdge?: string | undefined;
}

/** A run of the words as the view takes it: plain words, or one pill. */
export type NativeRun = { readonly text: string } | { readonly pill: NativePill };

/** The words handed to the view, and how many of its changes JavaScript had heard as it handed them, so words typed since are never set back. */
export interface NativeValue {
  readonly runs: readonly NativeRun[];
  readonly seen: number;
}

/** The colors the view draws in. */
export interface NativeLook {
  readonly text: ColorValue;
  readonly placeholder: ColorValue;
  readonly tint: ColorValue;
  readonly pillFill: ColorValue;
  readonly pillWords: ColorValue;
  readonly pillGlyph: ColorValue;
  /** The well a document field's table heads its columns on, as the read rows' table does; none where the field draws no table. */
  readonly well?: ColorValue | undefined;
  /** The hairline a document field's table and diagram stand inside. */
  readonly edge?: ColorValue | undefined;
}

/** A run of the words as the view tells it: plain words as typed, or one pill by the Markdown it stands for. */
export type NativeToldRun =
  | { readonly text: string }
  | { readonly pill: { readonly markdown: string } };

/** What the view tells as its words or its caret move: its runs, the caret's line before and after it, each pill as the object character, where the caret stands in the drawn words, whether words are selected, how many changes have been typed, and when a key typed the change told. */
export interface NativeWords {
  readonly runs: readonly NativeToldRun[];
  readonly before: string;
  readonly after: string;
  readonly caret: number;
  readonly selected: boolean;
  readonly changes: number;
  /** When the keyboard typed the change told, on the performance clock, where a key typed it; none for a caret's move, a change JavaScript made, or a build whose field tells none. */
  readonly typedAt?: number | undefined;
}

/** The `@` word a pick replaces, as JavaScript was told it: where it started in the drawn words, and its words. */
export interface NativeWord {
  readonly start: number;
  readonly text: string;
}

/** The words a send took out of the view: its runs, as it tells them, and the count of changes the emptying stands at. */
export interface NativeTaken {
  readonly runs: readonly NativeToldRun[];
  readonly changes: number;
}

/** The doors the view opens to JavaScript through its ref. */
export interface NativePillFieldDoors {
  /** Takes the words out of the view for a send, in one step where every key lands, so a second send finds it empty. */
  take(): Promise<NativeTaken>;
  /** Lays words a send did not take back in the view, ahead of anything typed since. */
  putBack(runs: readonly NativeRun[]): Promise<void>;
  /** Puts the pills in place of the `@` word a pick names, found again by its words where it moved, or at the caret where none is named or found, each with a space after it. */
  insertPills(pills: readonly NativePill[], word: NativeWord | undefined): Promise<void>;
  /** Writes plain words in place of the `@` word a pick names, found as `insertPills` finds it. */
  rewriteWord(words: string, word: NativeWord | undefined): Promise<void>;
  focus(): Promise<void>;
  blur(): Promise<void>;
}

interface NativePillFieldProps {
  readonly ref?: Ref<NativePillFieldDoors> | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly value: NativeValue;
  readonly look: NativeLook;
  readonly placeholder?: string | undefined;
  readonly maxLines?: number | undefined;
  readonly editable?: boolean | undefined;
  readonly testID?: string | undefined;
  readonly onWords: (event: NativeSyntheticEvent<NativeWords>) => void;
  /** The height the view sized itself to, told after it has; read only to know the view first stands in a window. */
  readonly onHeight: (event: NativeSyntheticEvent<{ readonly height: number }>) => void;
  readonly onFocusChange: (event: NativeSyntheticEvent<{ readonly focused: boolean }>) => void;
  /** A press on a pill that wears a thumbnail, by the pill's Markdown. */
  readonly onPillPress?:
    | ((event: NativeSyntheticEvent<{ readonly markdown: string }>) => void)
    | undefined;
  /** What the `@` or `/` word the caret stands in offers, as the tree the field's native list draws (`OfferTree`, as JSON); none while nothing is offered. */
  readonly offer?: string | undefined;
  /** What a bare `@` and a bare `/` offer, as one JSON object of the same kind of trees (`mention`, `skill`), which the field stands the moment one is typed, before the words' own tree lands. */
  readonly offerBare?: string | undefined;
  /** A press in the native list: a row, by its group's place and its id, or the way back, with the words its tree answered. */
  readonly onOffer?:
    | ((
        event: NativeSyntheticEvent<{
          readonly kind: string;
          /** The mark that starts the word the press was made under: `@` or `/`. */
          readonly sigil: string;
          readonly query: string;
          readonly group?: number;
          readonly id?: string;
        }>,
      ) => void)
    | undefined;
}

/** The name the native module registers under, which its Swift names too. */
const MODULE = "PillField";

/** The native field, the app's own local module, autolinked into every build of the app. */
export const NativePillField: ComponentType<NativePillFieldProps> =
  requireNativeView<NativePillFieldProps>(MODULE);
