// document-field.tsx -- a document's rich field, as Notion edits a page: each block drawn with no syntax in the app's native document field, and the document written back with only the blocks that changed printed again.

import { readerZone } from "@repo/features/date-mention";
import { descriptionHead, drawnSpan } from "@repo/features/description-blocks";
import {
  BLOCK_KIND,
  type DocumentBlock,
  documentBlocks,
  INLINE_MARK,
  INLINE_RUN,
  type InlineMark,
  type InlineRun,
  LIST_MARKER,
  type ListMarker,
  LOCKED_KIND,
  type LockedKind,
  writtenPieces,
} from "@repo/features/document-blocks";
import { drawnPictureAddresses } from "@repo/features/drawn-pictures";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { markdownTree, markdownTreeKept } from "@repo/features/markdown-tree";
import { PILL_RUN, type Pill, pillRuns } from "@repo/features/pill-words";
import {
  WRITING_BLOCK,
  WRITING_MARK,
  WRITING_SHORTCUTS,
  type WritingAction,
} from "@repo/settings/shortcuts";
import { Predicate } from "effect";
import { Image } from "expo-image";
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type NativeSyntheticEvent,
  ScrollView,
  type StyleProp,
  View,
  type ViewStyle,
} from "react-native";
import {
  type CaretAtWord,
  type CaretLine,
  caretAtWord,
  drawnPill,
  sameAtWord,
  toldWord,
} from "./caret-at-word.js";
import { useChipMarkOf } from "./chip-mark.js";
import type { ChipMarkOf } from "./chip-mark-model.js";
import { type DiagramDrawing, DiagramRenderer, useDiagramPictures } from "./diagram.js";
import {
  anchoredSpans,
  type BlockSpan,
  blockThreads,
  commentableBlocks,
  commentPlace,
  type DocumentComments,
  drawnBlockSpans,
  drawnDocument,
  keptWrites,
  markedDrawn,
  readSpans,
  type WrittenSpans,
  writtenSpans,
} from "./document-field-comments.js";
import { editedBlocks, editedLines, type FieldLine, fieldLines } from "./document-field-model.js";
import {
  FORMAT_ACT,
  type FormatAct,
  MEDIA_KIND,
  type NativeCard,
  type NativeCommentAct,
  type NativeCommented,
  NativeDocumentField,
  type NativeDocumentFieldDoors,
  type NativeDocumentLine,
  type NativeDocumentRun,
  type NativeFormatAct,
  type NativeFormats,
  type NativeMedia,
  type NativeTable,
  type NativeToldLine,
  type NativeToldRun,
} from "./document-field-native.js";
import { fieldTable } from "./document-field-table.js";
import { GLYPH, WRITING_GLYPH } from "./glyph.js";
import { useKeptOpen, usePicturesView } from "./held-menu.js";
import { KEPT_KIND } from "./keep-model.js";
import { Markdown, type MarkdownFile, type MarkdownVideo } from "./markdown.js";
import type { MarkdownReading } from "./markdown-model.js";
import {
  PICTURE_CACHE,
  type PictureById,
  type PictureEvents,
  type PictureRef,
  type PictureSource,
  peekPicture,
  pictureUri,
  type RemotePicture,
  usePictureEvents,
  usePictureRef,
} from "./picture-source.js";
import { pillLook } from "./pill-look.js";
import { askForWords, WORDS_KIND, type WordsAct } from "./system-asks.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";

/** What a card says a locked block is, as the description page names it. */
const CARD_TITLE: Readonly<Record<LockedKind, string>> = {
  [LOCKED_KIND.TABLE]: "Table",
  [LOCKED_KIND.DIAGRAM]: "Diagram",
  [LOCKED_KIND.HTML]: "HTML",
  [LOCKED_KIND.OTHER]: "Block",
};

/** What a card adds under its title where its source opens on no words worth showing. */
const CARD_DETAIL = "Edit on the desktop";

/** The most of a card's first line it shows. */
const CARD_DETAIL_MOST = 80;

/** The words of the field's format menus and its link's alert, the desktop's where it has them (`@repo/ui`'s link field). */
const FORMAT_WORDS = {
  MENU: "Format",
  MENTION: "Mention",
  TURN_INTO: "Turn into",
  INDENT: "Indent",
  OUTDENT: "Outdent",
  LINK_MESSAGE: "Paste or type a link",
  REMOVE_LINK: "Remove link",
  DONE: "Done",
} as const;

/** A writing action as the field offers it: what it does, in the panel's words and glyph. */
function formatAct(action: WritingAction, act: FormatAct): NativeFormatAct {
  return { act, title: WRITING_SHORTCUTS[action].label, glyph: WRITING_GLYPH[action] };
}

/**
 * What the field offers on its selection, in its edit menu and the bar over
 * the keyboard: the desktop toolbar's marks and link, then the blocks its
 * Turn into offers that a line of words can be, each in the panel's words
 * and glyph (`@repo/settings`' `WRITING_SHORTCUTS`). While the caret is in
 * a list item, the bar stands Outdent and Indent, which move its items as
 * Shift-Tab and Tab do, in the last marks' place, and those marks lead its
 * Turn into. A code block and a divider are made on the desktop.
 */
