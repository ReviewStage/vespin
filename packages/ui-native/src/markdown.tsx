import { CODE_ROW, type CodeRow, type FenceRow } from "@repo/features/code-fence";
import { readerZone } from "@repo/features/date-mention";
import { ENTITY_KIND, entityWordHeard } from "@repo/features/entity-kind";
import { LINK_MENU_WORDS } from "@repo/features/link-menu-words";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { ALERT_KIND, ALERT_TITLE, type AlertKind } from "@repo/features/markdown-alert";
import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { heldChipName } from "@repo/features/place-chip-model";
import type { RecordingMark } from "@repo/features/recording-wire";
import type { ReplyButtonLink } from "@repo/features/reply-button-wire";
import { Predicate } from "effect";
import { SymbolView } from "expo-symbols";
import {
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityActionEvent,
  ActivityIndicator,
  PixelRatio,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  type TextLayoutEvent,
  type TextStyle,
  useColorScheme,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useScaledSize, useSizeScale } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { ChipMarkView, ChipSymbol, useChipMarkOf } from "./chip-mark.js";
import { type ChipMark, type ChipMarkOf, entityFound } from "./chip-mark-model.js";
import { useChipNames } from "./chip-names.js";
import { useChipPullRequest } from "./chip-pull-requests.js";
import { chipStanding, type StandingLook } from "./chip-standing-model.js";
import { ContextMenu } from "./context-menu.js";
import { DiagramBlock, DiagramRenderer } from "./diagram.js";
import { type ExcerptRow, excerptGutter, excerptRowHeard } from "./diff-excerpt-model.js";
import { DraftCard } from "./draft-card.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { FileChip } from "./file-chip.js";
import { ALERT_GLYPH, GLYPH, glyphSymbol } from "./glyph.js";
import {
  HeldMenu,
  PictureSetProvider,
  useKeeping,
  useKeptActs,
  useLeadActs,
  usePicturesView,
  usePictureView,
} from "./held-menu.js";
import { inlineChipDrop } from "./inline-chip-model.js";
import { KEPT_KIND, type Kept } from "./keep-model.js";
import { LinkCard } from "./link-card.js";
import {
  COLUMN_ALIGN,
  type ColumnAlign,
  heardLine,
  LINK_TARGET,
  type LinkTarget,
  lineLinkCard,
  lineWords,
  linkCardLine,
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownBlock,
  type MarkdownChip,
  type MarkdownRun,
  type MarkdownSuggestion,
  type MarkedWords,
  markdownBlocks,
} from "./markdown-model.js";
import { MediaBox } from "./media-box.js";
import { MediaCaption } from "./media-caption.js";
import { MediaFailed } from "./media-failed.js";
import { COLUMN_BOUNDS, type MediaBounds, type MediaSize, mediaFrame } from "./media-frame.js";
import { NativeText as Text } from "./native-text.js";
import {
  LoaderImage,
  PICTURE_FIT,
  type PictureRef,
  peekPicture,
  pictureUri,
  usePictureRef,
} from "./picture-source.js";
import { HOLD_UNDER_MENU, Press } from "./press.js";
import { useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import { type PreviewTree, previewTree, pullRequestChipPreview } from "./row-preview-model.js";
import {
  SUGGESTION_LOOK,
  SUGGESTION_SENT_WORDS,
  type SuggestionLook,
  suggestionHeard,
} from "./suggestion-look.js";
import {
  type BrandColors,
  clearOf,
  type StatusTone,
  toneColor,
  useColors,
} from "./tokens/colors.js";
import {
  CARD_SIZE,
  LAYOUT_SIZE,
  LINK_CARD_SIZE,
  MARK_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  RULED_WORDS_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { MONOSPACE_FONT, PROSE_SIZE, ROLE_SIZE, TEXT_SIZE } from "./tokens/type.js";
import { Video } from "./video.js";

const HEADING_LOOK: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, TextStyle>> = {
  1: { fontSize: TEXT_SIZE.TITLE_3, fontWeight: "600" },
  2: { fontSize: TEXT_SIZE.HEADLINE, fontWeight: "600" },
  3: { fontSize: PROSE_SIZE, fontWeight: "600" },
  4: { fontSize: PROSE_SIZE, fontWeight: "600" },
  5: { fontSize: PROSE_SIZE, fontWeight: "600" },
  6: { fontSize: PROSE_SIZE, fontWeight: "600" },
};

const TEXT_ALIGN: Readonly<Record<ColumnAlign, TextStyle["textAlign"]>> = {
  [COLUMN_ALIGN.START]: "left",
  [COLUMN_ALIGN.CENTER]: "center",
  [COLUMN_ALIGN.END]: "right",
};

const COLUMN_WIDTH = LAYOUT_SIZE.TABLE_COLUMN;

const EDGE_FADE = SPACE.S6;

const EDGE_SLACK = 1;

const SCROLL_EDGE = { START: "left", END: "right" } as const;

type ScrollEdge = (typeof SCROLL_EDGE)[keyof typeof SCROLL_EDGE];

const THUMBNAIL_LIFT = SPACE_OFF_GRID.S0_5;

const THUMBNAIL_CORNER = RADIUS_OFF_GRID.BADGE;

const PICTURE_CHIP_HINT = {
  OPENS: "Opens full screen",
  READS_AGAIN: "Reads the picture again",
} as const;

const MARKER_WIDTH = 1.4;

const BULLET = { SIZE: 0.34, MIDDLE: 0.69, INSET: 0.2 } as const;

const BLOCK_GAP = { BLOCK: 1, UNDER_HEADING: 0.25, RULE: 1.5, ITEM: 0.25 } as const;

const NESTED_GAP = 0.5;

type FirstLine = {
  readonly baseline: number;
  readonly xHeight: number;
  readonly capHeight: number;
};

type OnFirstLine = ((line: FirstLine) => void) | undefined;

const ROW_TINT_ALPHA = "24";

const GUTTER_TINT_ALPHA = "3d";

const QUOTE_RULE = MARK_SIZE.QUOTE_RULE;

export const QUOTE_INSET = RULED_WORDS_INSET;

const styles = StyleSheet.create({
  marker: { position: "absolute", left: 0, top: 0 },
  quote: { borderLeftWidth: QUOTE_RULE, paddingLeft: SPACE_OFF_GRID.S2_5 },
  well: {
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    paddingVertical: SPACE_OFF_GRID.S2_5,
    overflow: "hidden",
  },
  wellLines: { paddingHorizontal: SPACE_OFF_GRID.S2_5 },
  wellTitle: { paddingHorizontal: SPACE_OFF_GRID.S2_5, paddingBottom: SPACE.S1 },
  rows: { alignSelf: "flex-start", minWidth: "100%" },
  codeRow: { paddingHorizontal: SPACE_OFF_GRID.S2_5 },
  excerptRow: { flexDirection: "row", borderLeftWidth: MARK_SIZE.CHANGE_BAR },
  excerptGutter: { paddingHorizontal: SPACE.S2, fontVariant: ["tabular-nums"] },
  excerptCode: { paddingHorizontal: SPACE.S2 },
  excerptFill: { flex: 1 },
  table: {
    alignSelf: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    overflow: "hidden",
  },
  fade: { position: "absolute", top: 0, bottom: 0, width: EDGE_FADE, pointerEvents: "none" },
  row: { flexDirection: "row" },
  cell: { paddingHorizontal: SPACE_OFF_GRID.S2_5, paddingVertical: SPACE_OFF_GRID.S1_5 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S1,
    borderRadius: RADIUS.S,
    paddingLeft: SPACE.S1,
    paddingRight: SPACE_OFF_GRID.S1_5,
  },
  picture: { width: "100%", borderRadius: RADIUS_OFF_GRID.BLOCK },
  captioned: { gap: SPACE.S1 },
  pending: { alignItems: "center", justifyContent: "center" },
  pictureChip: { paddingLeft: SPACE_OFF_GRID.S0_5, borderWidth: StyleSheet.hairlineWidth },
  measured: { alignSelf: "stretch" },
  alertTitle: { flexDirection: "row", alignItems: "center", gap: SPACE.S1, marginBottom: SPACE.S1 },
  summary: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  summaryWords: { flexShrink: 1 },
});

function chipDrop(drawing: Drawing, markSide: number, edge = 0): ViewStyle {
  const drop = inlineChipDrop({
    lineSize: drawing.lineSize,
    labelSize: ROLE_SIZE.ROW_LINE,
    markSide,
    edge,
    fontScale: drawing.fontScale,
    pixelRatio: PixelRatio.get(),
  });

  return { transform: [{ translateY: drop }] };
}

interface NamedChips {
  readonly blocks: readonly MarkdownBlock[];
  readonly chips: ReadonlyMap<MarkdownChip, string>;
}

const NO_NAMED_CHIPS: ReadonlyMap<MarkdownChip, string> = new Map();

const NO_LINK_CARDS: ReadonlyMap<MarkdownBlock, MarkdownChip> = new Map();

interface Drawing {
  readonly colors: BrandColors;
  readonly fontScale: number;
  readonly prose: TextStyle;
  readonly lineSize: number;
  readonly lineWidth: number;
  readonly openLink: (address: string) => void;
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  readonly pictureSize: (written: string) => MediaSize | undefined;
  readonly onRetryPicture: ((written: string) => void) | undefined;
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  readonly fileAt: (written: string) => MarkdownFile | undefined;
  readonly headings: boolean;
  readonly linkStanding: (page: string) => LinkStanding | undefined;
  readonly markOf: ChipMarkOf;
  readonly heardNamed: (chip: MarkdownChip) => string | undefined;
  readonly onNamed: (chip: MarkdownChip, heard: string) => void;
  readonly suggestion: (link: ReplyButtonLink, words: string) => SuggestionLook | undefined;
  readonly wordPicture: (name: string) => MarkdownWordPicture | undefined;
  readonly viewPictures: ReturnType<typeof usePicturesView>;
  readonly listDepth?: number | undefined;
  readonly openMarked: ((id: string) => void) | undefined;
  readonly linkCards: ReadonlyMap<MarkdownBlock, MarkdownChip>;
}

function standingLook(chip: MarkdownChip, drawing: Drawing): StandingLook | undefined {
  return chipStanding(chip, drawing.linkStanding);
}

function chipHeard(chip: MarkdownChip, drawing: Drawing): string {
  return standingLook(chip, drawing)?.heard ?? drawing.heardNamed(chip) ?? chip.heard;
}

function useChipMenu(
  target: LinkTarget,
  onOpen: (() => void) | undefined,
): readonly LongPressGroup[] {
  const keeping = useKeeping();

  if (target.kind === LINK_TARGET.NONE || onOpen === undefined || keeping === undefined) return [];

  const { href } = target;

  return [
    [
      {
        label: LINK_MENU_WORDS.OPEN,
        symbol: GLYPH.OPEN_EXTERNALLY,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: onOpen,
      },
      {
        label: LINK_MENU_WORDS.COPY,
        symbol: GLYPH.LINK,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => keeping.copyWords(href),
      },
    ],
  ];
}

function useChipPreview(
  chip: MarkdownChip,
  drawing: Drawing,
  onOpen: (() => void) | undefined,
): { readonly tree: PreviewTree; readonly onPress: () => void } | undefined {
  const synced = useChipPullRequest(chip.github);
  const scale = useSizeScale();
  const dark = useColorScheme() === "dark";

  if (chip.github === undefined || onOpen === undefined) return undefined;
  const { colors } = drawing;

  const preview = pullRequestChipPreview({
    page: chip.github,
    written: chip.written,
    standing: drawing.linkStanding(chip.github),
    synced,
  });

  if (preview === undefined) return undefined;
  const tone = (each: StatusTone) => toneColor(colors, each);
  const look = { colors, tone, scale, dark, pixelRatio: PixelRatio.get() };

  return { tree: previewTree(preview, look), onPress: onOpen };
}

function open(target: LinkTarget, drawing: Drawing): (() => void) | undefined {
  switch (target.kind) {
    case LINK_TARGET.PLACE:
    case LINK_TARGET.WEB:
      return () => drawing.openLink(target.href);
    case LINK_TARGET.NONE:
      return undefined;
  }
}

type NamedChip = Pick<MarkdownChip, "name" | "heard" | "of"> & { readonly mark?: ChipMark };

function useNamedChip(chip: MarkdownChip): NamedChip {
  const workspace = chip.target.kind === LINK_TARGET.PLACE ? chip.target.workspace : undefined;
  const { names: known, foundTaskId, mark } = useChipNames(chip.of, workspace);
  const of = chip.of === undefined ? undefined : entityFound(chip.of, foundTaskId);
  const held = mark === undefined ? { of } : { of, mark };

  if (known === undefined || chip.of === undefined) return { ...chip, ...held };
  const name = heldChipName(chip.of, chip.name, chip.bare === true, known);

  if (name === chip.name) return { ...chip, ...held };
  const word = entityWordHeard(chip.entity, name);

  return { name, heard: word === undefined ? name : `${word} ${name}`, ...held };
}

function MentionChip({
  chip,
  drawing,
}: {
  readonly chip: MarkdownChip;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const onPress = open(chip.target, drawing);
  const size = ROLE_SIZE.ROW_LINE;
  const standing = standingLook(chip, drawing);
  const named = useNamedChip(chip);
  const { onNamed } = drawing;

  const heardNow = named.heard;

  useEffect(() => onNamed(chip, heardNow), [chip, heardNow, onNamed]);
  const heard = standing?.heard ?? named.heard;
  const name = standing?.name ?? named.name;
  const menu = useChipMenu(chip.target, onPress);
  const preview = useChipPreview(chip, drawing, onPress);

  const mark =
    standing === undefined && named.of !== undefined
      ? (named.mark ?? drawing.markOf(named.of))
      : undefined;

  const markSize = size * fontScale;

  return (
    <View style={chipDrop(drawing, markSize)}>
      <ContextMenu
        key={chip.target.kind === LINK_TARGET.NONE ? undefined : chip.target.href}
        groups={menu}
        title={preview === undefined ? name : undefined}
        preview={preview}
        corner={RADIUS.S}
      >
        <Press
          {...HOLD_UNDER_MENU}
          onPress={onPress}
          disabled={onPress === undefined}
          accessibilityRole={onPress === undefined ? "text" : "link"}
          accessibilityLabel={heard}
          style={[
            styles.chip,
            {
              maxWidth: drawing.lineWidth,
              backgroundColor: colors.FILL_STRONG,
            },
          ]}
        >
          {mark === undefined ? (
            <ChipSymbol
              glyph={standing?.glyph ?? ENTITY_GLYPH[chip.entity]}
              size={markSize}
              color={standing === undefined ? colors.TEXT_MUTED : toneColor(colors, standing.tone)}
            />
          ) : (
            <ChipMarkView mark={mark} size={markSize} colors={colors} />
          )}
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, fontSize: size, color: colors.TEXT, fontWeight: "500" }}
          >
            {name}
          </Text>
        </Press>
      </ContextMenu>
    </View>
  );
}

function MentionCard({
  chip,
  drawing,
}: {
  readonly chip: MarkdownChip;
  readonly drawing: Drawing;
}) {
  const { colors } = drawing;
  const onPress = open(chip.target, drawing);
  const standing = standingLook(chip, drawing);
  const named = useNamedChip(chip);
  const menu = useChipMenu(chip.target, onPress);
  const preview = useChipPreview(chip, drawing, onPress);
  const glyph = useScaledSize(LINK_CARD_SIZE.GLYPH);
  const name = standing?.name ?? named.name;

  const mark =
    standing === undefined && named.of !== undefined
      ? (named.mark ?? drawing.markOf(named.of))
      : undefined;

  return (
    <ContextMenu
      key={chip.target.kind === LINK_TARGET.NONE ? undefined : chip.target.href}
      groups={menu}
      title={preview === undefined ? name : undefined}
      preview={preview}
      corner={CARD_SIZE.RADIUS}
    >
      <LinkCard
        tile={
          mark === undefined ? (
            <ChipSymbol
              glyph={standing?.glyph ?? ENTITY_GLYPH[chip.entity]}
              size={glyph}
              color={standing === undefined ? colors.TEXT_MUTED : toneColor(colors, standing.tone)}
            />
          ) : (
            <ChipMarkView mark={mark} size={glyph} colors={colors} />
          )
        }
        title={name}
        line={linkCardLine(chip)}
        heard={standing?.heard ?? named.heard}
        onPress={onPress}
      />
    </ContextMenu>
  );
}

function linkCardsOf(
  blocks: readonly MarkdownBlock[],
  drawn: boolean,
): ReadonlyMap<MarkdownBlock, MarkdownChip> {
  if (!drawn) return NO_LINK_CARDS;

  return new Map(
    blocks.flatMap((block) => {
      const chip = block.kind === MARKDOWN_BLOCK.PARAGRAPH ? lineLinkCard(block.runs) : undefined;

      return chip === undefined ? [] : [[block, chip] as const];
    }),
  );
}

function PictureChip({ name, drawing }: { readonly name: string; readonly drawing: Drawing }) {
  const { colors, fontScale } = drawing;
  const picture = drawing.wordPicture(name);
  const source = usePictureRef(picture?.source);
  const drawn = useRef<ComponentRef<typeof View>>(null);
  const show = usePictureView(source == null ? source : pictureUri(source), name, drawn);
  const unread = source === null;
  const onPress = unread ? picture?.onRetry : show;
  const markSize = ROLE_SIZE.ROW_LINE * fontScale;
  const side = Math.ceil(markSize) + THUMBNAIL_LIFT;
  const thumbnail = { width: side, height: side, borderRadius: THUMBNAIL_CORNER };

  return (
    <View style={chipDrop(drawing, side, StyleSheet.hairlineWidth)}>
      <Press
        onPress={onPress}
        disabled={onPress === undefined}
        accessibilityRole="imagebutton"
        accessibilityLabel={unread ? unreadWords(name) : name}
        accessibilityHint={
          onPress === undefined
            ? undefined
            : unread
              ? PICTURE_CHIP_HINT.READS_AGAIN
              : PICTURE_CHIP_HINT.OPENS
        }
        testID="markdown-picture-chip"
        style={[
          styles.chip,
          styles.pictureChip,
          {
            maxWidth: drawing.lineWidth,
            backgroundColor: colors.FILL_STRONG,
            borderColor: colors.CHIP_EDGE,
          },
        ]}
      >
        {source != null ? (
          <LoaderImage drawn={drawn} source={source} fit={PICTURE_FIT.COVER} style={thumbnail} />
        ) : (
          <View style={[thumbnail, styles.pending]}>
            <ChipSymbol
              glyph={unread ? GLYPH.FAILED : GLYPH.IMAGE}
              size={markSize}
              color={colors.TEXT_MUTED}
            />
          </View>
        )}
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontSize: ROLE_SIZE.ROW_LINE,
            color: colors.TEXT,
            fontWeight: "500",
          }}
        >
          {name}
        </Text>
      </Press>
    </View>
  );
}

