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
  useColorScheme,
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
import { keptItems, useKept } from "./kept.js";
import { type LinkStandingOf, useLinkStandings } from "./link-standings.js";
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
import { nativePillLook, pillGithubPages } from "./pill-look.js";
import { ReplayPrivate } from "./replay-private.js";
import { askForWords, WORDS_KIND, type WordsAct } from "./system-asks.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { PRESS_SIZE } from "./tokens/space.js";

const REPLAY_FILL = { flex: 1 } as const;

const CARD_TITLE: Readonly<Record<LockedKind, string>> = {
  [LOCKED_KIND.TABLE]: "Table",
  [LOCKED_KIND.DIAGRAM]: "Diagram",
  [LOCKED_KIND.HTML]: "HTML",
  [LOCKED_KIND.OTHER]: "Block",
};

const CARD_DETAIL = "Edit on the desktop";

const CARD_DETAIL_MOST = 80;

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

function formatAct(action: WritingAction, act: FormatAct): NativeFormatAct {
  return { act, title: WRITING_SHORTCUTS[action].label, glyph: WRITING_GLYPH[action] };
}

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

const RAW_WORDS = { PICTURE: "Picture", BREAK: "Line break" } as const;

const UNNAMED_FILE = "Attachment";

const DIAGRAM_HEAD = "Diagram";

interface DrawnBlocks {
  readonly diagrams: ReadonlyMap<string, string>;
  readonly tables: ReadonlyMap<string, NativeTable>;
}

const NO_CODES: readonly string[] = [];

const FILE_SCHEME = "file://";

const NOTHING_LANDED: Landed = new Map();

const PICTURE_WORDS = /^!\[((?:\\.|[^\\\]])*)\]/u;

export interface DocumentMedia {
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  readonly fileAt: (written: string) => MarkdownFile | undefined;
}

const MARKS: ReadonlySet<string> = new Set(Object.values(INLINE_MARK));

export interface DocumentFieldHandle {
  readonly pick: (pill: Pill) => void;
  readonly rewrite: (words: string) => void;
  readonly focus: () => void;
  readonly blur: () => void;
  readonly flush: () => void;
}

interface DocumentFieldProps {
  readonly ref?: Ref<DocumentFieldHandle> | undefined;
  readonly value: string;
  readonly onChange: (markdown: string) => void;
  readonly files?: ReadonlySet<string> | undefined;
  readonly repository?: string | null | undefined;
  readonly placeholder?: string | undefined;
  readonly editable?: boolean | undefined;
  readonly onAtWord?: ((word: CaretAtWord | undefined) => void) | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string | undefined;
  readonly fitsWords?: boolean | undefined;
  readonly keepClear?: number | undefined;
  readonly media?: DocumentMedia | undefined;
  readonly comments?: DocumentComments | undefined;
  readonly tapsToEdit?: boolean | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly onComment?: ((commented: DocumentCommented) => void) | undefined;
}

export interface DocumentCommented {
  readonly from: number;
  readonly to: number;
  readonly quote: string;
  readonly text: string;
}

const COMMENT_ACT: NativeCommentAct = { title: "Comment", glyph: GLYPH.COMMENT };

interface Told {
  readonly markdown: string;
  readonly base: string;
  readonly lines: readonly FieldLine[];
  readonly written: readonly WrittenSpans[];
}

interface NativeToldEvent {
  readonly lines: readonly NativeToldLine[];
  readonly changes: number;
}

interface PendingLines {
  readonly told: NativeToldEvent;
  readonly base: string;
}

const NO_BLOCKS: readonly DocumentBlock[] = [];

const FIT_LEAST = PRESS_SIZE;

const NO_FILES: ReadonlySet<string> = new Set();

function openNoLink(): void {}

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

function pictureWords(source: string): string {
  return (PICTURE_WORDS.exec(source)?.[1] ?? "").replaceAll(/\\(.)/gu, "$1");
}

type LandedSource = {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
} | null;

type Landed = ReadonlyMap<string, { readonly source: LandedSource; readonly generation: number }>;

interface SourceRead {
  readonly address: string;
  readonly source: PictureById | RemotePicture;
  readonly picture: boolean;
}

interface MediaShelf {
  readonly held: readonly NativeMedia[];
  readonly reads: readonly SourceRead[];
}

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

