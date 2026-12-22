import type { ProductKeySurface } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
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
import { type NativeSyntheticEvent, useColorScheme } from "react-native";
import {
  type CaretAtWord,
  type CaretBareContext,
  caretAtWord,
  caretBareContext,
  drawnPill,
  sameAtWord,
  sameBareContext,
  toldWord,
} from "./caret-at-word.js";
import { useChipMarkOf } from "./chip-mark.js";
import type { TakenWords } from "./composer-press.js";
import { FieldRowContext } from "./field-row.js";
import { keptItems, useKept } from "./kept.js";
import { type KeyField, KeyHeardContext } from "./key-heard.js";
import { useLinkStandings } from "./link-standings.js";
import {
  type BareMentionOffer,
  type FieldOffer,
  offerPressOf,
  useBareOfferTree,
} from "./offer-tree.js";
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
import { nativePillLook, pillGithubPages } from "./pill-look.js";
import { toneColor, useColors } from "./tokens/colors.js";

const NO_FILES: ReadonlySet<string> = new Set();

const NO_THUMBNAILS: ReadonlyMap<string, string> = new Map();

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

function thumbnailOf(pill: Pill, thumbnails: ReadonlyMap<string, string>): string | undefined {
  return pill.kind === PILL_KIND.FILE ? thumbnails.get(pill.name) : undefined;
}

export interface PillFieldHandle {
  readonly pick: (pill: Pill, word?: NativeWord | undefined) => void;
  readonly rewrite: (words: string) => void;
  readonly place: (pills: readonly Pill[]) => void;
  readonly take: () => Promise<TakenWords>;
  readonly focus: () => void;
  readonly blur: () => void;
}

interface PillFieldProps {
  readonly ref?: Ref<PillFieldHandle> | undefined;
  readonly value: string;
  readonly onChange: (markdown: string) => void;
  readonly files?: ReadonlySet<string> | undefined;
  readonly thumbnails?: ReadonlyMap<string, string> | undefined;
  readonly onPicturePress?: ((name: string) => void) | undefined;
  readonly onPastePictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  readonly repository?: string | null | undefined;
  readonly placeholder?: string | undefined;
  readonly placeholderInReplay?: boolean | undefined;
  readonly maxLines?: number | undefined;
  readonly editable?: boolean | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly onAtWord?: ((word: CaretAtWord | undefined) => void) | undefined;
  readonly onBareWord?: ((context: CaretBareContext | undefined) => void) | undefined;
  readonly bareHighlight?: NativeBareHighlight | undefined;
  readonly bareOffer?: BareMentionOffer | undefined;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly onHeight?: ((height: number) => void) | undefined;
  readonly offer?: FieldOffer | undefined;
  readonly keySurface?: ProductKeySurface | undefined;
  readonly testID?: string | undefined;
}

export function PillField({
  ref,
  value,
  onChange,
  files = NO_FILES,
  thumbnails = NO_THUMBNAILS,
  onPicturePress,
  onPastePictures,
  repository = null,
  placeholder,
  placeholderInReplay,
  maxLines,
  editable,
  autoFocus,
  onAtWord,
  onBareWord,
  bareHighlight,
  bareOffer,
  onFocusChange,
  onHeight,
  offer,
  keySurface,
  testID,
}: PillFieldProps) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const native = useRef<NativePillFieldDoors>(null);
  const focusedFirst = useRef(false);
  const newest = useRef(0);
  const told = useRef<{ markdown: string | undefined }>({ markdown: value });
  const atWord = useRef<CaretAtWord | undefined>(undefined);
  const bareWord = useRef<CaretBareContext | undefined>(undefined);

  const markOf = useChipMarkOf();

  const pages = useMemo(() => {
    const pills = typedPillRuns(value, files).flatMap((run) =>
      run.kind === PILL_RUN.PILL ? [run.pill] : [],
    );

    return pillGithubPages(pills, { repository, now: 0, zone: "UTC" });
  }, [value, files, repository]);

  const linkStanding = useLinkStandings(useKept(pages, keptItems));
  const keyHeard = useContext(KeyHeardContext);
  const keyField = useMemo((): KeyField => ({ surface: keySurface }), [keySurface]);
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

  const runsOf = useCallback(
    (markdown: string): NativeRun[] => {
      const reading = { repository, now: Date.now(), zone: readerZone() };

      const drawn = (pill: Pill) => ({
        pill: nativePillLook(
          pill,
          reading,
          (tone) => toneColor(colors, tone),
          dark,
          markOf,
          linkStanding,
          thumbnailOf(pill, thumbnails),
        ),
      });

      return typedPillRuns(markdown, files).map((run) =>
        run.kind === PILL_RUN.WORDS ? { text: run.text } : drawn(run.pill),
      );
    },
    [files, thumbnails, repository, colors, dark, markOf, linkStanding],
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
          word ?? toldWord(atWord.current),
        );
      },
      rewrite: (words) => void native.current?.rewriteWord(words, toldWord(atWord.current)),
      place: (pills) => {
        void native.current?.insertPills(
          pills.map((pill) =>
            drawnPill(
              pill,
              repository,
              (tone) => toneColor(colors, tone),
              dark,
              markOf,
              linkStanding,
              thumbnailOf(pill, thumbnails),
            ),
          ),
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
      focus: () => void native.current?.focus(),
      blur: () => void native.current?.blur(),
    }),
    [repository, thumbnails, colors, dark, markOf, linkStanding, runsOf, heard],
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
      pastesPictures={onPastePictures !== undefined}
      testID={testID}
      onWords={onWords}
      onPastePictures={({ nativeEvent }) => {
        const unreadable = Math.max(0, nativeEvent.dropped - nativeEvent.uris.length);

        if (nativeEvent.dropped > 0) onPastePictures?.(nativeEvent.uris, unreadable);
      }}
      onHeight={({ nativeEvent }) => {
        onHeight?.(nativeEvent.height);

        if (autoFocus !== true || focusedFirst.current) return;

        focusedFirst.current = true;
        void native.current?.focus();
      }}
      onFocusChange={({ nativeEvent }) => {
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