const SUGGESTION_SYMBOL = GLYPH.SUGGEST;

function SuggestionChip({
  look,
  drawing,
}: {
  readonly look: SuggestionLook;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const size = ROLE_SIZE.ROW_LINE;
  const offered = look.look === SUGGESTION_LOOK.OFFERED;

  return (
    <View style={chipDrop(drawing, size * fontScale)}>
      <Press
        onPress={look.onPress}
        accessibilityRole="button"
        accessibilityLabel={suggestionHeard(look)}
        style={[
          styles.chip,
          {
            maxWidth: drawing.lineWidth,
            backgroundColor: colors.FILL_STRONG,
          },
        ]}
      >
        <ChipSymbol
          glyph={offered ? SUGGESTION_SYMBOL : ENTITY_GLYPH[ENTITY_KIND.AGENT]}
          size={size * fontScale}
          color={colors.TEXT_MUTED}
        />
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, fontSize: size, color: colors.TEXT, fontWeight: "500" }}
        >
          {offered ? look.label : look.name}
        </Text>
        {offered ? null : (
          <>
            <ChipSymbol
              glyph={SUGGESTION_SYMBOL}
              size={size * fontScale}
              color={colors.TEXT_MUTED}
            />
            <Text numberOfLines={1} style={{ fontSize: size, color: colors.TEXT_MUTED }}>
              {SUGGESTION_SENT_WORDS[look.suggests]}
            </Text>
          </>
        )}
      </Press>
    </View>
  );
}