const FORMATS: NativeFormats = {
  title: FORMAT_WORDS.MENU,
  marks: [
    formatAct(WRITING_MARK.BOLD, FORMAT_ACT.STRONG),
    formatAct(WRITING_MARK.ITALIC, FORMAT_ACT.EMPHASIS),
    formatAct(WRITING_MARK.STRIKE, FORMAT_ACT.STRIKE),
    formatAct(WRITING_MARK.CODE, FORMAT_ACT.CODE),
  ],
  link: formatAct(WRITING_MARK.LINK, FORMAT_ACT.LINK),
  mention: { act: FORMAT_ACT.MENTION, title: FORMAT_WORDS.MENTION, glyph: GLYPH.PERSON },
  blocksTitle: FORMAT_WORDS.TURN_INTO,
  blocksGlyph: WRITING_GLYPH[WRITING_BLOCK.TEXT],
  blocks: [
    formatAct(WRITING_BLOCK.TEXT, FORMAT_ACT.PARAGRAPH),
    formatAct(WRITING_BLOCK.HEADING_1, FORMAT_ACT.HEADING_1),
    formatAct(WRITING_BLOCK.HEADING_2, FORMAT_ACT.HEADING_2),
    formatAct(WRITING_BLOCK.HEADING_3, FORMAT_ACT.HEADING_3),
    formatAct(WRITING_BLOCK.BULLETED_LIST, FORMAT_ACT.BULLET_LIST),
    formatAct(WRITING_BLOCK.NUMBERED_LIST, FORMAT_ACT.ORDERED_LIST),
    formatAct(WRITING_BLOCK.TODO_LIST, FORMAT_ACT.TASK_LIST),
    formatAct(WRITING_BLOCK.QUOTE, FORMAT_ACT.QUOTE),
  ],
  indent: { act: FORMAT_ACT.INDENT, title: FORMAT_WORDS.INDENT, glyph: GLYPH.INDENT },
  outdent: { act: FORMAT_ACT.OUTDENT, title: FORMAT_WORDS.OUTDENT, glyph: GLYPH.OUTDENT },
};

/** What a picture or a line break kept as its source draws as in the words. */
const RAW_WORDS = { PICTURE: "Picture", BREAK: "Line break" } as const;

/** What a file a picture's address names is called where its words name it nothing, as the read rows' chip calls it. */
const UNNAMED_FILE = "Attachment";

/** What a Mermaid fence's diagram is called at its head, as the read rows' card heads it. */
const DIAGRAM_HEAD = "Diagram";

/** The locked blocks a field that draws media draws as they read, by their source: each Mermaid fence's code, and each table's rows. */
interface DrawnBlocks {
  readonly diagrams: ReadonlyMap<string, string>;
  readonly tables: ReadonlyMap<string, NativeTable>;
}

/** No diagram asked for. */
const NO_CODES: readonly string[] = [];

/** The scheme a file the loader keeps is addressed by. */
const FILE_SCHEME = "file://";

/** No picture's or recording's source landed yet. */
const NOTHING_LANDED: Landed = new Map();

/** A picture's words in its Markdown, `![words](address)`, its escapes read. */
const PICTURE_WORDS = /^!\[((?:\\.|[^\\\]])*)\]/u;

/** How a document's pictures are drawn, as its read rows draw them (`Markdown`'s `pictureSource`, `videoAt` and `fileAt`): each address's picture, video or sound clip, or file, read apart from the words. */
export interface DocumentMedia {
  /** What a picture is drawn from, as the read rows' picture reads it; none while it is on its way, and `null` where it could not be read. */
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  readonly fileAt: (written: string) => MarkdownFile | undefined;
}

/** The looks the field tells back that a block's runs keep. */
const MARKS: ReadonlySet<string> = new Set(Object.values(INLINE_MARK));

/** What the field hands its owner through its ref: a pick in place of the `@` word the caret stands in, plain words there, the keyboard taken or let go, as the message box's handle offers them, and the keys typed since its last frame written at once, before a save or a close reads the words. */
export interface DocumentFieldHandle {
  readonly pick: (pill: Pill) => void;
  readonly rewrite: (words: string) => void;
  readonly focus: () => void;
  readonly blur: () => void;
  readonly flush: () => void;
}

interface DocumentFieldProps {
  readonly ref?: Ref<DocumentFieldHandle> | undefined;
  /** The document, as the Markdown it is saved as. */
  readonly value: string;
  readonly onChange: (markdown: string) => void;
  /** The names of the files the document may hold markers of, each drawn as its pill. */
  readonly files?: ReadonlySet<string> | undefined;
  /** The task's repository, `owner/name`, whose GitHub pages a mention names as its files. */
  readonly repository?: string | null | undefined;
  readonly placeholder?: string | undefined;
  readonly editable?: boolean | undefined;
  /** The `@` word the caret stands in as it changes, which a mention offer reads; none once the caret stands in none. */
  readonly onAtWord?: ((word: CaretAtWord | undefined) => void) | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string | undefined;
  /** Whether the field grows to its words inside the page that holds it, as a description edited in place stands in its task's list, rather than scrolling them itself. */
  readonly fitsWords?: boolean | undefined;
  /** How far over the keyboard the caret's line keeps clear while something stands over the field's foot, such as what an `@` offers docked over the keyboard (none in a column that ends over its offer, which the field keeps clear of on its own); none while nothing stands there. The caret's line is brought back into sight as it comes and goes. */
  readonly keepClear?: number | undefined;
  /** How the document's pictures are drawn, each as the media it names in its own line, as the read rows draw it; none draws each as a pill of its words. */
  readonly media?: DocumentMedia | undefined;
  /** The document's open comment threads, whose counts stand beside its blocks, and Comment in its edit menu; none stands none. */
  readonly comments?: DocumentComments | undefined;
  /** Whether the field stands read-only until a press on its words, which takes the keyboard where it landed, as Notion's page does; a press on a link or a mention opens it (`onOpenLink`), and on a picture opens it in Quick Look. */
  readonly tapsToEdit?: boolean | undefined;
  /** Opens a link's or a mention's address pressed while the field stands at rest. */
  readonly onOpenLink?: ((address: string) => void) | undefined;
  /** What GitHub holds of the pull request or issue a mention names, as the host read it, which its pill draws its state by, as the read rows' chip does; none draws each by its kind. */
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  /** Whether the field holds the keyboard, as it takes it and lets it go. */
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  /** Comment in the edit menu on the words selected, handed their span of the Markdown the field would save now, the words they quote, and that Markdown; none where the document takes no comments. */
  readonly onComment?: ((commented: DocumentCommented) => void) | undefined;
}

