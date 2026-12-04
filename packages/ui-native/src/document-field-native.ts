import { requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";
import type { CaretLine } from "./caret-at-word.js";
import type { NativeLook, NativePill, NativeWord } from "./pill-field-native.js";

export interface NativeCard {
  readonly source: string;
  readonly title: string;
  readonly detail: string;
}

interface NativeMediaRun {
  readonly source: string;
  readonly address: string;
  readonly alt: string;
}

export const MEDIA_KIND = {
  READING: "reading",
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
  UNREAD: "unread",
  DIAGRAM: "diagram",
} as const;

type MediaKind = (typeof MEDIA_KIND)[keyof typeof MEDIA_KIND];

export interface NativeMedia {
  readonly address: string;
  readonly kind: MediaKind;
  readonly file?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly generation?: number | undefined;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly elsewhere?: boolean | undefined;
}

export interface NativeCommentMark {
  readonly block: number;
  readonly count: number;
  readonly heard: string;
}

export interface NativeTableRun {
  readonly text: string;
  readonly marks: readonly string[];
  readonly link?: string | undefined;
}

export interface NativeTable {
  readonly source: string;
  readonly align: readonly string[];
  readonly rows: readonly {
    readonly cells: readonly { readonly runs: readonly NativeTableRun[] }[];
  }[];
}

export type NativeDocumentRun =
  | { readonly text: string; readonly marks: readonly string[]; readonly link?: string | undefined }
  | { readonly pill: NativePill }
  | { readonly card: NativeCard }
  | { readonly media: NativeMediaRun }
  | { readonly table: NativeTable };

interface NativeLineFacts {
  readonly block: number;
  readonly kind: string;
  readonly level?: number | undefined;
  readonly start?: number | undefined;
  readonly language?: string | undefined;
  readonly locked?: string | undefined;
  readonly checked?: boolean | undefined;
  readonly depth?: number | undefined;
  readonly marker?: string | undefined;
  readonly from?: number | undefined;
}

export interface NativeDocumentLine extends NativeLineFacts {
  readonly runs: readonly NativeDocumentRun[];
}

export type NativeToldRun =
  | { readonly text: string; readonly marks: readonly string[]; readonly link?: string | undefined }
  | { readonly pill: { readonly markdown: string } }
  | { readonly card: { readonly source: string } }
  | { readonly media: { readonly source: string } }
  | { readonly table: { readonly source: string } };

export interface NativeToldLine extends NativeLineFacts {
  readonly runs: readonly NativeToldRun[];
}

interface NativeDocumentValue {
  readonly lines: readonly NativeDocumentLine[];
  readonly seen: number;
}

export const FORMAT_ACT = {
  STRONG: "strong",
  EMPHASIS: "emphasis",
  STRIKE: "strike",
  CODE: "code",
  LINK: "link",
  MENTION: "mention",
  INDENT: "indent",
  OUTDENT: "outdent",
  PARAGRAPH: "paragraph",
  HEADING_1: "heading-1",
  HEADING_2: "heading-2",
  HEADING_3: "heading-3",
  BULLET_LIST: "bullet-list",
  ORDERED_LIST: "ordered-list",
  TASK_LIST: "task-list",
  QUOTE: "quote",
} as const;

export type FormatAct = (typeof FORMAT_ACT)[keyof typeof FORMAT_ACT];

export interface NativeFormatAct {
  readonly act: FormatAct;
  readonly title: string;
  readonly glyph: string;
}

export interface NativeFormats {
  readonly title: string;
  readonly marks: readonly NativeFormatAct[];
  readonly link?: NativeFormatAct | undefined;
  readonly mention?: NativeFormatAct | undefined;
  readonly blocksTitle: string;
  readonly blocksGlyph: string;
  readonly blocks: readonly NativeFormatAct[];
  readonly indent?: NativeFormatAct | undefined;
  readonly outdent?: NativeFormatAct | undefined;
}

export interface NativeDocumentFieldDoors {
  focus(): Promise<void>;
  blur(): Promise<void>;
  setLink(address: string): Promise<void>;
  insertPills(pills: readonly NativePill[], word: NativeWord | undefined): Promise<void>;
  rewriteWord(text: string, word: NativeWord | undefined): Promise<void>;
}

export interface NativeCommentAct {
  readonly title: string;
  readonly glyph: string;
}

export interface NativeCommented {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

interface NativeDocumentFieldProps {
  readonly ref?: Ref<NativeDocumentFieldDoors> | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly value: NativeDocumentValue;
  readonly look: NativeLook;
  readonly media?: readonly NativeMedia[] | undefined;
  readonly comments?: readonly NativeCommentMark[] | undefined;
  readonly onCommentOpen?:
    | ((event: NativeSyntheticEvent<{ readonly block: number }>) => void)
    | undefined;
  readonly placeholder?: string | undefined;
  readonly editable?: boolean | undefined;
  readonly formats?: NativeFormats | undefined;
  readonly tapsToEdit?: boolean | undefined;
  readonly onOpenMedia?:
    | ((event: NativeSyntheticEvent<{ readonly address: string; readonly alt: string }>) => void)
    | undefined;
  readonly onOpenLink?:
    | ((event: NativeSyntheticEvent<{ readonly address: string }>) => void)
    | undefined;
  readonly comment?: NativeCommentAct | undefined;
  readonly blockComment?: NativeCommentAct | undefined;
  readonly marked?:
    | {
        readonly ink: ColorValue;
        readonly spans: readonly {
          readonly from: number;
          readonly to: number;
          readonly id: string;
        }[];
      }
    | undefined;
  readonly onOpenMarked?:
    | ((event: NativeSyntheticEvent<{ readonly id: string }>) => void)
    | undefined;
  readonly commentableBlocks?: readonly number[] | undefined;
  readonly onBlockComment?:
    | ((event: NativeSyntheticEvent<{ readonly block: number }>) => void)
    | undefined;
  readonly fitsWords?: boolean | undefined;
  readonly keepClear?: number | undefined;
  readonly testID?: string | undefined;
  readonly onHeight?:
    | ((event: NativeSyntheticEvent<{ readonly height: number }>) => void)
    | undefined;
  readonly onLinkAsk: (event: NativeSyntheticEvent<{ readonly address: string }>) => void;
  readonly onMediaElsewhere?:
    | ((event: NativeSyntheticEvent<{ readonly address: string }>) => void)
    | undefined;
  readonly onMediaFailed?:
    | ((
        event: NativeSyntheticEvent<{ readonly address: string; readonly generation: number }>,
      ) => void)
    | undefined;
  readonly onCaret: (event: NativeSyntheticEvent<CaretLine>) => void;
  readonly onLines: (
    event: NativeSyntheticEvent<{
      readonly lines: readonly NativeToldLine[];
      readonly changes: number;
    }>,
  ) => void;
  readonly onFocusChange: (event: NativeSyntheticEvent<{ readonly focused: boolean }>) => void;
  readonly onComment?: ((event: NativeSyntheticEvent<NativeCommented>) => void) | undefined;
}

const MODULE = "PillField";
const VIEW = "DocumentFieldView";

export const NativeDocumentField: ComponentType<NativeDocumentFieldProps> =
  requireNativeView<NativeDocumentFieldProps>(MODULE, VIEW);