function SuggestionLink({
  suggestion,
  drawing,
}: {
  readonly suggestion: MarkdownSuggestion;
  readonly drawing: Drawing;
}) {
  const onPress = open(suggestion.target, drawing);

  return (
    <Text
      onPress={onPress}
      accessibilityRole={onPress === undefined ? "text" : "link"}
      style={{ color: drawing.colors.TEXT_BODY, textDecorationLine: "underline" }}
    >
      {suggestion.words}
    </Text>
  );
}

function wordStyle(run: Extract<MarkdownRun, { kind: typeof MARKDOWN_RUN.WORDS }>): TextStyle {
  return {
    ...(run.strong && { fontWeight: "600" }),
    ...(run.emphasis && { fontStyle: "italic" }),
    ...(run.struck && { textDecorationLine: "line-through" }),
  };
}

function Runs({
  runs,
  drawing,
}: {
  readonly runs: readonly MarkdownRun[];
  readonly drawing: Drawing;
}) {
  return runs.map((run, at) => <RunView key={at} run={run} drawing={drawing} />);
}

interface MarkedLook {
  readonly style?: TextStyle;
  readonly onPress?: () => void;
}

function markedLook(marked: string | undefined, drawing: Drawing, struck = false): MarkedLook {
  const { openMarked, colors } = drawing;

  if (marked === undefined || openMarked === undefined) return {};

  return {
    style: {
      textDecorationLine: struck ? "underline line-through" : "underline",
      textDecorationColor: colors.ATTENTION,
    },
    onPress: () => openMarked(marked),
  };
}

