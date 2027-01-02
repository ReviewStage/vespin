import { ALERT_KIND, ALERT_TITLE, type AlertKind } from "@repo/brand/markdown-alert";
import { CHIP_REACH, type ChipReach, reachedChipName } from "@repo/features/chip-reach";
import { CODE_ROW, type CodeRow, type FenceRow, fenceTitle } from "@repo/features/code-fence";
import { dateDistance, dateWhole, readerZone } from "@repo/features/date-mention";
import { ENTITY_KIND, entityWordHeard } from "@repo/features/entity-kind";
import type { LinkStanding } from "@repo/features/link-standing-model";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { heldChipName } from "@repo/features/place-chip-model";
import type { RecordingMark } from "@repo/features/recording-wire";
import { useRecyclingState } from "@shopify/flash-list";
import { Predicate } from "effect";
import { SymbolView } from "expo-symbols";
import {
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityActionEvent,
  type HostInstance,
  type LayoutChangeEvent,
  PixelRatio,
  type ScaledSize,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  type TextLayoutEvent,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { useScaledSize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import {
  NOTHING_OPENS,
  useHoldPreview,
  useLinkHoldMenu,
  usePullRequestHoldPreview,
} from "./chip-hold.js";
import { ChipMarkView, ChipSymbol } from "./chip-mark.js";
import { type ChipMark, entityFound } from "./chip-mark-model.js";
import { useChipMark } from "./chip-marks-held.js";
import { type ChipNamed, useChipNames } from "./chip-names.js";
import { chipStanding } from "./chip-standing-model.js";
import { type ChipWithin, chipWithin } from "./chip-within-model.js";
import { closedChipMenu } from "./closed-chip-model.js";
import { ContextMenu } from "./context-menu.js";
import { COPY_BAR_PADDING, CopyPress } from "./copy-press.js";
import { DiagramBlock, DiagramRenderer } from "./diagram.js";
import { type ExcerptRow, excerptGutter, excerptRowHeard } from "./diff-excerpt-model.js";
import { DraftCard } from "./draft-card.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { FileChip } from "./file-chip.js";
import { ALERT_GLYPH, GLYPH, glyphSymbol } from "./glyph.js";
import {
  PictureSetProvider,
  useCopyWords,
  useKeptGroups,
  useMediaView,
  usePicturesView,
  VIEWED_KIND,
} from "./held-menu.js";
import {
  inlineChipDrop,
  inlineChipMaxWidth,
  wordsBesideChips,
  wordsLeadingChip,
} from "./inline-chip-model.js";
import {
  INLINE_CODE_PAD,
  INLINE_CODE_PAD_TRIM,
  INLINE_CODE_SCALE,
  inlineCodeWords,
} from "./inline-code-model.js";
import { KEPT_KIND } from "./keep-model.js";
import { LinkCard } from "./link-card.js";
import { linkCardFacts } from "./link-card-model.js";
import { useLinkStanding } from "./link-standings.js";
import {
  COLUMN_ALIGN,
  type ColumnAlign,
  columnWidths,
  heardLine,
  keptMarkdownBlocks,
  LINK_TARGET,
  type LinkTarget,
  lineLinkCard,
  lineWords,
  MARKDOWN_BLOCK,
  MARKDOWN_LOOK,
  MARKDOWN_RUN,
  type MarkdownBlock,
  type MarkdownChip,
  type MarkdownLook,
  type MarkdownRun,
  type MarkedWords,
  onlyWords,
  proseType,
} from "./markdown-model.js";
import { MediaCaption } from "./media-caption.js";
import { COLUMN_BOUNDS, type MediaSize } from "./media-frame.js";
import { mediaRuns } from "./media-run-model.js";
import { messageCardBlocks } from "./message-card-blocks-model.js";
import { MessageLinkCard } from "./message-link-card.js";
import { useMinuteWhile } from "./minute.js";
import { NativeText as Text } from "./native-text.js";
import { Picture, unreadWords } from "./picture.js";
import { PictureSet, type SetPicture, type StripBleed } from "./picture-set.js";
import {
  LoaderImage,
  PICTURE_FIT,
  type PictureRef,
  peekPicture,
  pictureUri,
  usePictureRef,
} from "./picture-source.js";
import { OwnPresses, Press, ScrolledPress } from "./press.js";
import { useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { ReplayPrivate } from "./replay-private.js";
import { type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import { datePreview } from "./row-preview-model.js";
import { SELECTABLE_ID, type SelectableId, WORDS_END } from "./selectable-ids.js";
import { type BrandColors, clearOf, toneColor, useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  LAYOUT_SIZE,
  MARK_SIZE,
  RADIUS,
  RADIUS_OFF_GRID,
  RULED_WORDS_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import {
  LINE_HEIGHT_SCALE,
  MONOSPACE_FONT,
  PROSE_SIZE,
  ROLE_SIZE,
  TEXT_SIZE,
} from "./tokens/type.js";
import { standsAlone, Video } from "./video.js";
import { withWindowDimensions } from "./window-dimensions.js";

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
  READS_VIDEO_AGAIN: "Reads the video again",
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
  codeCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    overflow: "hidden",
  },
  codeBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE_OFF_GRID.S2_5,
    paddingVertical: COPY_BAR_PADDING,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  codeBarTitle: { flex: 1 },
  codeCardLines: { padding: SPACE_OFF_GRID.S2_5 },
  codeCardRows: { paddingVertical: SPACE_OFF_GRID.S2_5 },
  sideways: { flexGrow: 1 },
  sidewaysPress: { flexGrow: 1, flexDirection: "row", alignItems: "flex-start" },
  rows: { flexGrow: 1 },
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
  chipName: {
    flexShrink: 1,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S1,
    borderRadius: RADIUS.S,
    paddingLeft: SPACE.S1,
    paddingRight: SPACE_OFF_GRID.S1_5,
  },
  captioned: { gap: SPACE.S1 },
  pending: { alignItems: "center", justifyContent: "center" },
  pictureChip: { paddingLeft: SPACE_OFF_GRID.S0_5, borderWidth: StyleSheet.hairlineWidth },
  alertTitle: { flexDirection: "row", alignItems: "center", gap: SPACE.S1, marginBottom: SPACE.S1 },
  summary: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  summaryWords: { flexShrink: 1 },
});

function chipDrop(drawing: Drawing, markSide: number, edge = 0): ViewStyle {
  const drop = inlineChipDrop({
    lineSize: drawing.lineSize,
    lineHeight:
      lineLeading(drawing.prose, drawing.lineSize)?.lineHeight ??
      drawing.lineSize * LINE_HEIGHT_SCALE,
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
  readonly heardNamed: (chip: MarkdownChip) => string | undefined;
  readonly onNamed: (chip: MarkdownChip, heard: string) => void;
  readonly wordPicture: (name: string) => MarkdownWordPicture | undefined;
  readonly viewPictures: ReturnType<typeof usePicturesView>;
  readonly listDepth?: number | undefined;
  readonly stripBleed?: StripBleed | undefined;
  readonly openMarked: ((id: string) => void) | undefined;
  readonly linkCards: ReadonlyMap<MarkdownBlock, MarkdownChip>;
  readonly loneCards: boolean;
  readonly quoteHolder: LinkedMessageKey | undefined;
  readonly selectableId: SelectableId | undefined;
}

function chipHeard(chip: MarkdownChip, drawing: Drawing): string {
  return drawing.heardNamed(chip) ?? chip.heard;
}

function useChipMenu(
  target: LinkTarget,
  onOpen: (() => void) | undefined,
  within: readonly ChipWithin[],
  drawing: Drawing,
): readonly LongPressGroup[] {
  const held = useLinkHoldMenu(target.kind === LINK_TARGET.NONE ? undefined : target.href, onOpen);

  if (within.length === 0 || held.length === 0) return held;

  const rows = within.map((row) => ({
    label: row.label,
    symbol: row.glyph,
    tone: ROW_ACTION_TONE.NEUTRAL,
    onPress: () => drawing.openLink(row.href),
  }));

  return [rows, ...held];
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

type NamedChip = Pick<MarkdownChip, "name" | "heard" | "of"> &
  Pick<ChipNamed, "owner" | "heardAfter" | "card"> & {
    readonly mark?: ChipMark;
    readonly reach: ChipReach;
    readonly within: readonly ChipWithin[];
  };

function useNamedChip(chip: MarkdownChip, standing: LinkStanding | undefined): NamedChip {
  const workspace = chip.target.kind === LINK_TARGET.PLACE ? chip.target.workspace : undefined;
  const named = useChipNames(chip.of, workspace);
  const { names: known, foundTaskId, mark, owner, heardAfter, card } = named;
  const reach = named.reach ?? CHIP_REACH.OPEN;
  const of = chip.of === undefined ? undefined : entityFound(chip.of, foundTaskId);
  const within = reach === CHIP_REACH.OPEN ? chipWithin(chip, known, standing) : [];

  const held =
    mark === undefined || reach !== CHIP_REACH.OPEN
      ? { of, reach, within, owner, heardAfter, card }
      : { of, mark, reach, within, owner, heardAfter, card };

  const live =
    known === undefined || chip.of === undefined
      ? chip.name
      : heldChipName(chip.of, chip.name, chip.bare === true, known);

  const name = reachedChipName(reach, live, chip.name, chip.entity);

  if (name === chip.name) return { ...chip, ...held };
  const word = entityWordHeard(chip.entity, name);

  return { name, heard: word === undefined ? name : `${word} ${name}`, ...held };
}

function useDrawnChip(chip: MarkdownChip, drawing: Drawing) {
  const { colors } = drawing;
  const read = useLinkStanding(chip.github);
  const standing = chipStanding(chip, read);
  const named = useNamedChip(chip, read);
  const closed = named.reach === CHIP_REACH.CLOSED;
  const opens = named.card?.open;

  const onPress = closed
    ? undefined
    : opens === undefined
      ? open(chip.target, drawing)
      : () => opens.onPress(drawing.openLink);

  const name = standing?.name ?? named.name;
  const linkMenu = useChipMenu(chip.target, onPress, named.within, drawing);

  const menu =
    opens === undefined || onPress === undefined
      ? linkMenu
      : [
          [
            {
              label: opens.label,
              symbol: opens.symbol,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress,
            },
          ],
        ];

  const date = chip.of?.kind === ENTITY_KIND.DATE ? chip.of : undefined;
  const now = useMinuteWhile(date !== undefined);

  const cardPreview = useHoldPreview(
    date === undefined
      ? named.card?.preview(name)
      : datePreview({
          whole: dateWhole(date, readerZone()),
          distance: dateDistance(date, now, readerZone()),
        }),
    onPress ?? NOTHING_OPENS,
  );

  const pullRequestPreview = usePullRequestHoldPreview({
    page: chip.github,
    written: chip.written,
    standing: read,
    onOpen: onPress,
  });

  const preview = pullRequestPreview ?? cardPreview;

  const heldMark = useChipMark(named.of);

  const mark =
    standing === undefined && named.of !== undefined && !closed
      ? (named.mark ?? heldMark)
      : undefined;

  return {
    name,
    read,
    heard: `${standing?.heard ?? named.heard}${named.heardAfter ?? ""}`,
    owner: named.owner,
    closed,
    onPress,
    menuKey: chip.target.kind === LINK_TARGET.NONE ? undefined : chip.target.href,
    menu: {
      groups: closed ? closedChipMenu(chip.entity) : menu,
      title: preview === undefined || closed ? name : undefined,
      preview: closed ? undefined : preview,
      onPress,
    },
    lead: (size: number) =>
      mark === undefined ? (
        <ChipSymbol
          glyph={closed ? GLYPH.CLOSED_CHIP : (standing?.glyph ?? ENTITY_GLYPH[chip.entity])}
          size={size}
          color={standing === undefined ? colors.TEXT_MUTED : toneColor(colors, standing.tone)}
        />
      ) : (
        <ChipMarkView mark={mark} size={size} colors={colors} />
      ),
  };
}

function MentionChip({
  chip,
  drawing,
}: {
  readonly chip: MarkdownChip;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale, onNamed } = drawing;
  const { name, heard, owner, closed, onPress, menuKey, menu, lead } = useDrawnChip(chip, drawing);
  const size = ROLE_SIZE.ROW_LINE;
  const markSize = size * fontScale;

  useEffect(() => onNamed(chip, heard), [chip, heard, onNamed]);

  return (
    <View style={chipDrop(drawing, markSize)}>
      <ContextMenu key={menuKey} {...menu} corner={RADIUS.S}>
        <View
          accessible
          accessibilityRole={onPress === undefined ? "text" : "link"}
          accessibilityLabel={heard}
          onAccessibilityTap={onPress}
          style={[
            styles.chip,
            {
              maxWidth: inlineChipMaxWidth(drawing.lineWidth),
              backgroundColor: colors.FILL_STRONG,
            },
          ]}
        >
          {lead(markSize)}
          {owner === undefined ? null : (
            <ChipMarkView mark={owner} size={markSize} colors={colors} />
          )}
          <ReplayPrivate style={styles.chipName}>
            <Text
              nativeID={SELECTABLE_ID.WORDS}
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: size,
                color: closed ? colors.TEXT_MUTED : colors.TEXT,
                fontWeight: "500",
              }}
            >
              {name}
            </Text>
          </ReplayPrivate>
        </View>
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
  const { name, read, heard, onPress, menuKey, menu, lead } = useDrawnChip(chip, drawing);
  const glyph = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  return (
    <ContextMenu key={menuKey} {...menu} corner={CARD_SIZE.RADIUS}>
      <LinkCard
        mark={lead(glyph)}
        facts={linkCardFacts(chip, { name, heard }, read)}
        selectable={drawing.selectableId !== undefined}
        onOpen={onPress}
      />
    </ContextMenu>
  );
}

function MessageBlock({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.MESSAGE }>;
  readonly drawing: Drawing;
}) {
  const { quoteHolder, openLink } = drawing;
  const { target, alone, wholeParagraph } = block;

  if (quoteHolder === undefined) return null;

  return (
    <MessageLinkCard
      target={target}
      quoteHolder={quoteHolder}
      gapAbove={alone === undefined ? PROSE_SIZE * NESTED_GAP * drawing.fontScale : 0}
      fallback={
        alone === undefined ? null : drawing.loneCards && wholeParagraph ? (
          <MentionCard chip={alone} drawing={drawing} />
        ) : (
          <Line runs={[{ kind: MARKDOWN_RUN.CHIP, chip: alone }]} drawing={drawing} />
        )
      }
      drawWords={(words) => (
        <Markdown
          words={words}
          look={MARKDOWN_LOOK.CONVERSATION}
          typed
          quoted
          onOpenLink={openLink}
          width={drawing.lineWidth - CARD_SIZE.SIDES}
        />
      )}
      onOpenLink={openLink}
    />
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
  const video = picture?.video === true;
  const uri = source == null ? undefined : pictureUri(source);

  const headers =
    video && source != null && !Predicate.isString(source) ? source.headers : undefined;

  const viewed = useMemo(
    () =>
      uri === undefined
        ? undefined
        : { kind: video ? VIEWED_KIND.VIDEO : VIEWED_KIND.PICTURE, source: uri, headers },
    [uri, headers, video],
  );

  const view = useMediaView(viewed, name, drawn);
  const unread = source === null;
  const onPress = unread ? picture?.onRetry : view === undefined ? undefined : () => view();

  const groups = useKeptGroups(
    uri === undefined
      ? undefined
      : video
        ? { kind: KEPT_KIND.VIDEO, source: headers === undefined ? uri : { uri, headers }, name }
        : { kind: KEPT_KIND.PICTURE, source: uri, name },
  );

  const markSize = ROLE_SIZE.ROW_LINE * fontScale;
  const side = Math.ceil(markSize) + THUMBNAIL_LIFT;
  const thumbnail = { width: side, height: side, borderRadius: THUMBNAIL_CORNER };

  return (
    <View style={chipDrop(drawing, side, StyleSheet.hairlineWidth)}>
      <ContextMenu groups={groups} corner={RADIUS.S}>
        <Press
          onPress={onPress}
          disabled={onPress === undefined}
          accessibilityRole={video ? "button" : "imagebutton"}
          accessibilityLabel={unread ? unreadWords(name) : name}
          accessibilityHint={
            onPress === undefined
              ? undefined
              : unread
                ? video
                  ? PICTURE_CHIP_HINT.READS_VIDEO_AGAIN
                  : PICTURE_CHIP_HINT.READS_AGAIN
                : PICTURE_CHIP_HINT.OPENS
          }
          testID="markdown-picture-chip"
          style={[
            styles.chip,
            styles.pictureChip,
            {
              maxWidth: inlineChipMaxWidth(drawing.lineWidth),
              backgroundColor: colors.FILL_STRONG,
              borderColor: colors.CHIP_EDGE,
            },
          ]}
        >
          {source != null && !video ? (
            <LoaderImage drawn={drawn} source={source} fit={PICTURE_FIT.COVER} style={thumbnail} />
          ) : (
            <View ref={drawn} collapsable={false} style={[thumbnail, styles.pending]}>
              <ChipSymbol
                glyph={unread ? GLYPH.FAILED : video ? GLYPH.PLAY : GLYPH.IMAGE}
                size={markSize}
                color={colors.TEXT_MUTED}
              />
            </View>
          )}
          <Text
            nativeID={SELECTABLE_ID.WORDS}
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
      </ContextMenu>
    </View>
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
  return runs.map((run, at) => (
    <RunView key={at} run={run} before={runs[at - 1]} after={runs[at + 1]} drawing={drawing} />
  ));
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

function RunView({
  run,
  before,
  after,
  drawing,
}: {
  readonly run: MarkdownRun;
  readonly before: MarkdownRun | undefined;
  readonly after: MarkdownRun | undefined;
  readonly drawing: Drawing;
}) {
  const { colors } = drawing;

  switch (run.kind) {
    case MARKDOWN_RUN.WORDS: {
      const look = markedLook(run.marked, drawing, run.struck);

      return (
        <Text style={[wordStyle(run), look.style]} onPress={look.onPress}>
          {wordsBesideChips(run.text, before, after)}
        </Text>
      );
    }

    case MARKDOWN_RUN.CODE: {
      const look = markedLook(run.marked, drawing);
      const size = drawing.lineSize * INLINE_CODE_SCALE;

      const pad: TextStyle = {
        letterSpacing: -size * INLINE_CODE_PAD_TRIM * drawing.fontScale,
        textDecorationLine: "none",
      };

      return (
        <Text
          style={[
            {
              fontFamily: MONOSPACE_FONT,
              fontSize: size,
              backgroundColor: colors.FILL_STRONG,
            },
            look.style,
          ]}
          onPress={look.onPress}
        >
          <Text style={pad}>{INLINE_CODE_PAD}</Text>
          {inlineCodeWords(run.text)}
          <Text style={pad}>{INLINE_CODE_PAD}</Text>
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
      return (
        <>
          {wordsLeadingChip(before)}
          <MentionChip chip={run.chip} drawing={drawing} />
        </>
      );
    case MARKDOWN_RUN.PICTURE:
      return (
        <>
          {wordsLeadingChip(before)}
          <PictureChip name={run.name} drawing={drawing} />
        </>
      );
    case MARKDOWN_RUN.BREAK:
      return <Text>{"\n"}</Text>;
  }
}

function lineHeard(runs: readonly MarkdownRun[], drawing: Drawing): string | undefined {
  return heardLine(runs, (chip) => chipHeard(chip, drawing));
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
      const picture = drawing.wordPicture(run.name);
      const ref = picture?.source;
      const video = picture?.video === true;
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
                    kind: video ? VIEWED_KIND.VIDEO : VIEWED_KIND.PICTURE,
                    source: pictureUri(source),
                    headers: video && !Predicate.isString(source) ? source.headers : undefined,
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
  const leading = lineLeading(drawing.prose, style?.fontSize);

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
      nativeID={drawing.selectableId}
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
          {`${WORDS_END} ${after.words}`}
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
  const [own, setOwn] = useRecycledRowState<number | undefined>(undefined);

  const drop =
    firstLine === undefined || own === undefined ? 0 : Math.max(0, firstLine.baseline - own);

  return (
    <View style={{ paddingTop: drop }}>
      <Text
        nativeID={drawing.selectableId}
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
  const [firstLine, setFirstLine] = useRecycledRowState<FirstLine | undefined>(undefined);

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
          stripBleed: undefined,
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
  const row = useRecycledRow();
  const [card, setCard] = useState(0);
  const [content, setContent] = useState(0);
  const [atStart, setAtStart] = useRecycledRowState(true);
  const [atEnd, setAtEnd] = useRecycledRowState(false);
  const wider = card > 0 && content > card + EDGE_SLACK;

  useLayoutEffect(() => {
    if (row !== undefined) scroller.current?.scrollTo({ x: 0, animated: false });
  }, [row]);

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
        contentContainerStyle={styles.sideways}
        onLayout={(event) => setCard(event.nativeEvent.layout.width)}
        onContentSizeChange={(width) => setContent(width)}
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          setAtStart(contentOffset.x <= EDGE_SLACK);
          setAtEnd(contentOffset.x + layoutMeasurement.width >= contentSize.width - EDGE_SLACK);
        }}
      >
        <ScrolledPress style={[styles.sidewaysPress, lines]}>{children}</ScrolledPress>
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

function cellKey(row: number, column: number): string {
  return `${row} ${column}`;
}

type TableViewProps = {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.TABLE }>;
  readonly drawing: Drawing;
};

const NO_WIDTHS: readonly number[] = [];

function TableView({ block, drawing }: TableViewProps) {
  const { colors, fontScale } = drawing;
  const selectableId = drawing.selectableId && SELECTABLE_ID.CELL;
  const cells = useRef(new Map<string, HostInstance>());

  const [widths, setWidths] = useRecycledRowState<readonly number[]>(NO_WIDTHS, [block, fontScale]);

  useLayoutEffect(() => {
    if (widths !== NO_WIDTHS) return;

    setWidths(
      columnWidths(
        block.rows.map((row, rowAt) =>
          row.map(
            (_, columnAt) =>
              cells.current.get(cellKey(rowAt, columnAt))?.getBoundingClientRect().width ?? 0,
          ),
        ),
      ),
    );
  }, [block, widths, setWidths]);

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
                  ref={(cell: HostInstance | null) => {
                    const key = cellKey(rowAt, columnAt);

                    if (cell === null) cells.current.delete(key);
                    else cells.current.set(key, cell);
                  }}
                  collapsable={false}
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
                    drawing={{ ...drawing, selectableId }}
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

const COPY_CODE = "code";

function CodeView({
  text,
  copied = text,
  title = fenceTitle(""),
  rows,
  drawing,
}: {
  readonly text: string;
  readonly copied?: string | undefined;
  readonly title?: string | undefined;
  readonly rows?: readonly FenceRow[] | undefined;
  readonly drawing: Drawing;
}) {
  const { colors } = drawing;
  const copyWords = useCopyWords();
  const edge = { borderColor: colors.CHIP_EDGE };
  const face = { fontFamily: MONOSPACE_FONT, fontSize: ROLE_SIZE.TIME, color: colors.TEXT };

  return (
    <OwnPresses style={[styles.codeCard, edge, { backgroundColor: colors.WELL }]}>
      <View style={[styles.codeBar, edge]}>
        <Text style={[styles.codeBarTitle, { fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }]}>
          {title}
        </Text>
        {copyWords === undefined ? null : (
          <CopyPress what={COPY_CODE} onCopy={(onCopied) => copyWords(copied, onCopied)} />
        )}
      </View>
      {rows === undefined ? (
        <SidewaysScroll ground={colors.WELL} lines={styles.codeCardLines}>
          <Text nativeID={drawing.selectableId} selectable style={face}>
            {text}
          </Text>
        </SidewaysScroll>
      ) : (
        <SidewaysScroll ground={colors.WELL} lines={styles.codeCardRows}>
          <View style={styles.rows}>
            {rows.map((row, at) => (
              <Text
                key={`${at}`}
                nativeID={drawing.selectableId}
                selectable
                style={[face, styles.codeRow, { backgroundColor: rowTint(row.kind, colors) }]}
              >
                {row.text === "" ? " " : row.text}
              </Text>
            ))}
          </View>
        </SidewaysScroll>
      )}
    </OwnPresses>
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

export function Quote({ children }: { readonly children: ReactNode }) {
  const colors = useColors();

  return <View style={[styles.quote, { borderColor: colors.CHIP_EDGE }]}>{children}</View>;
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
      caption={caption}
      marks={video.marks}
      onOpenElsewhere={video.onOpenElsewhere}
      onRetry={video.onRetry}
    />
  );
}

function stripMedia(block: MarkdownBlock, drawing: Drawing): Omit<SetPicture, "key"> | undefined {
  if (block.kind !== MARKDOWN_BLOCK.PICTURE) return undefined;
  const { source, alt, caption } = block;

  if (drawing.fileAt(source) !== undefined) return undefined;
  const video = drawing.videoAt(source);

  if (video === undefined) {
    const retry = drawing.onRetryPicture;

    return {
      source: drawing.pictureSource(source),
      alt,
      caption,
      onRetry: retry === undefined ? undefined : () => retry(source),
    };
  }

  if (video.audio === true || standsAlone(video.marks)) return undefined;

  return {
    source: video.source,
    alt: alt.trim() === "" ? video.label : alt,
    caption,
    video: { onOpenElsewhere: video.onOpenElsewhere },
    onRetry: video.onRetry,
  };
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
        drawing={{
          ...drawing,
          lineWidth: drawing.lineWidth - QUOTE_INSET,
          stripBleed: undefined,
        }}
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
  const [open, setOpen] = useRecycledRowState(false);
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

    case MARKDOWN_BLOCK.MESSAGE:
      return <MessageBlock block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.LIST:
      return <ListView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.QUOTE:
      return (
        <Quote>
          <Blocks
            blocks={block.blocks}
            drawing={{
              ...drawing,
              lineWidth: drawing.lineWidth - QUOTE_INSET,
              stripBleed: undefined,
            }}
            gap={NESTED_GAP}
          />
        </Quote>
      );
    case MARKDOWN_BLOCK.ALERT:
      return <AlertView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.TABLE:
      return <TableView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.CODE:
      return (
        <CodeView
          text={block.text}
          copied={block.copied}
          title={block.title}
          rows={block.rows}
          drawing={drawing}
        />
      );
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
      return (
        <OwnPresses>
          <DraftCard draft={block.draft} onOpenLink={drawing.openLink} />
        </OwnPresses>
      );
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

  if (block.kind === MARKDOWN_BLOCK.MESSAGE && block.alone === undefined) return 0;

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
  const runs = mediaRuns(
    [...blocks.entries()],
    ([, block]) => stripMedia(block, drawing) !== undefined,
  );

  return runs.map((run) => {
    const [first] = run;

    if (first === undefined) return null;
    const [at, block] = first;

    return (
      <View
        key={at}
        style={{ marginTop: PROSE_SIZE * gapOver(block, blocks[at - 1], gap) * drawing.fontScale }}
      >
        {run.length > 1 ? (
          <PictureSet
            bleed={drawing.stripBleed}
            pictures={run.flatMap(([place, each]) => {
              const media = stripMedia(each, drawing);

              return media === undefined ? [] : [{ ...media, key: String(place) }];
            })}
          />
        ) : (
          <BlockView
            block={block}
            drawing={drawing}
            onFirstLine={at === 0 ? onFirstLine : undefined}
            after={at === blocks.length - 1 ? after : undefined}
          />
        )}
      </View>
    );
  });
}

export { MARKDOWN_LOOK } from "./markdown-model.js";

function lineLeading(
  prose: TextStyle,
  size: number | undefined,
): { readonly lineHeight: number } | undefined {
  if (prose.lineHeight === undefined || size === undefined) return undefined;

  return { lineHeight: (size * prose.lineHeight) / (prose.fontSize ?? PROSE_SIZE) };
}

function proseOf(look: MarkdownLook, colors: BrandColors): TextStyle {
  const quiet = look === MARKDOWN_LOOK.LINE || look === MARKDOWN_LOOK.STEPPED_BACK;

  return { ...proseType(look), color: quiet ? colors.TEXT_MUTED : colors.TEXT_BODY };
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
  readonly width?: number | undefined;
  readonly diagrams?: boolean | undefined;
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  readonly wordPicture?: ((name: string) => MarkdownWordPicture | undefined) | undefined;
  readonly after?: MarkdownAfter | undefined;
  readonly marked?: readonly MarkedWords[] | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
  readonly linkCards?: boolean | undefined;
  readonly quoteHolder?: LinkedMessageKey | undefined;
  readonly quoted?: boolean | undefined;
  readonly hugged?: boolean | undefined;
  readonly stripBleed?: StripBleed | undefined;
};

export interface MarkdownWordPicture {
  readonly source: PictureRef | null | undefined;
  readonly video?: boolean | undefined;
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

function noVideo(): undefined {
  return undefined;
}

function noFile(): undefined {
  return undefined;
}

function noWordPicture(): undefined {
  return undefined;
}

function MarkdownInWindow({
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
  width: known,
  diagrams = false,
  wordPictures,
  wordPicture = noWordPicture,
  after,
  marked,
  onOpenMarked,
  linkCards = false,
  quoteHolder,
  quoted = false,
  hugged = false,
  stripBleed,
  window: { fontScale, width },
}: MarkdownProps & { readonly window: ScaledSize }) {
  const colors = useColors();
  const viewPictures = usePicturesView();
  const row = useRecycledRow();

  const [measured, setMeasured] = useRecyclingState<number | undefined>(undefined, [
    known ?? row,
    width,
  ]);

  const quoting = quoteHolder !== undefined;

  const blocks = useMemo(() => {
    const kept = keptMarkdownBlocks(words, {
      repository,
      typed,
      quoteLines,
      githubWords,
      diagrams,
      pictures: wordPictures,
      marked,
    });

    return quoting ? messageCardBlocks(kept) : kept;
  }, [words, repository, typed, quoteLines, githubWords, diagrams, wordPictures, marked, quoting]);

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
    lineWidth: (hugged ? known : measured) ?? known ?? width - SPACE.S10,
    openLink: onOpenLink,
    pictureSource,
    pictureSize,
    onRetryPicture,
    videoAt,
    fileAt,
    headings,
    heardNamed: (chip) => named.chips.get(chip),
    onNamed,
    wordPicture,
    viewPictures,
    openMarked: onOpenMarked,
    linkCards: cards,
    stripBleed,
    loneCards: linkCards,
    quoteHolder,
    selectableId: quoted ? undefined : SELECTABLE_ID.WORDS,
  };

  const measure = (event: LayoutChangeEvent) => {
    const laid = event.nativeEvent.layout.width;

    if (laid > 0 && laid !== drawing.lineWidth) setMeasured(laid);
  };

  const last = blocks.at(-1);
  const holdsQuote = blocks.some(({ kind }) => kind === MARKDOWN_BLOCK.MESSAGE);
  const runsOn = last?.kind === MARKDOWN_BLOCK.PARAGRAPH && !cards.has(last);

  return (
    <PictureSetProvider>
      <View
        style={
          holdsQuote || (hugged && (cards.size > 0 || !onlyWords(blocks)))
            ? { width: known }
            : undefined
        }
        onLayout={hugged && known !== undefined ? undefined : measure}
      >
        {diagrams ? (
          <DiagramRenderer>
            <Blocks blocks={blocks} drawing={drawing} after={runsOn ? after : undefined} />
          </DiagramRenderer>
        ) : (
          <Blocks blocks={blocks} drawing={drawing} after={runsOn ? after : undefined} />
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

export const Markdown = withWindowDimensions<MarkdownProps>(MarkdownInWindow);