/** Words a Comment was pressed on: their span of `text`, the Markdown the field would save as it was pressed, and the words a thread on them quotes. */
export interface DocumentCommented {
  readonly from: number;
  readonly to: number;
  readonly quote: string;
  readonly text: string;
}

/** The edit menu's Comment, in the panel's word and glyph. */
const COMMENT_ACT: NativeCommentAct = { title: "Comment", glyph: GLYPH.COMMENT };

/** What the field last told: the Markdown it wrote, the Markdown that was written against, and its lines as the blocks it wrote read them. */
interface Told {
  readonly markdown: string;
  readonly base: string;
  readonly lines: readonly FieldLine[];
  /** Where each block stands in the field's last few writes against `base`, newest first, the write of `markdown` among them. */
  readonly written: readonly WrittenSpans[];
}

/** What the field tells after a change: its lines, and how many changes it has made. */
interface NativeToldEvent {
  readonly lines: readonly NativeToldLine[];
  readonly changes: number;
}

/** What the field told last, and the Markdown its lines were laid from. */
interface PendingLines {
  readonly told: NativeToldEvent;
  readonly base: string;
}

/** No blocks, which the field holds while its words stand read only. */
const NO_BLOCKS: readonly DocumentBlock[] = [];

/** The least a field grown to its words stands before it first tells its height: one body line and its insets. */
const FIT_LEAST = 44;

const NO_FILES: ReadonlySet<string> = new Set();

/** A link pressed in the read-only head, which opens nothing: the field stands in its place a frame later. */
function openNoLink(): void {}

/** A card's words for a locked block: what it is, and the first line of its source. */
function cardOf(locked: LockedKind, source: string): NativeCard {
  const first =
    source
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";

  const detail =
    locked === LOCKED_KIND.DIAGRAM || first === "" ? CARD_DETAIL : first.slice(0, CARD_DETAIL_MOST);

  return { source, title: CARD_TITLE[locked], detail };
}

/** A picture's words, as its Markdown writes them. */
function pictureWords(source: string): string {
  return (PICTURE_WORDS.exec(source)?.[1] ?? "").replaceAll(/\\(.)/gu, "$1");
}

/** A picture's or a recording's source as the view takes it: its file or address, with the header a read of it carries; `null` where it could not be read. */
type LandedSource = {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
} | null;

/** The sources the field reads itself, by address, each with how many times its source has landed anew, so a failure told of a source since replaced, as one a renewed header replaced, is known for its own. */
type Landed = ReadonlyMap<string, { readonly source: LandedSource; readonly generation: number }>;

/** A source the field reads where it stands rather than as the page hands it: one kept by its id, or a picture read under a header, which the view draws from its file. */
interface SourceRead {
  readonly address: string;
  readonly source: PictureById | RemotePicture;
  readonly picture: boolean;
}

/** What the field hands the view of its media, and the sources it reads itself, each address once. */
interface MediaShelf {
  readonly held: readonly NativeMedia[];
  readonly reads: readonly SourceRead[];
}

/** Whether two landed sources are one: the same address, read under the same header. */
function sameSource(before: LandedSource | undefined, after: LandedSource): boolean {
  if (before === undefined || before === null || after === null) return before === after;
  const was = before.headers ?? {};
  const is = after.headers ?? {};

  return (
    before.uri === after.uri &&
    Object.keys(was).length === Object.keys(is).length &&
    Object.entries(was).every(([name, value]) => is[name] === value)
  );
}

/** The source a picture's address names as the page hands it, a video's or a picture's. */
function namedSource(
  address: string,
  media: DocumentMedia,
): { readonly ref: PictureRef | null | undefined; readonly picture: boolean } {
  const video = media.videoAt(address);

  return video === undefined
    ? { ref: media.pictureSource(address), picture: true }
    : { ref: video.source, picture: false };
}

/** The source the field reads itself for an address: one kept by its id, or a picture read under a header; none where the page hands it whole, or where the address names a file. */
function sourceRead(address: string, media: DocumentMedia): SourceRead | undefined {
  if (media.fileAt(address) !== undefined) return undefined;
  const { ref, picture } = namedSource(address, media);

  if (ref === null || ref === undefined || Predicate.isString(ref)) return undefined;

  if ("pictureId" in ref || (picture && ref.headers !== undefined)) {
    return { address, source: ref, picture };
  }

  return undefined;
}

/** What an address is drawn from now: a file or address as the page hands it, or one the field reads itself as it landed; none while on its way, and `null` where it could not be read. */
function drawnSource(
  address: string,
  media: DocumentMedia,
  landed: Landed,
): LandedSource | undefined {
  const { ref } = namedSource(address, media);

  if (ref === null || ref === undefined) return ref;

  if (Predicate.isString(ref)) return { uri: ref };

  if ("pictureId" in ref || sourceRead(address, media) !== undefined) {
    return landed.get(address)?.source;
  }

  return ref;
}