function RunView({ run, drawing }: { readonly run: MarkdownRun; readonly drawing: Drawing }) {
  const { colors } = drawing;

  switch (run.kind) {
    case MARKDOWN_RUN.WORDS: {
      const look = markedLook(run.marked, drawing, run.struck);

      return (
        <Text style={[wordStyle(run), look.style]} onPress={look.onPress}>
          {run.text}
        </Text>
      );
    }

    case MARKDOWN_RUN.CODE: {
      const look = markedLook(run.marked, drawing);

      return (
        <Text
          style={[
            {
              fontFamily: MONOSPACE_FONT,
              fontSize: ROLE_SIZE.ROW_LINE,
              backgroundColor: colors.FILL_STRONG,
            },
            look.style,
          ]}
          onPress={look.onPress}
        >
          {run.text}
        </Text>
      );
    }

    case MARKDOWN_RUN.LINK: {
      const onPress = open(run.target, drawing);

      return (
        <Text
          onPress={onPress}
          accessibilityRole={onPress === undefined ? "text" : "link"}
          style={{ color: colors.TEXT_BODY, textDecorationLine: "underline" }}
        >
          <Runs runs={run.runs} drawing={drawing} />
        </Text>
      );
    }

    case MARKDOWN_RUN.CHIP:
      return <MentionChip chip={run.chip} drawing={drawing} />;
    case MARKDOWN_RUN.PICTURE:
      return <PictureChip name={run.name} drawing={drawing} />;
    case MARKDOWN_RUN.SUGGESTION: {
      const look = drawing.suggestion(run.suggestion.link, run.suggestion.words);

      return look === undefined ? (
        <SuggestionLink suggestion={run.suggestion} drawing={drawing} />
      ) : (
        <SuggestionChip look={look} drawing={drawing} />
      );
    }

    case MARKDOWN_RUN.BREAK:
      return <Text>{"\n"}</Text>;
  }
}

function suggestionRunHeard(suggestion: MarkdownSuggestion, drawing: Drawing): string {
  const look = drawing.suggestion(suggestion.link, suggestion.words);

  return look === undefined ? suggestion.words : suggestionHeard(look);
}

function lineHeard(runs: readonly MarkdownRun[], drawing: Drawing): string | undefined {
  return heardLine(
    runs,
    (chip) => chipHeard(chip, drawing),
    (suggestion) => suggestionRunHeard(suggestion, drawing),
  );
}

interface MarkdownAfter {
  readonly words: string;
  readonly heard?: string | undefined;
  readonly onPress?: (() => void) | undefined;
}

type LineOpening = {
  readonly name: string;
  readonly label: string;
  readonly onOpen: () => void;
  readonly thread?: string | undefined;
};

const OPEN_WORD = "Open";

const OPEN_COMMENT_WORDS = "Open comment on";

function lineOpenings(runs: readonly MarkdownRun[], drawing: Drawing): readonly LineOpening[] {
  const openings: LineOpening[] = [];
  collectOpenings(runs, runs, drawing, openings);

  return openings;
}

function collectOpenings(
  runs: readonly MarkdownRun[],
  line: readonly MarkdownRun[],
  drawing: Drawing,
  openings: LineOpening[],
): void {
  for (const run of runs) {
    if (
      (run.kind === MARKDOWN_RUN.WORDS || run.kind === MARKDOWN_RUN.CODE) &&
      run.marked !== undefined
    ) {
      const { marked } = run;
      const { openMarked } = drawing;

      if (openMarked !== undefined && !openings.some((opening) => opening.thread === marked)) {
        openings.push({
          name: `open-${openings.length}`,
          label: `${OPEN_COMMENT_WORDS} ${markedText(line, marked)}`,
          onOpen: () => openMarked(marked),
          thread: marked,
        });
      }
    }

    if (run.kind === MARKDOWN_RUN.CHIP) {
      const onOpen = open(run.chip.target, drawing);

      if (onOpen !== undefined) {
        openings.push({
          name: `open-${openings.length}`,
          label: `${OPEN_WORD} ${chipHeard(run.chip, drawing)}`,
          onOpen,
        });
      }
    } else if (run.kind === MARKDOWN_RUN.PICTURE) {
      const ref = drawing.wordPicture(run.name)?.source;
      const view = drawing.viewPictures;

      if (ref != null && view !== undefined) {
        openings.push({
          name: `open-${openings.length}`,
          label: `${OPEN_WORD} ${run.name}`,
          onOpen: () => {
            const source = peekPicture(ref);

            if (source != null) {
              view(
                [
                  {
                    source: pictureUri(source),
                    title: run.name,
                    subtitle: undefined,
                    caption: undefined,
                  },
                ],
                0,
              );
            }
          },
        });
      }
    } else if (run.kind === MARKDOWN_RUN.SUGGESTION) {
      const look = drawing.suggestion(run.suggestion.link, run.suggestion.words);
      const onOpen = look === undefined ? open(run.suggestion.target, drawing) : look.onPress;
      const label = suggestionRunHeard(run.suggestion, drawing);

      if (onOpen !== undefined && label !== "") {
        openings.push({ name: `open-${openings.length}`, label: `${OPEN_WORD} ${label}`, onOpen });
      }
    } else if (run.kind === MARKDOWN_RUN.LINK) {
      const onOpen = open(run.target, drawing);
      const heard = lineHeard(run.runs, drawing);
      const words = heard ?? runsText(run.runs, drawing);

      if (onOpen !== undefined && words !== "") {
        openings.push({ name: `open-${openings.length}`, label: `${OPEN_WORD} ${words}`, onOpen });
      }

      collectOpenings(run.runs, line, drawing, openings);
    }
  }
}

function markedText(runs: readonly MarkdownRun[], thread: string): string {
  const words = (inside: readonly MarkdownRun[]): string =>
    inside
      .map((run) => {
        if (run.kind === MARKDOWN_RUN.LINK) return words(run.runs);

        return (run.kind === MARKDOWN_RUN.WORDS || run.kind === MARKDOWN_RUN.CODE) &&
          run.marked === thread
          ? run.text
          : "";
      })
      .join("");

  return words(runs).trim();
}

function runText(run: MarkdownRun, drawing: Drawing): string {
  switch (run.kind) {
    case MARKDOWN_RUN.WORDS:
    case MARKDOWN_RUN.CODE:
      return run.text;
    case MARKDOWN_RUN.LINK:
      return runsText(run.runs, drawing);
    case MARKDOWN_RUN.CHIP:
      return chipHeard(run.chip, drawing);
    case MARKDOWN_RUN.SUGGESTION:
      return suggestionRunHeard(run.suggestion, drawing);
    case MARKDOWN_RUN.PICTURE:
      return run.name;
    case MARKDOWN_RUN.BREAK:
      return " ";
    default: {
      const unknown: never = run;
      throw new Error(`A run of no kind a line draws: ${JSON.stringify(unknown)}`);
    }
  }
}

function runsText(runs: readonly MarkdownRun[], drawing: Drawing): string {
  return runs.map((run) => runText(run, drawing)).join("");
}

function firstLineOf(onFirstLine: (line: FirstLine) => void) {
  return (event: TextLayoutEvent) => {
    const first = event.nativeEvent.lines[0];

    if (first === undefined) return;

    onFirstLine({
      baseline: first.y + first.ascender,
      xHeight: first.xHeight,
      capHeight: first.capHeight,
    });
  };
}

function Line({
  runs,
  drawing,
  style,
  heading,
  onFirstLine,
  after,
}: {
  readonly runs: readonly MarkdownRun[];
  readonly drawing: Drawing;
  readonly style?: TextStyle | undefined;
  readonly heading?: boolean | undefined;
  readonly onFirstLine?: OnFirstLine;
  readonly after?: MarkdownAfter | undefined;
}) {
  const openings = lineOpenings(runs, drawing);
  const heard = lineHeard(runs, drawing);
  const lined = { ...drawing, lineSize: style?.fontSize ?? drawing.lineSize };
  const leading = lineLeading(drawing.prose, style);

  const actions =
    openings.length === 0
      ? {}
      : {
          accessibilityActions: openings.map(({ name, label }) => ({ name, label })),
          onAccessibilityAction: (event: AccessibilityActionEvent) =>
            openings.find((opening) => opening.name === event.nativeEvent.actionName)?.onOpen(),
        };

  return (
    <Text
      accessibilityLabel={
        heard === undefined || after === undefined ? heard : `${heard} ${after.words}`
      }
      {...(heading === true ? { accessibilityRole: "header" as const } : {})}
      {...actions}
      {...(onFirstLine === undefined ? {} : { onTextLayout: firstLineOf(onFirstLine) })}
      style={[drawing.prose, style, leading]}
    >
      <Runs runs={runs} drawing={lined} />
      {after === undefined ? null : (
        <Text
          onPress={after.onPress}
          accessibilityRole={after.onPress === undefined ? "text" : "button"}
          style={{ fontSize: ROLE_SIZE.TIME, color: drawing.colors.TEXT_MUTED }}
        >
          {` ${after.words}`}
        </Text>
      )}
    </Text>
  );
}