function namedSource(
  address: string,
  media: DocumentMedia,
): { readonly ref: PictureRef | null | undefined; readonly picture: boolean } {
  const video = media.videoAt(address);

  return video === undefined
    ? { ref: media.pictureSource(address), picture: true }
    : { ref: video.source, picture: false };
}

function sourceRead(address: string, media: DocumentMedia): SourceRead | undefined {
  if (media.fileAt(address) !== undefined) return undefined;
  const { ref, picture } = namedSource(address, media);

  if (ref === null || ref === undefined || Predicate.isString(ref)) return undefined;

  if ("pictureId" in ref || (picture && ref.headers !== undefined)) {
    return { address, source: ref, picture };
  }

  return undefined;
}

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
    const label = alt.trim() === "" ? video.label : alt.trim();

    if (source === undefined) return { address, kind: MEDIA_KIND.READING, label };

    if (source === null) return { address, kind: MEDIA_KIND.UNREAD, label };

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

function landedAs(source: PictureSource | null): LandedSource {
  if (source === null) return null;

  return Predicate.isString(source) ? { uri: source } : source;
}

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

function fenceCode(source: string): string | undefined {
  const fence = markdownTree(source).children.find((node) => node.type === "code");

  return fence?.type === "code" ? fence.value : undefined;
}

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