/** What a picture's address holds as the field draws it, as the read rows' picture block reads it: a file, a video or a sound clip, then a picture, on its way, or unread. */
function heldMedia(
  address: string,
  alt: string,
  media: DocumentMedia,
  landed: Landed,
): NativeMedia {
  const file = media.fileAt(address);

  if (file !== undefined) {
    const label = alt.trim() === "" ? UNNAMED_FILE : alt.trim();

    return { address, kind: MEDIA_KIND.FILE, file: file.source, label, detail: file.size };
  }

  const video = media.videoAt(address);
  const source = drawnSource(address, media, landed);

  if (video !== undefined) {
    const kind = video.audio === true ? MEDIA_KIND.AUDIO : MEDIA_KIND.VIDEO;
    // Note that a recording its words name is called by them, as the read rows' player calls it.
    const label = alt.trim() === "" ? video.label : alt.trim();

    // Note that a recording whose file is not there yet stands on its way, and one that could not be read stands unread, as the read rows' player says.
    if (source === undefined) return { address, kind: MEDIA_KIND.READING, label };

    if (source === null) return { address, kind: MEDIA_KIND.UNREAD, label };

    // Note that one the system's player cannot play, such as a WebM, opens where it plays, as the read rows' Open in browser does.
    return {
      address,
      kind,
      file: source.uri,
      headers: source.headers,
      generation: landed.get(address)?.generation,
      label,
      elsewhere: video.onOpenElsewhere !== undefined,
    };
  }

  if (source === undefined) return { address, kind: MEDIA_KIND.READING, label: "" };

  if (source === null) return { address, kind: MEDIA_KIND.UNREAD, label: "" };

  return { address, kind: MEDIA_KIND.PICTURE, file: source.uri, label: "" };
}

/** The file the loader keeps a picture read under a header in, downloaded first where it keeps none; none where it could not be downloaded. */
async function loaderFile(
  source: RemotePicture,
): Promise<{ file: string; kept: boolean } | undefined> {
  const kept = await Image.getCachePathAsync(source.uri);

  if (kept !== null) return { file: `${FILE_SCHEME}${kept}`, kept: true };

  const downloaded = await Image.prefetch([source.uri], {
    cachePolicy: "disk",
    ...(source.headers === undefined ? undefined : { headers: { ...source.headers } }),
  });

  const file = downloaded ? await Image.getCachePathAsync(source.uri) : null;

  return file === null ? undefined : { file: `${FILE_SCHEME}${file}`, kept: false };
}

/** Lands a picture read under a header as the file the loader keeps it in, telling the page's ears it drew or failed, as the loader's draw would, so it is counted and tried once more under a renewed header. */
async function landedFile(
  source: RemotePicture,
  events: PictureEvents | undefined,
): Promise<LandedSource> {
  const landed = await loaderFile(source).catch(() => undefined);

  if (landed === undefined) {
    events?.failed(source.uri);

    return null;
  }

  events?.shown(source.uri, landed.kept ? PICTURE_CACHE.DISK : PICTURE_CACHE.NONE);

  return { uri: landed.file };
}

/** A source as it lands where the page hands it whole: an address as it is, and one read under a header with that header. */
function landedAs(source: PictureSource | null): LandedSource {
  if (source === null) return null;

  return Predicate.isString(source) ? { uri: source } : source;
}

/**
 * Reads one picture's or recording's source where the field stands, so its
 * landing hands the field that source alone: one kept by its id is read as
 * the page reads it where it is drawn (`usePictureRef`), and a picture read
 * under a header is downloaded into the loader's cache and handed as its
 * file, whose header the view reads its size from, as SwiftUI's pictures are
 * drawn from theirs; a recording keeps its header, which the system's
 * player sends.
 */
function SourceReader({
  read,
  onLanded,
}: {
  readonly read: SourceRead;
  readonly onLanded: (address: string, source: LandedSource) => void;
}) {
  const events = usePictureEvents();
  const drawn = usePictureRef(read.source);
  const { address, picture } = read;

  useEffect(() => {
    if (drawn === undefined) return;

    if (drawn === null || Predicate.isString(drawn) || !picture || drawn.headers === undefined) {
      onLanded(address, landedAs(drawn));

      return;
    }

    let live = true;
    void landedFile(drawn, events).then((landed) => {
      if (live) onLanded(address, landed);
    });

    return () => {
      live = false;
    };
  }, [address, drawn, events, onLanded, picture]);

  return null;
}

/** What a Mermaid fence's diagram stands as, by its code: its picture at its own size, its code where Mermaid could not draw it, or its well while it is drawn. */
function heldDiagram(code: string, drawing: DiagramDrawing): NativeMedia {
  const label = DIAGRAM_HEAD;

  if (drawing === undefined)
    return { address: code, kind: MEDIA_KIND.READING, label, detail: code };

  if (drawing === null) return { address: code, kind: MEDIA_KIND.DIAGRAM, label, detail: code };
  const { width, height } = drawing.size;

  return {
    address: code,
    kind: MEDIA_KIND.DIAGRAM,
    file: drawing.source,
    label,
    detail: code,
    width,
    height,
  };
}

/**
 * What each picture and diagram the document's blocks draw as media holds,
 * each address once, in the order first drawn. Note that it is read from
 * the blocks the field's lines stand on, which change only with the
 * Markdown they were read from, never on a key, so typing hands the view
 * none of it; a picture a key took out stands on, unread by any line.
 */