const TASK_BOX_HEARD = { DONE: "Done", OPEN: "Not done" } as const;

const BULLET_MARK = { DISC: "disc", RING: "ring", SQUARE: "square" } as const;

type BulletMark = (typeof BULLET_MARK)[keyof typeof BULLET_MARK];

const BULLET_MARKS: readonly BulletMark[] = [
  BULLET_MARK.DISC,
  BULLET_MARK.RING,
  BULLET_MARK.SQUARE,
];

const RING_LINE = 0.16;

const SQUARE_SHARE = 0.84;

function Marker({
  checked,
  number,
  firstLine,
  drawing,
}: {
  readonly checked: boolean | undefined;
  readonly number: number | undefined;
  readonly firstLine: FirstLine | undefined;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const width = PROSE_SIZE * MARKER_WIDTH * fontScale;
  const size = PROSE_SIZE * fontScale;

  const centerOn = (height: number, middle: (line: FirstLine) => number, fallback: number) =>
    firstLine === undefined ? fallback : Math.max(0, middle(firstLine) - height / 2);

  if (checked !== undefined) {
    return (
      <View
        style={{
          width,
          paddingTop: centerOn(size, (line) => line.baseline - line.capHeight / 2, 2 * fontScale),
        }}
        accessible
        accessibilityRole="checkbox"
        accessibilityLabel={checked ? TASK_BOX_HEARD.DONE : TASK_BOX_HEARD.OPEN}
        accessibilityState={{ checked }}
      >
        <SymbolView
          name={glyphSymbol(checked ? GLYPH.BOX_TICKED : GLYPH.BOX)}
          size={size}
          tintColor={checked ? colors.ACCENT : colors.TEXT_MUTED}
        />
      </View>
    );
  }

  if (number === undefined) {
    const dot = size * BULLET.SIZE;
    const mark = BULLET_MARKS[(drawing.listDepth ?? 0) % BULLET_MARKS.length] ?? BULLET_MARK.DISC;
    const ring = Math.max(1, dot * RING_LINE);

    return (
      <View
        style={{
          width,
          alignItems: "flex-end",
          paddingTop: centerOn(
            dot,
            (line) => line.baseline - line.xHeight / 2,
            size * BULLET.MIDDLE - dot / 2,
          ),
          paddingRight: size * BULLET.INSET,
        }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View
          style={
            mark === BULLET_MARK.RING
              ? {
                  width: dot,
                  height: dot,
                  borderRadius: dot / 2,
                  borderWidth: ring,
                  borderColor: colors.TEXT_MUTED,
                }
              : mark === BULLET_MARK.SQUARE
                ? {
                    width: dot * SQUARE_SHARE,
                    height: dot * SQUARE_SHARE,
                    margin: (dot * (1 - SQUARE_SHARE)) / 2,
                    backgroundColor: colors.TEXT_MUTED,
                  }
                : {
                    width: dot,
                    height: dot,
                    borderRadius: dot / 2,
                    backgroundColor: colors.TEXT_MUTED,
                  }
          }
        />
      </View>
    );
  }

  return <ItemNumber number={number} width={width} firstLine={firstLine} drawing={drawing} />;
}

function ItemNumber({
  number,
  width,
  firstLine,
  drawing,
}: {
  readonly number: number;
  readonly width: number;
  readonly firstLine: FirstLine | undefined;
  readonly drawing: Drawing;
}) {
  const [own, setOwn] = useState<number | undefined>(undefined);

  const drop =
    firstLine === undefined || own === undefined ? 0 : Math.max(0, firstLine.baseline - own);

  return (
    <View style={{ paddingTop: drop }}>
      <Text
        onTextLayout={firstLineOf((line) => setOwn(line.baseline))}
        style={{
          width,
          fontSize: PROSE_SIZE,
          color: drawing.colors.TEXT_MUTED,
          textAlign: "right",
        }}
      >
        {`${number}.`}
      </Text>
    </View>
  );
}

function ListView({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.LIST }>;
  readonly drawing: Drawing;
}) {
  const indent = PROSE_SIZE * MARKER_WIDTH * drawing.fontScale + SPACE.S1;

  const itemGap = PROSE_SIZE * BLOCK_GAP.ITEM * drawing.fontScale;

  return (
    <View style={{ gap: itemGap }}>
      {block.items.map((item, at) => (
        <ListItem
          key={at}
          item={item}
          number={block.start === undefined ? undefined : block.start + at}
          indent={indent}
          drawing={drawing}
        />
      ))}
    </View>
  );
}

function ListItem({
  item,
  number,
  indent,
  drawing,
}: {
  readonly item: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.LIST }>["items"][number];
  readonly number: number | undefined;
  readonly indent: number;
  readonly drawing: Drawing;
}) {
  const [firstLine, setFirstLine] = useState<FirstLine | undefined>(undefined);

  const onFirstLine = (line: FirstLine) =>
    setFirstLine((held) =>
      held !== undefined &&
      held.baseline === line.baseline &&
      held.xHeight === line.xHeight &&
      held.capHeight === line.capHeight
        ? held
        : line,
    );

  return (
    <View style={{ paddingLeft: indent }}>
      <View style={item.blocks.length === 0 ? { marginLeft: -indent } : styles.marker}>
        <Marker checked={item.checked} number={number} firstLine={firstLine} drawing={drawing} />
      </View>
      <Blocks
        blocks={item.blocks}
        drawing={{
          ...drawing,
          lineWidth: drawing.lineWidth - indent,
          listDepth: (drawing.listDepth ?? 0) + 1,
        }}
        gap={NESTED_GAP}
        onFirstLine={onFirstLine}
      />
    </View>
  );
}

function EdgeFade({ ground, side }: { readonly ground: string; readonly side: ScrollEdge }) {
  return (
    <View
      style={[
        styles.fade,
        side === SCROLL_EDGE.START ? { left: 0 } : { right: 0 },
        { backgroundImage: `linear-gradient(to ${side}, ${clearOf(ground)}, ${ground})` },
      ]}
    />
  );
}

function SidewaysScroll({
  ground,
  lines,
  children,
}: {
  readonly ground?: string | undefined;
  readonly lines?: ViewStyle | undefined;
  readonly children: ReactNode;
}) {
  const scroller = useRef<ScrollViewInstance>(null);
  const [card, setCard] = useState(0);
  const [content, setContent] = useState(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const wider = card > 0 && content > card + EDGE_SLACK;

  useEffect(() => {
    if (wider) scroller.current?.flashScrollIndicators();
  }, [wider]);

  return (
    <View>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator
        scrollEventThrottle={32}
        contentContainerStyle={lines}
        onLayout={(event) => setCard(event.nativeEvent.layout.width)}
        onContentSizeChange={(width) => setContent(width)}
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          setAtStart(contentOffset.x <= EDGE_SLACK);
          setAtEnd(contentOffset.x + layoutMeasurement.width >= contentSize.width - EDGE_SLACK);
        }}
      >
        {children}
      </ScrollView>
      {ground === undefined || !wider || atStart ? null : (
        <EdgeFade ground={ground} side={SCROLL_EDGE.START} />
      )}
      {ground === undefined || !wider || atEnd ? null : (
        <EdgeFade ground={ground} side={SCROLL_EDGE.END} />
      )}
    </View>
  );
}