function nativeRun(
  run: InlineRun,
  line: FieldLine,
  reading: MarkdownReading,
  markOf: ChipMarkOf,
  drawn: DrawnBlocks | undefined,
  linkStanding: LinkStandingOf,
  colors: BrandColors,
  dark: boolean,
): NativeDocumentRun {
  if (run.kind === INLINE_RUN.WORDS) return { text: run.text, marks: run.marks, link: run.link };

  if (run.kind === INLINE_RUN.PILL) {
    return {
      pill: nativePillLook(
        run.pill,
        reading,
        (tone) => toneColor(colors, tone),
        dark,
        markOf,
        linkStanding,
      ),
    };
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

const BLOCK_KINDS: ReadonlyMap<string, FieldLine["kind"]> = new Map(
  Object.values(BLOCK_KIND).map((kind) => [kind, kind]),
);

const LOCKED_KINDS: ReadonlyMap<string, LockedKind> = new Map(
  Object.values(LOCKED_KIND).map((kind) => [kind, kind]),
);

const LIST_MARKERS: ReadonlyMap<string, ListMarker> = new Map(
  Object.values(LIST_MARKER).map((marker) => [marker, marker]),
);

function toldLine(line: NativeToldLine, files: ReadonlySet<string>): FieldLine {
  return {
    ...line,
    kind: BLOCK_KINDS.get(line.kind) ?? BLOCK_KIND.PARAGRAPH,
    locked: line.locked === undefined ? undefined : LOCKED_KINDS.get(line.locked),
    marker: line.marker === undefined ? undefined : LIST_MARKERS.get(line.marker),
    runs: line.runs.map((run) => toldRun(run, files)),
  };
}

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
  onFocusChange,
  onComment,
}: DocumentFieldProps) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const native = useRef<NativeDocumentFieldDoors>(null);
  const linkAsking = useRef(false);
  const [height, setHeight] = useState<number | undefined>(undefined);

  const [seen, setSeen] = useState(0);
  const [told, setTold] = useState<Told | undefined>(undefined);
  const atWord = useRef<CaretAtWord | undefined>(undefined);

  const own = told !== undefined && told.markdown === value;
  const base = own ? told.base : value;
  const [ready, setReady] = useState(() => markdownTreeKept(value));

  useEffect(() => {
    if (ready) return;
    const frame = requestAnimationFrame(() => setReady(true));

    return () => cancelAnimationFrame(frame);
  }, [ready]);

  const read = useMemo(
    () => (ready ? documentBlocks(base, files) : NO_BLOCKS),
    [ready, base, files],
  );

  const markOf = useChipMarkOf();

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

  const laid = useMemo(() => (own ? told.lines : fieldLines(read)), [own, told, read]);

  const pages = useMemo(() => {
    const pills = laid.flatMap((line) =>
      line.runs.flatMap((run) => (run.kind === INLINE_RUN.PILL ? [run.pill] : [])),
    );

    return pillGithubPages(pills, { repository, now: 0, zone: "UTC" });
  }, [laid, repository]);

  const linkStanding = useLinkStandings(useKept(pages, keptItems));

  const handed = useMemo(() => {
    const reading = { repository, now: Date.now(), zone: readerZone() };

    const lines = laid.map(
      (line): NativeDocumentLine => ({
        ...line,
        runs: line.runs.map((run) =>
          nativeRun(run, line, reading, markOf, drawn, linkStanding, colors, dark),
        ),
      }),
    );

    return { markdown: base, value: { lines, seen } };
  }, [laid, base, repository, seen, markOf, drawn, linkStanding, colors, dark]);

  const [landed, setLanded] = useState(NOTHING_LANDED);

  const onLanded = useCallback((address: string, source: LandedSource) => {
    setLanded((before) => {
      const held = before.get(address);

      return held !== undefined && sameSource(held.source, source)
        ? before
        : new Map(before).set(address, { source, generation: (held?.generation ?? 0) + 1 });
    });
  }, []);

  const shelf = useMemo(
    () =>
      media === undefined || drawn === undefined
        ? undefined
        : blocksMedia(read, media, drawn, diagramOf, landed),
    [media, drawn, read, diagramOf, landed],
  );

  const opened = useMemo(
    (): WrittenSpans => ({ markdown: base, spans: readSpans(read) }),
    [base, read],
  );

  const anchored = useMemo(
    (): readonly BlockSpan[] | undefined =>
      comments === undefined
        ? undefined
        : anchoredSpans(comments.markdown, opened, own ? told.written : []),
    [comments, opened, own, told],
  );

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

  const viewPictures = usePicturesView();
  const openKept = useKeptOpen();

  const openMedia = (address: string, alt: string) => {
    const file = media?.fileAt(address);

    if (file !== undefined) {
      const name = alt.trim() === "" ? UNNAMED_FILE : alt.trim();
      openKept?.({ kind: KEPT_KIND.FILE, source: file.source, name, mediaType: file.mediaType });

      return;
    }

    const source = peekPicture(media?.pictureSource(address));

    if (source == null || viewPictures === undefined) return;
    viewPictures(
      [{ source: pictureUri(source), title: alt, subtitle: undefined, caption: undefined }],
      0,
    );
  };

  const onMediaElsewhere = ({ nativeEvent }: NativeSyntheticEvent<{ readonly address: string }>) =>
    media?.videoAt(nativeEvent.address)?.onOpenElsewhere?.();

  const pictureEvents = usePictureEvents();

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

  const onLinkAsk = ({ nativeEvent }: NativeSyntheticEvent<{ readonly address: string }>) => {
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

  const focusChanged = ({ nativeEvent }: NativeSyntheticEvent<{ readonly focused: boolean }>) => {
    if (!nativeEvent.focused && linkAsking.current) return;
    onFocusChange?.(nativeEvent.focused);
  };

  const pending = useRef<PendingLines | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  const write = (): string | undefined => {
    frame.current = undefined;
    const held = pending.current;

    if (held === undefined) return undefined;
    pending.current = undefined;
    const { told } = held;

    if (held.base !== handed.markdown) {
      setSeen(told.changes);

      return undefined;
    }

    const edited = editedBlocks(told.lines.map((line) => toldLine(line, files)));
    const pieces = writtenPieces(handed.markdown, edited, files, read);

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

  const latest = useRef(write);

  useEffect(() => {
    latest.current = write;
  });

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
          [
            drawnPill(
              pill,
              repository,
              (tone) => toneColor(colors, tone),
              dark,
              markOf,
              linkStanding,
            ),
          ],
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
    [repository, colors, dark, markOf, linkStanding],
  );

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
      <ReplayPrivate style={fitsWords ? [style, { height: height ?? FIT_LEAST }] : style}>
        <NativeDocumentField
          ref={native}
          style={REPLAY_FILL}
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
      </ReplayPrivate>
      {shelf?.reads.map((each) => (
        <SourceReader key={each.address} read={each} onLanded={onLanded} />
      ))}
    </>
  );
}

export function DocumentField(props: DocumentFieldProps) {
  return (
    <DiagramRenderer>
      <FieldWords {...props} />
    </DiagramRenderer>
  );
}