function blocksMedia(
  blocks: readonly DocumentBlock[],
  media: DocumentMedia,
  drawn: DrawnBlocks,
  diagramOf: (code: string) => DiagramDrawing,
  landed: Landed,
): MediaShelf {
  const held = new Map<string, NativeMedia>();
  const reads: SourceRead[] = [];

  for (const block of blocks) {
    for (const line of block.lines) {
      for (const run of line.runs) {
        if (run.kind !== INLINE_RUN.RAW) continue;
        const code = drawn.diagrams.get(run.source);

        if (code !== undefined) {
          if (!held.has(code)) held.set(code, heldDiagram(code, diagramOf(code)));
          continue;
        }

        const address = run.source.startsWith("![")
          ? drawnPictureAddresses(run.source)[0]
          : undefined;

        if (address === undefined || held.has(address)) continue;
        held.set(address, heldMedia(address, pictureWords(run.source), media, landed));
        const read = sourceRead(address, media);

        if (read !== undefined) reads.push(read);
      }
    }
  }

  return { held: [...held.values()], reads };
}

/** The fence's code a Mermaid block's source writes; none where it writes no fence. */
function fenceCode(source: string): string | undefined {
  const fence = markdownTree(source).children.find((node) => node.type === "code");

  return fence?.type === "code" ? fence.value : undefined;
}

/** The locked blocks of `blocks` drawn as they read: each diagram's code and each table's rows, by the source the field's run keeps. */
function drawnBlocks(blocks: readonly DocumentBlock[], reading: MarkdownReading): DrawnBlocks {
  const diagrams = new Map<string, string>();
  const tables = new Map<string, NativeTable>();

  for (const block of blocks) {
    if (block.kind !== BLOCK_KIND.LOCKED) continue;
    const run = block.lines[0]?.runs[0];

    if (run?.kind !== INLINE_RUN.RAW) continue;

    if (block.locked === LOCKED_KIND.DIAGRAM) {
      const code = fenceCode(run.source);

      if (code !== undefined) diagrams.set(run.source, code);
    }

    if (block.locked === LOCKED_KIND.TABLE) {
      const table = fieldTable(run.source, reading);

      if (table !== undefined) tables.set(run.source, table);
    }
  }

  return { diagrams, tables };
}

/** A run as the native field takes it: words, a pill drawn as the panel's chip, a picture, a diagram or a table drawn as it reads where the field draws media (`drawn`), a picture or break kept as its source as a pill of its own, or a locked block's card. */
function nativeRun(
  run: InlineRun,
  line: FieldLine,
  reading: MarkdownReading,
  markOf: ChipMarkOf,
  drawn: DrawnBlocks | undefined,
  linkStanding: ((page: string) => LinkStanding | undefined) | undefined,
  colors: BrandColors,
): NativeDocumentRun {
  if (run.kind === INLINE_RUN.WORDS) return { text: run.text, marks: run.marks, link: run.link };

  if (run.kind === INLINE_RUN.PILL) {
    const { tone, ...look } = pillLook(run.pill, reading, markOf, linkStanding);
    // Note that a GitHub page's glyph stands in its state's color, as the read rows' chip stands it.
    const tint = tone === undefined ? undefined : toneColor(colors, tone);

    return { pill: { markdown: run.pill.markdown, ...look, tint } };
  }

  if (line.kind === BLOCK_KIND.LOCKED) {
    const code = drawn?.diagrams.get(run.source);

    if (code !== undefined)
      return { media: { source: run.source, address: code, alt: DIAGRAM_HEAD } };
    const table = drawn?.tables.get(run.source);

    if (table !== undefined) return { table };

    return { card: cardOf(line.locked ?? LOCKED_KIND.OTHER, run.source) };
  }

  const picture = run.source.startsWith("![");
  const address = picture && drawn !== undefined ? drawnPictureAddresses(run.source)[0] : undefined;

  if (address !== undefined)
    return { media: { source: run.source, address, alt: pictureWords(run.source) } };

  const words = picture ? RAW_WORDS.PICTURE : RAW_WORDS.BREAK;

  return {
    pill: { markdown: run.source, words, glyph: picture ? GLYPH.IMAGE : GLYPH.LINK, heard: words },
  };
}

/** A run the field tells back as the document's run: words with the looks the Markdown keeps, a pill read from its Markdown, or anything else kept as its source. */
function toldRun(run: NativeToldRun, files: ReadonlySet<string>): InlineRun {
  if ("text" in run) {
    const marks = run.marks.filter((mark): mark is InlineMark => MARKS.has(mark));

    return run.link === undefined
      ? { kind: INLINE_RUN.WORDS, text: run.text, marks }
      : { kind: INLINE_RUN.WORDS, text: run.text, marks, link: run.link };
  }

  if ("card" in run) return { kind: INLINE_RUN.RAW, source: run.card.source };

  if ("media" in run) return { kind: INLINE_RUN.RAW, source: run.media.source };

  if ("table" in run) return { kind: INLINE_RUN.RAW, source: run.table.source };
  const [only, ...rest] = pillRuns(run.pill.markdown, files);

  if (only?.kind === PILL_RUN.PILL && rest.length === 0)
    return { kind: INLINE_RUN.PILL, pill: only.pill };

  return { kind: INLINE_RUN.RAW, source: run.pill.markdown };
}

/** The block kinds and card kinds a line may tell, by their words. */
const BLOCK_KINDS: ReadonlyMap<string, FieldLine["kind"]> = new Map(
  Object.values(BLOCK_KIND).map((kind) => [kind, kind]),
);

const LOCKED_KINDS: ReadonlyMap<string, LockedKind> = new Map(
  Object.values(LOCKED_KIND).map((kind) => [kind, kind]),
);

const LIST_MARKERS: ReadonlyMap<string, ListMarker> = new Map(
  Object.values(LIST_MARKER).map((marker) => [marker, marker]),
);