function TableView({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.TABLE }>;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const [widths, setWidths] = useState<readonly number[]>([]);

  const measured = (column: number, width: number) =>
    setWidths((held) => {
      if ((held[column] ?? 0) >= width) return held;
      const wider = [...held];
      wider[column] = width;

      return wider;
    });

  return (
    <View style={[styles.table, { borderColor: colors.CHIP_EDGE }]}>
      <SidewaysScroll>
        <View>
          {block.rows.map((row, rowAt) => (
            <View
              key={rowAt}
              style={[
                styles.row,
                rowAt === 0
                  ? { backgroundColor: colors.WELL }
                  : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.CHIP_EDGE },
              ]}
            >
              {row.map((cell, columnAt) => (
                <View
                  key={columnAt}
                  onLayout={(event) => measured(columnAt, event.nativeEvent.layout.width)}
                  style={[
                    styles.cell,
                    {
                      minWidth: COLUMN_WIDTH.MIN * fontScale,
                      maxWidth: COLUMN_WIDTH.MAX * fontScale,
                    },
                    (widths[columnAt] ?? 0) > 0 ? { width: widths[columnAt] } : {},
                  ]}
                >
                  <Line
                    runs={cell}
                    drawing={drawing}
                    style={{
                      fontSize: ROLE_SIZE.ROW_LINE,
                      textAlign: TEXT_ALIGN[block.align[columnAt] ?? COLUMN_ALIGN.START],
                      ...(rowAt === 0 && { fontWeight: "600", color: colors.TEXT }),
                    }}
                  />
                </View>
              ))}
            </View>
          ))}
        </View>
      </SidewaysScroll>
    </View>
  );
}

function rowTint(kind: CodeRow, colors: BrandColors): string | undefined {
  if (kind === CODE_ROW.ADDED) return `${colors.COMPLETE}${ROW_TINT_ALPHA}`;

  return kind === CODE_ROW.REMOVED ? `${colors.DANGER}${ROW_TINT_ALPHA}` : undefined;
}

function gutterTint(kind: CodeRow, colors: BrandColors): string | undefined {
  if (kind === CODE_ROW.ADDED) return `${colors.COMPLETE}${GUTTER_TINT_ALPHA}`;

  return kind === CODE_ROW.REMOVED ? `${colors.DANGER}${GUTTER_TINT_ALPHA}` : undefined;
}

function CodeView({
  text,
  title,
  rows,
  drawing,
}: {
  readonly text: string;
  readonly title?: string | undefined;
  readonly rows?: readonly FenceRow[] | undefined;
  readonly drawing: Drawing;
}) {
  const { colors } = drawing;
  const face = { fontFamily: MONOSPACE_FONT, fontSize: ROLE_SIZE.TIME, color: colors.TEXT };

  return (
    <View style={[styles.well, { backgroundColor: colors.WELL }]}>
      {title === undefined ? null : (
        <Text style={[styles.wellTitle, { fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }]}>
          {title}
        </Text>
      )}
      {rows === undefined ? (
        <SidewaysScroll ground={colors.WELL} lines={styles.wellLines}>
          <Text selectable style={face}>
            {text}
          </Text>
        </SidewaysScroll>
      ) : (
        <SidewaysScroll ground={colors.WELL}>
          <View style={styles.rows}>
            {rows.map((row, at) => (
              <Text
                key={`${at}`}
                selectable
                style={[face, styles.codeRow, { backgroundColor: rowTint(row.kind, colors) }]}
              >
                {row.text === "" ? " " : row.text}
              </Text>
            ))}
          </View>
        </SidewaysScroll>
      )}
    </View>
  );
}

const ROW_MARK = {
  [CODE_ROW.ADDED]: "+",
  [CODE_ROW.REMOVED]: "-",
  [CODE_ROW.CONTEXT]: " ",
} as const satisfies Record<CodeRow, string>;

export type { ExcerptRow };

export function DiffExcerpt({ rows }: { readonly rows: readonly ExcerptRow[] }) {
  const colors = useColors();
  const face = { fontFamily: MONOSPACE_FONT, fontSize: ROLE_SIZE.TIME, color: colors.TEXT };

  const gutterFace = {
    fontFamily: MONOSPACE_FONT,
    fontSize: ROLE_SIZE.TIME,
    color: colors.TEXT_MUTED,
  };

  const gutter = excerptGutter(rows);

  return (
    <View style={[styles.well, { backgroundColor: colors.WELL }]}>
      <SidewaysScroll ground={colors.WELL}>
        <View style={styles.rows}>
          {rows.map((row, at) => (
            <View
              key={`${at}`}
              style={[
                styles.excerptRow,
                {
                  borderLeftColor: row.lit ? colors.ACCENT : "transparent",
                },
              ]}
            >
              {gutter === undefined ? null : (
                <Text
                  accessibilityElementsHidden
                  style={[
                    gutterFace,
                    styles.excerptGutter,
                    { backgroundColor: gutterTint(row.kind, colors) },
                  ]}
                >
                  {gutter.rows[at]}
                </Text>
              )}
              <Text
                selectable
                accessibilityLabel={excerptRowHeard(row)}
                style={[
                  face,
                  styles.excerptFill,
                  gutter === undefined ? styles.codeRow : styles.excerptCode,
                  { backgroundColor: rowTint(row.kind, colors) },
                ]}
              >
                {`${ROW_MARK[row.kind]}${row.text}`}
              </Text>
            </View>
          ))}
        </View>
      </SidewaysScroll>
    </View>
  );
}

function unreadWords(alt: string): string {
  return `${alt.trim() === "" ? "This picture" : alt} ${MEDIA_READ_WORDS.COULD_NOT_READ}`;
}

type PictureProps = {
  readonly source: PictureRef | null | undefined;
  readonly alt: string;
  readonly caption?: string | undefined;
  readonly tileAspect?: number | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly fill?: boolean | undefined;
  readonly size?: MediaSize | undefined;
  readonly bounds?: MediaBounds | undefined;
};

export function Quote({ children }: { readonly children: ReactNode }) {
  const colors = useColors();

  return <View style={[styles.quote, { borderColor: colors.CHIP_EDGE }]}>{children}</View>;
}

export function Picture({
  source: ref,
  alt,
  caption,
  tileAspect,
  onRetry,
  fill = false,
  size,
  bounds,
}: PictureProps) {
  const colors = useColors();
  const source = usePictureRef(ref);
  const [natural, setNatural] = useState<MediaSize | undefined>(undefined);
  const [boxWidth, setBoxWidth] = useState<number | undefined>(undefined);
  const heard = alt === "" ? "Picture" : alt;

  const uri = source == null ? source : pictureUri(source);

  const kept: Kept | undefined =
    uri == null ? undefined : { kind: KEPT_KIND.PICTURE, source: uri, name: heard };

  const acts = useKeptActs(kept);
  const lead = useLeadActs();
  const drawn = useRef<ComponentRef<typeof View>>(null);
  const show = usePictureView(uri, heard, drawn, caption === "" ? undefined : caption);

  const known = source === null ? undefined : (size ?? natural);
  const frame = tileAspect === undefined ? mediaFrame(known, bounds) : undefined;

  const well = [
    styles.picture,
    { aspectRatio: tileAspect ?? frame?.aspectRatio, backgroundColor: colors.WELL },
  ];

  if (source === undefined) {
    return (
      <MediaBox frame={frame}>
        <View style={[well, styles.pending]} accessible accessibilityLabel={heard}>
          <ActivityIndicator color={colors.TEXT_MUTED} />
        </View>
      </MediaBox>
    );
  }

  if (source === null) {
    return (
      <MediaBox frame={frame}>
        <HeldMenu acts={lead}>
          <MediaFailed
            line={MEDIA_READ_WORDS.PICTURE_FAILED}
            heard={unreadWords(alt)}
            onRetry={onRetry}
            style={well}
          />
        </HeldMenu>
      </MediaBox>
    );
  }

  return (
    <MediaBox frame={frame}>
      <View
        style={styles.measured}
        onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}
      >
        {boxWidth === undefined ? (
          <View style={well} accessible accessibilityLabel={heard} />
        ) : (
          <HeldMenu acts={acts} width={boxWidth}>
            <Press
              onPress={show}
              disabled={source == null}
              accessibilityRole="imagebutton"
              accessibilityLabel={heard}
              accessibilityHint="Opens full screen"
              testID="markdown-picture"
            >
              <LoaderImage
                drawn={drawn}
                source={source}
                fit={fill ? PICTURE_FIT.COVER : PICTURE_FIT.CONTAIN}
                onSize={(width, height) => {
                  if (width > 0 && height > 0) setNatural({ width, height });
                }}
                style={well}
              />
            </Press>
          </HeldMenu>
        )}
      </View>
    </MediaBox>
  );
}

