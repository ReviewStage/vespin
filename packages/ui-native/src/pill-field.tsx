import type { ProductKeySurface } from "@repo/features/analytics";
import { writtenMarkers } from "@repo/features/file-marker";
import {
  PILL_KIND,
  PILL_RUN,
  type Pill,
  typedPillRuns,
  typedRunsMarkdown,
} from "@repo/features/pill-words";
import {
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { NativeSyntheticEvent } from "react-native";
import {
  type CaretAtWord,
  type CaretBareContext,
  caretAtWord,
  caretBareContext,
  sameAtWord,
  sameBareContext,
  toldWord,
} from "./caret-at-word.js";
import type { TakenWords } from "./composer-press.js";
import { FieldRowContext } from "./field-row.js";
import type { DroppedPictures } from "./interactions.js";
import { FocusHeardContext, type KeyField, KeyHeardContext } from "./key-heard.js";
import { lentFocus } from "./lent-focus.js";
import {
  type BareMentionOffer,
  type FieldOffer,
  offerPressOf,
  useBareOfferTree,
} from "./offer-tree.js";
import { useDrawnPill } from "./pill-drawn.js";
import {
  type NativeBareHighlight,
  NativePillField,
  type NativePillFieldDoors,
  type NativeRun,
  type NativeToldRun,
  type NativeValue,
  type NativeWord,
  type NativeWords,
} from "./pill-field-native.js";
import type { PillStill } from "./pill-look.js";
import { useColors } from "./tokens/colors.js";

const NO_FILES: ReadonlySet<string> = new Set();

const NO_STILLS: ReadonlyMap<string, string> = new Map();

function toldMarkdown(runs: readonly NativeToldRun[]): string {
  return typedRunsMarkdown(
    runs.map((run) =>
      "pill" in run
        ? { kind: PILL_RUN.PILL, pill: run.pill }
        : { kind: PILL_RUN.WORDS, text: run.text },
    ),
  );
}

function mayHoldUnparsedPill(runs: readonly NativeToldRun[], hasFiles: boolean): boolean {
  for (const run of runs) {
    if ("pill" in run) continue;

    if (run.text.includes("\\[") || (run.text.includes("[@") && run.text.includes("]("))) {
      return true;
    }

    if (hasFiles && run.text.includes("[") && run.text.includes("]")) return true;
  }

  return false;
}

const EMPTIED = {
  runs: [],
  before: "",
  after: "",
  bareBefore: "",
  bareAfter: "",
  caret: 0,
  selected: false,
} as const;

function stillOf(
  pill: Pill,
  thumbnails: ReadonlyMap<string, string>,
  videos: ReadonlyMap<string, string>,
): PillStill | undefined {
  if (pill.kind !== PILL_KIND.FILE) return undefined;
  const thumbnail = thumbnails.get(pill.name);

  if (thumbnail !== undefined) return { thumbnail };
  const video = videos.get(pill.name);

  return video === undefined ? undefined : { video };
}

export interface PillFieldHandle {
  readonly pick: (pill: Pill, word?: NativeWord | undefined) => void;
  readonly rewrite: (words: string) => void;
  readonly place: (pills: readonly Pill[]) => void;
  readonly take: () => Promise<TakenWords>;
  readonly lendFocus: () => () => void;
  readonly focus: () => void;
  readonly blur: () => void;
}

interface PillFieldProps {
  readonly ref?: Ref<PillFieldHandle> | undefined;
  readonly value: string;
  readonly onChange: (markdown: string) => void;
  readonly files?: ReadonlySet<string> | undefined;
  readonly thumbnails?: ReadonlyMap<string, string> | undefined;
  readonly videos?: ReadonlyMap<string, string> | undefined;
  readonly onPicturePress?: ((name: string) => void) | undefined;
  readonly onPastePictures?: ((pictures: Promise<DroppedPictures>) => void) | undefined;
  readonly repository?: string | null | undefined;
  readonly placeholder?: string | undefined;
  readonly placeholderInReplay?: boolean | undefined;
  readonly maxLines?: number | undefined;
  readonly editable?: boolean | undefined;
  readonly hidden?: boolean | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly onAtWord?: ((word: CaretAtWord | undefined) => void) | undefined;
  readonly onBareWord?: ((context: CaretBareContext | undefined) => void) | undefined;
  readonly bareHighlight?: NativeBareHighlight | undefined;
  readonly bareOffer?: BareMentionOffer | undefined;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly offer?: FieldOffer | undefined;
  readonly keySurface?: ProductKeySurface | undefined;
  readonly testID?: string | undefined;
}

export function PillField({
  ref,
  value,
  onChange,
  files = NO_FILES,
  thumbnails = NO_STILLS,
  videos = NO_STILLS,
  onPicturePress,
  onPastePictures,
  repository = null,
  placeholder,
  placeholderInReplay,
  maxLines,
  editable,
  hidden = false,
  autoFocus,
  onAtWord,
  onBareWord,
  bareHighlight,
  bareOffer,
  onFocusChange,
  offer,
  keySurface,
  testID,
}: PillFieldProps) {
  const colors = useColors();
  const native = useRef<NativePillFieldDoors>(null);
  const focusedFirst = useRef(false);
  const [focus] = useState(lentFocus);
  const laidOut = useRef(false);
  const newest = useRef(0);
  const told = useRef<{ markdown: string | undefined }>({ markdown: value });
  const atWord = useRef<CaretAtWord | undefined>(undefined);
  const bareWord = useRef<CaretBareContext | undefined>(undefined);

  const pills = useMemo(
    () =>
      typedPillRuns(value, files).flatMap((run) => (run.kind === PILL_RUN.PILL ? [run.pill] : [])),
    [value, files],
  );

  const drawnPill = useDrawnPill(pills, repository);
  const keyHeard = useContext(KeyHeardContext);
  const keyField = useMemo((): KeyField => ({ surface: keySurface }), [keySurface]);
  const focusHeard = useContext(FocusHeardContext);

  useEffect(() => () => focusHeard?.(false, performance.now(), keyField), [focusHeard, keyField]);

  const fieldRow = useContext(FieldRowContext);
  const heldRow = useRef(fieldRow);

  useLayoutEffect(() => {
    heldRow.current = fieldRow;
  });

  useEffect(() => () => heldRow.current?.heard(false), []);

  const letGo = fieldRow?.letGo === true;

  useEffect(() => {
    if (letGo) void native.current?.blur();
  }, [letGo]);

  const focusFirst = useCallback(() => {
    if (autoFocus !== true || !laidOut.current || focusedFirst.current) return;

    focusedFirst.current = true;
    void native.current?.focus();
  }, [autoFocus]);

  useEffect(focusFirst, [focusFirst]);

  const runsOf = useCallback(
    (markdown: string): NativeRun[] =>
      typedPillRuns(markdown, files).map((run) =>
        run.kind === PILL_RUN.WORDS
          ? { text: run.text }
          : { pill: drawnPill(run.pill, stillOf(run.pill, thumbnails, videos)) },
      ),
    [files, thumbnails, videos, drawnPill],
  );

  const handedRunsOf = useRef(runsOf);
  const [handed, setHanded] = useState<NativeValue>(() => ({ runs: runsOf(value), seen: 0 }));
  const [syncAsk, setSyncAsk] = useState(0);

  useLayoutEffect(() => {
    if (value === told.current.markdown && runsOf === handedRunsOf.current) return;
    told.current = { markdown: value };
    handedRunsOf.current = runsOf;
    setHanded({ runs: runsOf(value), seen: newest.current });
  }, [value, runsOf, syncAsk]);

  const look = useMemo(
    () => ({
      text: colors.TEXT,
      placeholder: colors.TEXT_MUTED,
      tint: colors.TEXT,
      pillFill: colors.FILL_STRONG,
      pillWords: colors.TEXT,
      pillGlyph: colors.TEXT_MUTED,
    }),
    [colors.TEXT, colors.TEXT_MUTED, colors.FILL_STRONG],
  );

  const heard = (words: NativeWords) => {
    if (words.changes < newest.current) return;
    newest.current = words.changes;

    if (words.runs !== undefined) {
      const markdown = toldMarkdown(words.runs);
      const previous = told.current.markdown;
      const changed = markdown !== previous;
      const unparsed = mayHoldUnparsedPill(words.runs, files.size > 0);
      const multiChar = previous !== undefined && Math.abs(markdown.length - previous.length) > 1;
      told.current = { markdown: unparsed ? undefined : markdown };

      if (words.typedAt !== undefined) keyHeard?.(words.typedAt, keyField);

      if (changed) onChange(markdown);

      if (unparsed || multiChar) setSyncAsk((count) => count + 1);
    }

    const word = caretAtWord(words);

    if (!sameAtWord(word, atWord.current)) {
      atWord.current = word;
      onAtWord?.(word);
    }

    const bare = word === undefined ? caretBareContext(words) : undefined;

    if (!sameBareContext(bare, bareWord.current)) {
      bareWord.current = bare;
      onBareWord?.(bare);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      pick: (pill, word) => {
        void native.current?.insertPills([drawnPill(pill)], word ?? toldWord(atWord.current));
      },
      rewrite: (words) => void native.current?.rewriteWord(words, toldWord(atWord.current)),
      place: (pills) => {
        void native.current?.insertPills(
          pills.map((pill) => drawnPill(pill, stillOf(pill, thumbnails, videos))),
          undefined,
        );
      },
      take: async () => {
        const field = native.current;
        const taken = await field?.take();

        if (field === null || field === undefined || taken === undefined) {
          return { words: "", giveBack: () => undefined };
        }

        heard({ ...EMPTIED, changes: taken.changes });
        const words = toldMarkdown(taken.runs);

        return {
          words,
          giveBack: () => {
            if (words === "") return;
            heard({ ...EMPTIED, runs: taken.runs, changes: taken.changes });
            void field.putBack(runsOf(words));
          },
        };
      },
      lendFocus: () =>
        focus.lend({
          blur: () => void native.current?.blur(),
          focus: () => void native.current?.focus(),
        }),
      focus: () => void native.current?.focus(),
      blur: () => void native.current?.blur(),
    }),
    [thumbnails, videos, drawnPill, runsOf, heard, focus],
  );

  const onPillPress = ({ nativeEvent }: NativeSyntheticEvent<{ readonly markdown: string }>) => {
    const [marker] = writtenMarkers(nativeEvent.markdown);

    if (marker !== undefined) onPicturePress?.(marker.name);
  };

  const bareOfferJson = useBareOfferTree(bareOffer);

  const onWords = ({ nativeEvent: words }: NativeSyntheticEvent<NativeWords>) => heard(words);

  return (
    <NativePillField
      ref={native}
      value={handed}
      look={look}
      placeholder={placeholder}
      placeholderInReplay={placeholderInReplay}
      maxLines={maxLines}
      editable={editable}
      accessibilityElementsHidden={hidden}
      pastesPictures={onPastePictures !== undefined}
      testID={testID}
      onWords={onWords}
      onPastePictures={({ nativeEvent }) => {
        const { paste, pasted } = nativeEvent;
        const reading = native.current?.pastedPictures(paste);

        if (reading === undefined) return;

        onPastePictures?.(
          reading.then((uris) => ({ uris, unreadable: Math.max(0, pasted - uris.length) })),
        );
      }}
      onHeight={() => {
        laidOut.current = true;
        focusFirst();
      }}
      onFocusChange={({ nativeEvent, timeStamp }) => {
        focusHeard?.(nativeEvent.focused, timeStamp, keyField);

        if (!focus.tells(nativeEvent.focused)) return;
        fieldRow?.heard(nativeEvent.focused);
        onFocusChange?.(nativeEvent.focused);
      }}
      onPillPress={onPillPress}
      offer={offer?.trees.offer}
      offerBare={offer?.trees.bare}
      bareHighlight={bareHighlight}
      bareOffer={bareOfferJson}
      onBareOffer={({ nativeEvent }) => bareOffer?.pick(nativeEvent.id)}
      onOffer={({ nativeEvent }) => {
        const press = offerPressOf(nativeEvent);

        if (press !== undefined) offer?.onPress(press);
      }}
    />
  );
}