/** A line the field tells back as the model's line, a kind it does not know read as a paragraph. */
function toldLine(line: NativeToldLine, files: ReadonlySet<string>): FieldLine {
  return {
    ...line,
    kind: BLOCK_KINDS.get(line.kind) ?? BLOCK_KIND.PARAGRAPH,
    locked: line.locked === undefined ? undefined : LOCKED_KINDS.get(line.locked),
    marker: line.marker === undefined ? undefined : LIST_MARKERS.get(line.marker),
    runs: line.runs.map((run) => toldRun(run, files)),
  };
}

/** The field itself, inside the renderer its diagrams are drawn through. */
function FieldWords({
  ref,
  value,
  onChange,
  files = NO_FILES,
  repository = null,
  placeholder,
  editable,
  onAtWord,
  style,
  testID,
  fitsWords = false,
  keepClear,
  media,
  comments,
  tapsToEdit = false,
  onOpenLink,
  linkStanding,
  onFocusChange,
  onComment,
}: DocumentFieldProps) {
  const colors = useColors();
  const native = useRef<NativeDocumentFieldDoors>(null);
  // Whether the link prompt stands, whose own field holds the keyboard meanwhile, so the field's giving it up then is no blur.
  const linkAsking = useRef(false);
  // The height the words ask for while the field grows to them, none until the field first tells it.
  const [height, setHeight] = useState<number | undefined>(undefined);

  // How many changes the field has told, which the lines handed it say were heard, so it never sets back words typed since.
  const [seen, setSeen] = useState(0);
  const [told, setTold] = useState<Told | undefined>(undefined);
  // The `@` word the caret last stood in, which a pick replaces.
  const atWord = useRef<CaretAtWord | undefined>(undefined);

  // Note that the document the field itself wrote is handed back as the lines it told, written against the same Markdown, rather than read again, which would drop a paragraph's edge spaces and its empty paragraphs.
  const own = told !== undefined && told.markdown === value;
  const base = own ? told.base : value;
  // Whether the field reads its blocks yet: at once where the page drew these words, whose parse is kept (`markdownTree`), and otherwise after its read-only head has drawn, so the sheet never stands empty while a long description parses.
  const [ready, setReady] = useState(() => markdownTreeKept(value));

  useEffect(() => {
    if (ready) return;
    const frame = requestAnimationFrame(() => setReady(true));

    return () => cancelAnimationFrame(frame);
  }, [ready]);

  // The blocks the Markdown the lines stand on reads as, read once for each Markdown: the field's lines are laid from them, and each key's write is laid against them.
  const read = useMemo(
    () => (ready ? documentBlocks(base, files) : NO_BLOCKS),
    [ready, base, files],
  );

  // Note that a pill leads with a Manager's face where the app holds one, so the words are handed again as the marks move, as they are on each key.
  const markOf = useChipMarkOf();

  // The diagrams and tables the field draws as they read, read once for each Markdown the lines stand on rather than on each key, and the diagrams' pictures, asked of the renderer around the field.
  const drawn = useMemo(
    () =>
      media === undefined
        ? undefined
        : drawnBlocks(read, { repository, now: Date.now(), zone: readerZone() }),
    [media, read, repository],
  );

  const codes = useMemo(
    () => (drawn === undefined ? NO_CODES : [...drawn.diagrams.values()]),
    [drawn],
  );

  const diagramOf = useDiagramPictures(codes);

  const handed = useMemo(() => {
    const reading = { repository, now: Date.now(), zone: readerZone() };
    const laid = own ? told.lines : fieldLines(read);

    const lines = laid.map(
      (line): NativeDocumentLine => ({
        ...line,
        runs: line.runs.map((run) =>
          nativeRun(run, line, reading, markOf, drawn, linkStanding, colors),
        ),
      }),
    );

    return { markdown: base, value: { lines, seen } };
  }, [own, told, read, base, repository, seen, markOf, drawn, linkStanding, colors]);

  // The sources the field reads itself, by address, each landing as it is read, so one landing hands the view only what changed.
  const [landed, setLanded] = useState(NOTHING_LANDED);

  const onLanded = useCallback((address: string, source: LandedSource) => {
    setLanded((before) => {
      const held = before.get(address);

      return held !== undefined && sameSource(held.source, source)
        ? before
        : new Map(before).set(address, { source, generation: (held?.generation ?? 0) + 1 });
    });
  }, []);

  // What each picture and diagram the document draws holds, handed apart from the words, so one landing draws only it again.
  const shelf = useMemo(
    () =>
      media === undefined || drawn === undefined
        ? undefined
        : blocksMedia(read, media, drawn, diagramOf, landed),
    [media, drawn, read, diagramOf, landed],
  );

  // Where each block stands in the Markdown the lines stand on, and the counts of the threads on each.
  const opened = useMemo(
    (): WrittenSpans => ({ markdown: base, spans: readSpans(read) }),
    [base, read],
  );

  // Where each block stands in the Markdown the threads were anchored against: the one the field opened on, or one of its own writes since; none where the field wrote no such Markdown, whose threads it stands no count of rather than one beside the wrong block.
  const anchored = useMemo(
    (): readonly BlockSpan[] | undefined =>
      comments === undefined
        ? undefined
        : anchoredSpans(comments.markdown, opened, own ? told.written : []),
    [comments, opened, own, told],
  );

  // The words each thread on words stands on, as the view draws them, underlined at rest; read only where the lines drawn are the words the threads were anchored against, each block paired with the lines drawing it now, so no mark stands beside the wrong words.
  const marked = useMemo(() => {
    const spans = comments?.marked;

    if (!tapsToEdit || spans === undefined || spans.length === 0 || value !== comments?.markdown) {
      return undefined;
    }

    const shown = drawnBlockSpans(comments.markdown, opened, own ? told.written : undefined);

    if (shown === undefined) return undefined;

    const drawnMarks = markedDrawn(
      comments.markdown,
      shown,
      drawnDocument(handed.value.lines),
      spans,
    );

    return { ink: colors.ATTENTION, spans: drawnMarks };
  }, [tapsToEdit, comments, value, handed, colors, opened, own, told]);

  // The blocks a thread can be started on from the ⋯, read once for each placing, so a rule, which holds no words to quote, offers none.
  const commentable = useMemo(
    () =>
      comments === undefined || anchored === undefined
        ? undefined
        : commentableBlocks(comments.markdown, anchored),
    [anchored, comments],
  );

  const threaded = useMemo(
    () =>
      comments === undefined || anchored === undefined
        ? undefined
        : blockThreads(anchored, comments),
    [anchored, comments],
  );

  // Note that what a press at rest lands on opens as the read rows opened it: a file in Quick Look, as its chip opened it, named by its words, and a picture full screen in the app's viewer, drawn from the file its read wrote.
  const viewPictures = usePicturesView();
  const openKept = useKeptOpen();

  const openMedia = (address: string, alt: string) => {
    const file = media?.fileAt(address);

    if (file !== undefined) {
      const name = alt.trim() === "" ? UNNAMED_FILE : alt.trim();
      openKept?.({ kind: KEPT_KIND.FILE, source: file.source, name, mediaType: file.mediaType });

      return;
    }

    // Note that a picture kept by its id is read as it has landed, since the press reads it once.
    const source = peekPicture(media?.pictureSource(address));

    if (source == null || viewPictures === undefined) return;
    viewPictures(
      [{ source: pictureUri(source), title: alt, subtitle: undefined, caption: undefined }],
      0,
    );
  };

  const onMediaElsewhere = ({ nativeEvent }: NativeSyntheticEvent<{ readonly address: string }>) =>
    media?.videoAt(nativeEvent.address)?.onOpenElsewhere?.();

  // Note that a recording the system's player could not read under its header is told to the page as the read rows' player tells it, which reads it once more under a renewed header and stands it unread after that.
  const pictureEvents = usePictureEvents();

  // Note that a failure is told once for each source, and only for the source the field holds now, so one told of a header since renewed never stands the renewed one unread.
  const failedOnce = useRef(new Map<string, number>());

  const onMediaFailed = ({
    nativeEvent,
  }: NativeSyntheticEvent<{ readonly address: string; readonly generation: number }>) => {
    const { address, generation } = nativeEvent;
    const current = landed.get(address)?.generation ?? 0;
    const file = shelf?.held.find((each) => each.address === address)?.file;

    if (generation !== current || failedOnce.current.get(address) === generation) return;
    failedOnce.current.set(address, generation);

    if (file !== undefined) pictureEvents?.failed(file);
  };

  const look = {
    text: colors.TEXT,
    placeholder: colors.TEXT_MUTED,
    tint: colors.TEXT,
    pillFill: colors.FILL_STRONG,
    pillWords: colors.TEXT,
    pillGlyph: colors.TEXT_MUTED,
    well: colors.WELL,
    edge: colors.CHIP_EDGE,
  };

  const onCaret = ({ nativeEvent }: NativeSyntheticEvent<CaretLine>) => {
    const word = caretAtWord(nativeEvent);

    if (sameAtWord(word, atWord.current)) return;
    atWord.current = word;
    onAtWord?.(word);
  };

  // Note that the alert asks for the address in UIKit's own alert, as the desktop's link field asks in its popover, offering Remove link where the words hold one.
  const onLinkAsk = ({ nativeEvent }: NativeSyntheticEvent<{ readonly address: string }>) => {
    // Note that both acts take a cleared address, which takes the words' link off, as the desktop's field does.
    const done: WordsAct = {
      label: FORMAT_WORDS.DONE,
      onWords: (address) => void native.current?.setLink(address),
      takesBlank: true,
    };

    const remove: WordsAct = {
      label: FORMAT_WORDS.REMOVE_LINK,
      onWords: () => void native.current?.setLink(""),
      takesBlank: true,
    };

    linkAsking.current = true;

    // Note that the field takes the keyboard back as the prompt goes, its selection kept, so writing goes on where the link was laid.
    askForWords({
      title: WRITING_SHORTCUTS[WRITING_MARK.LINK].label,
      message: FORMAT_WORDS.LINK_MESSAGE,
      initial: nativeEvent.address,
      kind: WORDS_KIND.URL,
      acts: nativeEvent.address === "" ? [done] : [remove, done],
      onClosed: () => {
        linkAsking.current = false;
        void native.current?.focus();
      },
    });
  };

  // Note that the field's own link prompt takes the keyboard while it stands, which is no letting go, since the field takes it back as the prompt goes.
  const focusChanged = ({ nativeEvent }: NativeSyntheticEvent<{ readonly focused: boolean }>) => {
    if (!nativeEvent.focused && linkAsking.current) return;
    onFocusChange?.(nativeEvent.focused);
  };

  // The lines the field told last, written once a frame, so fast typing writes the document once for every frame rather than once for every key.
  const pending = useRef<PendingLines | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  // Answers the Markdown it wrote, none where nothing was pending or words handed from outside won.
  const write = (): string | undefined => {
    frame.current = undefined;
    const held = pending.current;

    if (held === undefined) return undefined;
    pending.current = undefined;
    const { told } = held;

    // Note that words handed from outside since the key, such as Use theirs, win over the lines told against the words before them: the keys are heard, so the field takes the words handed.
    if (held.base !== handed.markdown) {
      setSeen(told.changes);

      return undefined;
    }

    const edited = editedBlocks(told.lines.map((line) => toldLine(line, files)));
    // Note that the document is written against the Markdown whose blocks were last handed, which the lines' sources name.
    const pieces = writtenPieces(handed.markdown, edited, files, read);

    // Note that the field keeps where each block was written, so a thread the service anchored against this save finds its block by the block, never by the offsets the field opened on, which typing above it moves.
    const wrote = writtenSpans(
      pieces,
      edited.map((block) => block.from),
    );

    const { markdown } = wrote;
    const base = handed.markdown;
    setSeen(told.changes);

    setTold((before) => ({
      markdown,
      base,
      lines: editedLines(edited),
      written: keptWrites(wrote, before?.base === base ? before.written : [], [
        comments?.markdown,
        comments?.sending,
      ]),
    }));

    if (markdown !== value) onChange(markdown);

    return markdown;
  };

  // Note that the frame's write reads the newest render's Markdown and blocks, which a render between the key and the frame may have handed.
  const latest = useRef(write);

  useEffect(() => {
    latest.current = write;
  });

  // Note that the words are measured in the Markdown as it now stands, the frame's pending write laid first, so words typed just before the press are in it; the service carries the span over to the description as saved.
  const commented = ({ nativeEvent }: NativeSyntheticEvent<NativeCommented>) => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    const text = latest.current() ?? value;
    const span = drawnSpan(nativeEvent.text, text, nativeEvent.from, nativeEvent.to);

    if (span !== undefined) onComment?.({ ...span, text });
  };

  const onLines = ({ nativeEvent }: NativeSyntheticEvent<NativeToldEvent>) => {
    pending.current = { told: nativeEvent, base: handed.markdown };
    frame.current ??= requestAnimationFrame(() => latest.current());
  };

  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      pick: (pill) => {
        void native.current?.insertPills(
          [drawnPill(pill, repository, markOf)],
          toldWord(atWord.current),
        );
      },
      rewrite: (words) => void native.current?.rewriteWord(words, toldWord(atWord.current)),
      focus: () => void native.current?.focus(),
      blur: () => void native.current?.blur(),
      flush: () => {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        latest.current();
      },
    }),
    [repository, markOf],
  );

  // Note that the read-only head is no field, so nothing waits on it as the field it stands in for; it stands clear of the bar as the field's text view does, and in a page's list it stands at its own height, as the words read there.
  if (!ready && fitsWords)
    return (
      <View style={style}>
        <Markdown
          words={descriptionHead(value)}
          repository={repository}
          onOpenLink={openNoLink}
          headings
        />
      </View>
    );

  if (!ready)
    return (
      <ScrollView style={style} contentInsetAdjustmentBehavior="automatic" scrollEnabled={false}>
        <Markdown
          words={descriptionHead(value)}
          repository={repository}
          onOpenLink={openNoLink}
          headings
        />
      </ScrollView>
    );

  return (
    <>
      <NativeDocumentField
        ref={native}
        style={fitsWords ? [style, { height: height ?? FIT_LEAST }] : style}
        fitsWords={fitsWords}
        keepClear={keepClear}
        onHeight={fitsWords ? ({ nativeEvent }) => setHeight(nativeEvent.height) : undefined}
        value={handed.value}
        media={shelf?.held}
        comments={threaded?.marks}
        onCommentOpen={({ nativeEvent }) => threaded?.opens.get(nativeEvent.block)?.()}
        blockComment={anchored === undefined ? undefined : COMMENT_ACT}
        commentableBlocks={commentable}
        marked={marked}
        onOpenMarked={({ nativeEvent }) => comments?.onOpenMarked?.(nativeEvent.id)}
        onBlockComment={({ nativeEvent }) => {
          const span = anchored?.find((each) => each.block === nativeEvent.block);

          const place =
            span === undefined || comments === undefined
              ? undefined
              : commentPlace(comments.markdown, span);

          if (place !== undefined) comments?.onBlockComment(place);
        }}
        look={look}
        placeholder={placeholder}
        editable={editable}
        formats={FORMATS}
        comment={onComment === undefined ? undefined : COMMENT_ACT}
        onComment={onComment === undefined ? undefined : commented}
        testID={testID}
        onLinkAsk={onLinkAsk}
        onCaret={onCaret}
        onLines={onLines}
        onFocusChange={focusChanged}
        tapsToEdit={tapsToEdit}
        onOpenLink={({ nativeEvent }) => onOpenLink?.(nativeEvent.address)}
        onOpenMedia={({ nativeEvent }) => openMedia(nativeEvent.address, nativeEvent.alt)}
        onMediaElsewhere={onMediaElsewhere}
        onMediaFailed={onMediaFailed}
      />
      {shelf?.reads.map((each) => (
        <SourceReader key={each.address} read={each} onLanded={onLanded} />
      ))}
    </>
  );
}

/**
 * A document edited as rich text, as Notion edits a page: the app's native
 * document field (`document-field-native.ts`) draws each block of the
 * Markdown with no syntax (`@repo/features/document-blocks`), its pictures,
 * diagrams and tables as the read rows draw them where it is handed
 * `media`, any other block the phone cannot edit (HTML, a footnote) as a
 * card, and tells its lines back after each change; the document is written
 * from them (`writtenDocument`), each untouched block as its exact source,
 * so an agent's tables and diagrams survive a phone's edit. The field fills
 * the room it is given and scrolls, its words clear of the keyboard. Note
 * that its diagrams are drawn through one renderer around it, which holds
 * no web view until a diagram not drawn before asks for one.
 */
export function DocumentField(props: DocumentFieldProps) {
  return (
    <DiagramRenderer>
      <FieldWords {...props} />
    </DiagramRenderer>
  );
}