const UNNAMED_FILE = "Attachment";

function PictureBlock({
  source,
  alt,
  caption,
  drawing,
}: {
  readonly source: string;
  readonly alt: string;
  readonly caption: string | undefined;
  readonly drawing: Drawing;
}) {
  const file = drawing.fileAt(source);

  if (file !== undefined) {
    return (
      <FileChip
        name={alt.trim() === "" ? UNNAMED_FILE : alt.trim()}
        mediaType={file.mediaType}
        source={file.source}
        size={file.size}
      />
    );
  }

  const video = drawing.videoAt(source);

  if (video === undefined) {
    const retry = drawing.onRetryPicture;

    return (
      <Picture
        source={drawing.pictureSource(source)}
        alt={alt}
        caption={caption}
        size={drawing.pictureSize(source)}
        onRetry={retry === undefined ? undefined : () => retry(source)}
      />
    );
  }

  const label = alt.trim() === "" ? video.label : alt;

  if (video.audio === true) {
    const played = video.source == null || Predicate.isString(video.source) ? video.source : null;

    return <AudioClip source={played} label={label} onRetry={video.onRetry} />;
  }

  return (
    <Video
      source={video.source}
      label={label}
      marks={video.marks}
      onOpenElsewhere={video.onOpenElsewhere}
      onRetry={video.onRetry}
    />
  );
}

function CaptionedMedia({
  caption,
  children,
}: {
  readonly caption: string | undefined;
  readonly children: ReactElement;
}) {
  if (caption === undefined) return children;

  return (
    <View style={styles.captioned}>
      {children}
      <MediaCaption caption={caption} />
    </View>
  );
}

const ALERT_INK = {
  [ALERT_KIND.NOTE]: "WORKING",
  [ALERT_KIND.TIP]: "COMPLETE",
  [ALERT_KIND.IMPORTANT]: "MERGED",
  [ALERT_KIND.WARNING]: "ATTENTION",
  [ALERT_KIND.CAUTION]: "DANGER_TEXT",
} as const satisfies Record<AlertKind, keyof BrandColors>;

function AlertView({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.ALERT }>;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const ink = colors[ALERT_INK[block.alert]];

  return (
    <View style={[styles.quote, { borderColor: ink }]}>
      <View style={styles.alertTitle}>
        <SymbolView
          name={glyphSymbol(ALERT_GLYPH[block.alert])}
          size={ROLE_SIZE.ROW_LINE * fontScale}
          tintColor={ink}
          accessibilityElementsHidden
        />
        <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600", color: ink }}>
          {ALERT_TITLE[block.alert]}
        </Text>
      </View>
      <Blocks
        blocks={block.blocks}
        drawing={{ ...drawing, lineWidth: drawing.lineWidth - QUOTE_INSET }}
        gap={NESTED_GAP}
      />
    </View>
  );
}

const DETAILS_HEARD = { HINT: "Shows or hides what it folds" } as const;

function DetailsView({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.DETAILS }>;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const [open, setOpen] = useState(false);
  const chevron = ROLE_SIZE.TIME * fontScale;

  return (
    <View>
      <Press
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={lineWords(block.summary)}
        accessibilityState={{ expanded: open }}
        accessibilityHint={DETAILS_HEARD.HINT}
        style={styles.summary}
      >
        <SymbolView
          name={glyphSymbol(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
          size={chevron}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <View style={styles.summaryWords}>
          <Line runs={block.summary} drawing={drawing} style={{ fontWeight: "600" }} />
        </View>
      </Press>
      {open ? (
        <View style={{ marginTop: PROSE_SIZE * NESTED_GAP * fontScale }}>
          <Blocks blocks={block.blocks} drawing={drawing} gap={NESTED_GAP} />
        </View>
      ) : null}
    </View>
  );
}

function BlockView({
  block,
  drawing,
  onFirstLine,
  after,
}: {
  readonly block: MarkdownBlock;
  readonly drawing: Drawing;
  readonly onFirstLine?: OnFirstLine;
  readonly after?: MarkdownAfter | undefined;
}) {
  const { colors } = drawing;

  switch (block.kind) {
    case MARKDOWN_BLOCK.HEADING:
      return (
        <Line
          runs={block.runs}
          drawing={drawing}
          style={{ ...HEADING_LOOK[block.level], color: colors.TEXT }}
          heading={drawing.headings}
          onFirstLine={onFirstLine}
        />
      );
    case MARKDOWN_BLOCK.PARAGRAPH: {
      const card = drawing.linkCards.get(block);

      return card === undefined ? (
        <Line runs={block.runs} drawing={drawing} onFirstLine={onFirstLine} after={after} />
      ) : (
        <MentionCard chip={card} drawing={drawing} />
      );
    }

    case MARKDOWN_BLOCK.LIST:
      return <ListView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.QUOTE:
      return (
        <Quote>
          <Blocks
            blocks={block.blocks}
            drawing={{ ...drawing, lineWidth: drawing.lineWidth - QUOTE_INSET }}
            gap={NESTED_GAP}
          />
        </Quote>
      );
    case MARKDOWN_BLOCK.ALERT:
      return <AlertView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.TABLE:
      return <TableView key={drawing.fontScale} block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.CODE:
      return <CodeView text={block.text} title={block.title} rows={block.rows} drawing={drawing} />;
    case MARKDOWN_BLOCK.DIAGRAM:
      return (
        <DiagramBlock
          code={block.code}
          codeView={<CodeView text={block.code} drawing={drawing} />}
          picture={(picture, alt) => (
            <Picture
              source={picture?.source}
              alt={alt}
              size={picture?.size}
              bounds={COLUMN_BOUNDS}
            />
          )}
        />
      );
    case MARKDOWN_BLOCK.DRAFT:
      return <DraftCard draft={block.draft} onOpenLink={drawing.openLink} />;
    case MARKDOWN_BLOCK.RULE:
      return (
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.CHIP_EDGE }} />
      );
    case MARKDOWN_BLOCK.PICTURE:
      return (
        <CaptionedMedia caption={block.caption}>
          <PictureBlock
            source={block.source}
            alt={block.alt}
            caption={block.caption}
            drawing={drawing}
          />
        </CaptionedMedia>
      );
    case MARKDOWN_BLOCK.DETAILS:
      return <DetailsView block={block} drawing={drawing} />;
  }
}

function gapOver(block: MarkdownBlock, before: MarkdownBlock | undefined, gap: number): number {
  if (before === undefined) return 0;

  if (block.kind === MARKDOWN_BLOCK.RULE || before.kind === MARKDOWN_BLOCK.RULE) {
    return BLOCK_GAP.RULE;
  }

  return before.kind === MARKDOWN_BLOCK.HEADING ? BLOCK_GAP.UNDER_HEADING : gap;
}

function Blocks({
  blocks,
  drawing,
  gap = BLOCK_GAP.BLOCK,
  onFirstLine,
  after,
}: {
  readonly blocks: readonly MarkdownBlock[];
  readonly drawing: Drawing;
  readonly gap?: number;
  readonly onFirstLine?: OnFirstLine;
  readonly after?: MarkdownAfter | undefined;
}): ReactNode {
  return blocks.map((block, at) => (
    <View
      key={at}
      style={{ marginTop: PROSE_SIZE * gapOver(block, blocks[at - 1], gap) * drawing.fontScale }}
    >
      <BlockView
        block={block}
        drawing={drawing}
        onFirstLine={at === 0 ? onFirstLine : undefined}
        after={at === blocks.length - 1 ? after : undefined}
      />
    </View>
  ));
}

export const MARKDOWN_LOOK = {
  MESSAGE: "message",
  CONVERSATION: "conversation",
  LINE: "line",
  STEPPED_BACK: "stepped-back",
} as const;

export type MarkdownLook = (typeof MARKDOWN_LOOK)[keyof typeof MARKDOWN_LOOK];

function lineLeading(prose: TextStyle, style: TextStyle | undefined): TextStyle | undefined {
  const size = style?.fontSize;

  if (prose.lineHeight === undefined || size === undefined) return undefined;

  return { lineHeight: (size * prose.lineHeight) / (prose.fontSize ?? PROSE_SIZE) };
}

function proseOf(look: MarkdownLook, colors: BrandColors): TextStyle {
  switch (look) {
    case MARKDOWN_LOOK.LINE:
      return { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED };
    case MARKDOWN_LOOK.STEPPED_BACK:
      return { fontSize: PROSE_SIZE, color: colors.TEXT_MUTED };
    case MARKDOWN_LOOK.MESSAGE:
      return { fontSize: PROSE_SIZE, color: colors.TEXT_BODY };
    case MARKDOWN_LOOK.CONVERSATION:
      return {
        fontSize: ROLE_SIZE.MESSAGE.SIZE,
        lineHeight: ROLE_SIZE.MESSAGE.LINE_HEIGHT,
        color: colors.TEXT_BODY,
      };
  }
}

type MarkdownProps = {
  readonly words: string;
  readonly look?: MarkdownLook | undefined;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly typed?: boolean | undefined;
  readonly quoteLines?: boolean | undefined;
  readonly githubWords?: boolean | undefined;
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly pictureSize?: ((written: string) => MediaSize | undefined) | undefined;
  readonly onRetryPicture?: ((written: string) => void) | undefined;
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  readonly fileAt?: ((written: string) => MarkdownFile | undefined) | undefined;
  readonly headings?: boolean | undefined;
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  readonly suggestion?:
    | ((link: ReplyButtonLink, words: string) => SuggestionLook | undefined)
    | undefined;
  readonly width?: number | undefined;
  readonly diagrams?: boolean | undefined;
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  readonly wordPicture?: ((name: string) => MarkdownWordPicture | undefined) | undefined;
  readonly after?: MarkdownAfter | undefined;
  readonly marked?: readonly MarkedWords[] | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
  readonly linkCards?: boolean | undefined;
};

export interface MarkdownWordPicture {
  readonly source: PictureRef | null | undefined;
  readonly onRetry?: (() => void) | undefined;
}

export interface MarkdownVideo {
  readonly source: PictureRef | null | undefined;
  readonly label: string;
  readonly audio?: boolean | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly onOpenElsewhere?: (() => void) | undefined;
  readonly onRetry?: (() => void) | undefined;
}

export interface MarkdownFile {
  readonly source: string;
  readonly mediaType: string;
  readonly size: string | undefined;
}

function namedSource(written: string): string {
  return written;
}

function noPictureSize(): undefined {
  return undefined;
}

function noStanding(): undefined {
  return undefined;
}

function noSuggestion(): undefined {
  return undefined;
}

function noVideo(): undefined {
  return undefined;
}

function noFile(): undefined {
  return undefined;
}

function noWordPicture(): undefined {
  return undefined;
}

export function Markdown({
  words,
  look = MARKDOWN_LOOK.MESSAGE,
  repository = null,
  onOpenLink,
  typed,
  quoteLines,
  githubWords,
  pictureSource = namedSource,
  pictureSize = noPictureSize,
  onRetryPicture,
  videoAt = noVideo,
  fileAt = noFile,
  headings = false,
  linkStanding = noStanding,
  suggestion = noSuggestion,
  width: known,
  diagrams = false,
  wordPictures,
  wordPicture = noWordPicture,
  after,
  marked,
  onOpenMarked,
  linkCards = false,
}: MarkdownProps) {
  const colors = useColors();
  const { fontScale, width } = useWindowDimensions();
  const markOf = useChipMarkOf();
  const viewPictures = usePicturesView();
  const [measured, setMeasured] = useRecycledRowState<number | undefined>(undefined, [width]);
  const row = useRecycledRow();

  const blocks = useMemo(
    () =>
      markdownBlocks(words, {
        repository,
        now: Date.now(),
        zone: readerZone(),
        typed,
        quoteLines,
        githubWords,
        diagrams,
        pictures: wordPictures,
        marked,
      }),
    [words, repository, typed, quoteLines, githubWords, diagrams, wordPictures, marked],
  );

  const cards = useMemo(() => linkCardsOf(blocks, linkCards), [blocks, linkCards]);

  const [named, setNamed] = useState<NamedChips>({ blocks, chips: NO_NAMED_CHIPS });

  const onNamed = useCallback(
    (chip: MarkdownChip, heard: string) =>
      setNamed((held) => {
        const own = heard === chip.heard;

        if (own ? !held.chips.has(chip) : held.chips.get(chip) === heard) return held;
        const chips = new Map(held.chips);

        if (own) chips.delete(chip);
        else chips.set(chip, heard);

        return { blocks: held.blocks, chips };
      }),
    [],
  );

  if (named.blocks !== blocks) setNamed({ blocks, chips: NO_NAMED_CHIPS });

  const prose = proseOf(look, colors);

  const drawing: Drawing = {
    colors,
    fontScale,
    prose,
    lineSize: prose.fontSize ?? PROSE_SIZE,
    lineWidth: measured ?? known ?? width - SPACE.S10,
    openLink: onOpenLink,
    pictureSource,
    pictureSize,
    onRetryPicture,
    videoAt,
    fileAt,
    headings,
    linkStanding,
    markOf,
    heardNamed: (chip) => named.chips.get(chip),
    onNamed,
    suggestion,
    wordPicture,
    viewPictures,
    openMarked: onOpenMarked,
    linkCards: cards,
  };

  const last = blocks.at(-1);
  const runsOn = last?.kind === MARKDOWN_BLOCK.PARAGRAPH && !cards.has(last);

  return (
    <PictureSetProvider>
      <View
        onLayout={(event) => {
          const laid = event.nativeEvent.layout.width;

          if (laid > 0) setMeasured(laid);
        }}
      >
        {diagrams ? (
          <DiagramRenderer>
            <Blocks
              key={row}
              blocks={blocks}
              drawing={drawing}
              after={runsOn ? after : undefined}
            />
          </DiagramRenderer>
        ) : (
          <Blocks key={row} blocks={blocks} drawing={drawing} after={runsOn ? after : undefined} />
        )}
        {after === undefined || runsOn ? null : (
          <Text
            onPress={after.onPress}
            accessibilityRole={after.onPress === undefined ? "text" : "button"}
            accessibilityLabel={after.onPress === undefined ? undefined : after.heard}
            style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}
          >
            {after.words}
          </Text>
        )}
      </View>
    </PictureSetProvider>
  );
}
