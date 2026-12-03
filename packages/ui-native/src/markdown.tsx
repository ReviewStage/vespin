// markdown.tsx -- a message's Markdown drawn in React Native views, since SwiftUI has no piece for the panel's: headings, lists, task lists, quotes, tables, code, drafts to send elsewhere, links, mention chips, and pictures that open full screen and zoom.

import { CODE_ROW, type CodeRow, type FenceRow } from "@repo/features/code-fence";
import { readerZone } from "@repo/features/date-mention";
import { ENTITY_KIND, entityWordHeard } from "@repo/features/entity-kind";
import { LINK_MENU_WORDS } from "@repo/features/link-menu-words";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { ALERT_KIND, ALERT_TITLE, type AlertKind } from "@repo/features/markdown-alert";
import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { heldChipName } from "@repo/features/place-chip-model";
import { pullRequestMarkState } from "@repo/features/pull-request-model";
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
import { useScaledSize } from "./accessibility.js";
import { AudioClip } from "./audio-clip.js";
import { ChipMarkView, ChipSymbol, useChipMarkOf } from "./chip-mark.js";
import { type ChipMark, type ChipMarkOf, entityFound } from "./chip-mark-model.js";
import { useChipNames } from "./chip-names.js";
import { useChipPullRequest } from "./chip-pull-requests.js";
import { ContextMenu } from "./context-menu.js";
import { DiagramBlock, DiagramRenderer } from "./diagram.js";
import { DraftCard } from "./draft-card.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { FileChip } from "./file-chip.js";
import { ALERT_GLYPH, GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import {
  HeldMenu,
  PictureSetProvider,
  useKeeping,
  useKeptActs,
  useLeadActs,
  usePicturesView,
  usePictureView,
} from "./held-menu.js";
import { ISSUE_LOOK, PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { inlineChipDrop } from "./inline-chip-model.js";
import { KEPT_KIND, type Kept } from "./keep-model.js";
import {
  COLUMN_ALIGN,
  type ColumnAlign,
  heardLine,
  LINK_TARGET,
  type LinkTarget,
  lineWords,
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
import { Press } from "./press.js";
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
import { RADIUS, SPACE } from "./tokens/space.js";
import { MONOSPACE_FONT, PROSE_LEADING, PROSE_SIZE, ROLE_SIZE, TEXT_SIZE } from "./tokens/type.js";
import { Video } from "./video.js";

/** Each heading level's size and weight, a step above the body's words, never past a page's own heading. */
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

/** The bounds a table's column is laid out within, in points, before the reader's Dynamic Type scales its words. */
const COLUMN_WIDTH = { MIN: 48, MAX: 260 } as const;

/** How wide the fade at a sideways scroller's edge stands, in points, where more stands past it. */
const EDGE_FADE = 24;

/** How far, in points, a scroller must stand from its edge before that edge counts as having more past it. */
const EDGE_SLACK = 1;

/** The edge of a sideways scroller a fade stands at, as a gradient's direction names it. */
const SCROLL_EDGE = { START: "left", END: "right" } as const;

type ScrollEdge = (typeof SCROLL_EDGE)[keyof typeof SCROLL_EDGE];

/** How much taller a picture chip's thumbnail stands than its words' glyph, in points, as the panel's thumbnail stands a hair taller than the words (`AttachmentRef`). */
const THUMBNAIL_LIFT = 2;

/** How round a picture chip's thumbnail is cut. */
const THUMBNAIL_CORNER = 4;

/** What a press on a picture chip is heard to do: open it, or read it again where it could not be read. */
const PICTURE_CHIP_HINT = {
  OPENS: "Opens full screen",
  READS_AGAIN: "Reads the picture again",
} as const;

/** How wide a list's marker column stands, in body sizes. */
const MARKER_WIDTH = 1.4;

/**
 * A bullet's dot, in body sizes: its width, how far below the line's top its
 * middle stands, which is the middle of the first line's lowercase letters,
 * as the panel's disc sits, and how far it stands in from the marker column's
 * edge, where an ordered list's number ends.
 */
const BULLET = { SIZE: 0.34, MIDDLE: 0.69, INSET: 0.2 } as const;

/**
 * How far apart a flow's blocks stand, in body sizes, as the panel's
 * Markdown flow sets them (`prose.css`'s `.ui-markdown-flow`): a paragraph's
 * gap between blocks, a heading close over what it names, a rule a gap and a
 * half from what it divides, and a list's items close together. Note that
 * these scale with the reader's text size, as the words do.
 */
const BLOCK_GAP = { BLOCK: 1, UNDER_HEADING: 0.25, RULE: 1.5, ITEM: 0.25 } as const;

/** How far apart the blocks inside one list item or one quote stand, in body sizes, as the panel's `li > * + *` and quote's own set them. */
const NESTED_GAP = 0.5;

/**
 * Where a list item's first line of words stands, in points from the item's
 * top, as the line was laid out: its baseline and its face's lowercase and
 * capital heights. Note that an inline chip makes its line taller and sets
 * the words lower in it, so a marker placed by the body size alone stood
 * high beside such a line; one placed on the measured baseline does not.
 */
type FirstLine = {
  readonly baseline: number;
  readonly xHeight: number;
  readonly capHeight: number;
};

/** Reports a list item's first line once it is laid out; none where nothing asks. */
type OnFirstLine = ((line: FirstLine) => void) | undefined;

/** How strongly a suggestion's or a diff's row is tinted, as a hex alpha: 14%, as the panel mixes `bg-code-added`. */
const ROW_TINT_ALPHA = "24";

/** A quote's rule, the line down its left. */
const QUOTE_RULE = 3;

/** How far a quote's words stand in from the column: its rule and its padding. */
export const QUOTE_INSET = QUOTE_RULE + SPACE.ROW;

const styles = StyleSheet.create({
  marker: { position: "absolute", left: 0, top: 0 },
  quote: { borderLeftWidth: QUOTE_RULE, paddingLeft: SPACE.ROW },
  well: { borderRadius: RADIUS.BLOCK, paddingVertical: SPACE.ROW, overflow: "hidden" },
  wellLines: { paddingHorizontal: SPACE.ROW },
  wellTitle: { paddingHorizontal: SPACE.ROW, paddingBottom: SPACE.TIGHT },
  rows: { alignSelf: "flex-start", minWidth: "100%" },
  codeRow: { paddingHorizontal: SPACE.ROW },
  excerptRow: { borderLeftWidth: 3 },
  table: {
    alignSelf: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.BLOCK,
    overflow: "hidden",
  },
  fade: { position: "absolute", top: 0, bottom: 0, width: EDGE_FADE, pointerEvents: "none" },
  row: { flexDirection: "row" },
  cell: { paddingHorizontal: SPACE.ROW, paddingVertical: 6 },
  // Note that a chip is the panel's pill (`InlineRef`'s `PILL`): a rounded fill with no edge, a little more room after its name than before its mark, and no height past the line's words, so no edge of it is cut where the line holds it.
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: RADIUS.TAG,
    paddingLeft: 4,
    paddingRight: 6,
  },
  picture: { width: "100%", borderRadius: RADIUS.BLOCK },
  captioned: { gap: SPACE.TIGHT },
  pending: { alignItems: "center", justifyContent: "center" },
  pictureChip: { paddingLeft: 2, borderWidth: StyleSheet.hairlineWidth },
  measured: { alignSelf: "stretch" },
  alertTitle: { flexDirection: "row", alignItems: "center", gap: SPACE.TIGHT, marginBottom: 4 },
  summary: { flexDirection: "row", alignItems: "center", gap: SPACE.TIGHT },
  summaryWords: { flexShrink: 1 },
});

/**
 * Moves a chip standing in a line of words down onto the line's baseline
 * (`inlineChipDrop`), by its words and the tallest mark beside them. Note that
 * a transform moves the chip without changing the line it is laid out in.
 */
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

/** What VoiceOver hears of each chip by the name the app found for it, by chip, for the blocks the chips were read from. */
interface NamedChips {
  readonly blocks: readonly MarkdownBlock[];
  readonly chips: ReadonlyMap<MarkdownChip, string>;
}

/** No chip named yet. */
const NO_NAMED_CHIPS: ReadonlyMap<MarkdownChip, string> = new Map();

/** What drawing a run needs beyond the run: the colors, the reader's text scale, and the doors a press opens. */
interface Drawing {
  readonly colors: BrandColors;
  readonly fontScale: number;
  /** What a line's words are set in, by the words' look (`MARKDOWN_LOOK`). */
  readonly prose: TextStyle;
  /** The size of the words of the line a run stands in, before the reader's scale, which sets where a chip in it stands (`chipDrop`). */
  readonly lineSize: number;
  /** The widest a chip may stand, the window's width, which a chip's name is cut to. */
  readonly lineWidth: number;
  readonly openLink: (address: string) => void;
  /** The address a picture is drawn from, by the address its words name it by; none while it is on its way. */
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  /** The size a picture stands at before its bytes land, by the address its words name it by; none where it is not known. */
  readonly pictureSize: (written: string) => MediaSize | undefined;
  /** Reads a picture that could not be read again, by the address its words name it by; none offers nothing. */
  readonly onRetryPicture: ((written: string) => void) | undefined;
  /** The video a picture's address names, played in its place; none where the address names a picture. */
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  /** The file a picture's address names, such as a PDF a description keeps as it keeps a picture, drawn as its chip in its place; none where the address names a picture. */
  readonly fileAt: (written: string) => MarkdownFile | undefined;
  /** Whether a heading is heard as one, on a page of words alone, where VoiceOver's Headings rotor walks its sections. */
  readonly headings: boolean;
  /** What GitHub holds of the pull request or issue a chip's page names, as the host read it; none while unread or unanswered. */
  readonly linkStanding: (page: string) => LinkStanding | undefined;
  /** The mark the app holds for the entity a chip names (`ChipMarkProvider`); none where it holds nothing. */
  readonly markOf: ChipMarkOf;
  /** What VoiceOver hears of a chip by the name the app now holds for it, as the chip reported it (`useNamedChip`); none until it does, or where it holds none. */
  readonly heardNamed: (chip: MarkdownChip) => string | undefined;
  /** Hands the words what VoiceOver hears of a chip by the name the app now holds, so its line's label and actions say what the chip shows. */
  readonly onNamed: (chip: MarkdownChip, heard: string) => void;
  /** How a suggestion's link stands, by its button and the words it was written with; none where it is drawn as the plain link it is. */
  readonly suggestion: (link: ReplyButtonLink, words: string) => SuggestionLook | undefined;
  /** The picture the words name by its marker, by its name, which its chip draws; none for a marker of no picture the message carries. */
  readonly wordPicture: (name: string) => MarkdownWordPicture | undefined;
  /** Opens pictures full screen where no thumbnail stands for them, as VoiceOver's action on a chip opens its picture; none where no app answers it. */
  readonly viewPictures: ReturnType<typeof usePicturesView>;
  /** How many lists stand around the words, which a bullet's mark follows as a browser's does: a disc, then a ring, then a square; none outside a list. */
  readonly listDepth?: number | undefined;
  /** Opens the comment thread marked words stand under, by its id; none where no words are marked. */
  readonly openMarked: ((id: string) => void) | undefined;
}

/** A chip of a GitHub page as its standing draws it: its mark, its name, and its state's words after it. */
type StandingLook = {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly name: string;
  /** What VoiceOver hears: its kind, the name it now shows, and its state. */
  readonly heard: string;
};

/** A GitHub chip's words as VoiceOver hears them once its standing is read, as the panel hears the label it shows: its kind and the name it shows, then its state. */
function standingHeard(chip: MarkdownChip, name: string, state: string | undefined): string {
  const word = entityWordHeard(chip.entity, name);
  const named = word === undefined ? name : `${word} ${name}`;

  return state === undefined ? named : `${named}, ${state}`;
}

/**
 * How a chip of a GitHub page stands, as the panel's chip draws it: a pull
 * request by its number alone, its title fading mid-word in a chip, with
 * its state's mark, its words heard alone; an issue by its number and
 * title, likewise; none where GitHub has answered nothing of it.
 */
function standingLook(chip: MarkdownChip, drawing: Drawing): StandingLook | undefined {
  const standing = chip.github === undefined ? undefined : drawing.linkStanding(chip.github);

  if (standing?.pullRequest !== undefined) {
    const look = PULL_REQUEST_LOOK[pullRequestMarkState(standing.pullRequest)];
    const name = `#${standing.pullRequest.number}`;

    return {
      ...look,
      glyph: look.symbol,
      name,
      heard: standingHeard(chip, name, standing.state),
    };
  }

  if (standing?.issue !== undefined) {
    const look = ISSUE_LOOK[standing.issue.state];
    const name = `#${standing.issue.number} ${standing.title}`;
    const heard = standingHeard(chip, name, standing.state);

    return { ...look, glyph: look.symbol, name, heard };
  }

  return undefined;
}

/** A chip as VoiceOver hears it: as its standing shows it once GitHub has answered, else by its kind and written name. */
function chipHeard(chip: MarkdownChip, drawing: Drawing): string {
  return standingLook(chip, drawing)?.heard ?? drawing.heardNamed(chip) ?? chip.heard;
}

/**
 * A chip's long press menu, as the panel's right-click on a link offers it
 * (`link-menu.tsx`): Open link, where a press on it would open it, and Copy
 * link, its address as written, in the system's own menu under the chip's
 * name (`ContextMenu`). None for a chip that goes nowhere, or where no app
 * copies.
 */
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

/**
 * A pull request's chip's long press preview, lifted over its menu in the
 * chip's place, as Safari lifts a held link's page: its key and where it
 * stands, its title, its checks where one of the task's own agents opened
 * it, the lines and files it changes, who opened it, and its branches, each
 * as the app holds it now (`pullRequestChipPreview`), its key alone where it
 * holds nothing, so the hold never waits on a read; a tap on it opens the
 * pull request, as a press on the chip does. None for any other chip, or one
 * that opens nothing.
 */
function useChipPreview(
  chip: MarkdownChip,
  drawing: Drawing,
  onOpen: (() => void) | undefined,
): { readonly tree: PreviewTree; readonly onPress: () => void } | undefined {
  const synced = useChipPullRequest(chip.github);
  const scale = useScaledSize(1);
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

/** A chip's name and what VoiceOver hears of it, the entity its mark is read by, and the mark its link's workspace holds for it. */
type NamedChip = Pick<MarkdownChip, "name" | "heard" | "of"> & { readonly mark?: ChipMark };

/**
 * A chip's name and what VoiceOver hears of it, by the name the app holds
 * now for what it names (`useChipNames`, `heldChipName`): a bare task
 * link's title, as the panel's chip says it, and its words or its kind
 * where the app holds none; and the entity its mark is read by, a task its
 * link names by its number by the id the app found for it (`entityFound`),
 * so it wears its status ring as a link by its id does.
 */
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

/** A mention as its chip, standing in the line of words: its kind's glyph and its name, pressed open where it goes anywhere, and held for Open link and Copy link (`useChipMenu`). */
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

  // Note that the name the app holds is handed up to the words, since VoiceOver hears the chip through its line's label and actions, never the chip itself.
  const heardNow = named.heard;

  useEffect(() => onNamed(chip, heardNow), [chip, heardNow, onNamed]);
  const heard = standing?.heard ?? named.heard;
  const name = standing?.name ?? named.name;
  const menu = useChipMenu(chip.target, onPress);
  const preview = useChipPreview(chip, drawing, onPress);

  // Note that a GitHub page's standing wins over the entity's mark, since only the provider's answer says where it stands.
  const mark =
    standing === undefined && named.of !== undefined
      ? (named.mark ?? drawing.markOf(named.of))
      : undefined;

  const markSize = size * fontScale;

  return (
    <View style={chipDrop(drawing, markSize)}>
      {/* Note that a chip lifting its preview heads its menu with nothing, since the card over it names it whole; and that the menu stands anew as the chip's address changes, as streamed words can change it in place, so a held menu's acts and its preview's tap open the address it shows. */}
      <ContextMenu
        key={chip.target.kind === LINK_TARGET.NONE ? undefined : chip.target.href}
        groups={menu}
        title={preview === undefined ? name : undefined}
        preview={preview}
        corner={RADIUS.TAG}
      >
        <Press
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

/**
 * A picture the words name by its marker, "[Picture 1]", as its chip
 * standing in the line where the marker was written, as the panel's
 * message draws it (`AttachmentRef`): the picture's thumbnail, a square cut
 * from it a hair taller than the words, then its name, in a mention chip's
 * shape inside a hairline, so it reads on a bubble's fill as on the page. A
 * press opens the picture full screen in the app's viewer, grown out of the
 * thumbnail, as a message's own picture opens; a picture still on its way
 * wears the picture glyph in the thumbnail's box, so the chip keeps its
 * width as the bytes land, and one that could not be read wears the failed
 * glyph and reads it again on a press. Note that the thumbnail is React
 * Native's image at the chip's size, which decodes the picture down to the
 * pixels it stands at and keeps that small bitmap in its cache, so a long
 * transcript's chips scroll without decoding each full-size picture again.
 */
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

/** The steer arrow a suggestion leads with, as the panel's pill and its Started or Sent do. */
const SUGGESTION_SYMBOL = GLYPH.SUGGEST;

/**
 * A suggestion as its chip, standing in the line of words in the mention
 * chip's shape: offered, the steer arrow and its label, which a press opens
 * filled in; or reached, the agent's chip with Started or Sent after it,
 * which a press opens.
 */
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

/** A suggestion's link where no suggestion stands, as the plain link to the agent whose reply holds it. */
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

/** How marked words are drawn: their look, and the press that opens their thread. */
interface MarkedLook {
  readonly style?: TextStyle;
  readonly onPress?: () => void;
}

/**
 * What words a comment thread stands on wear: the attention ink's underline,
 * as a document marks commented words, and a press that opens the thread;
 * nothing for words no thread stands on.
 */
function markedLook(marked: string | undefined, drawing: Drawing, struck = false): MarkedLook {
  const { openMarked, colors } = drawing;

  if (marked === undefined || openMarked === undefined) return {};

  // Note that struck words keep their strike under the underline, so a comment never changes what the words say.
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
              backgroundColor: colors.WELL,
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

/** A suggestion as VoiceOver hears it: as its chip stands once its button is read, else by the words it was written with. */
function suggestionRunHeard(suggestion: MarkdownSuggestion, drawing: Drawing): string {
  const look = drawing.suggestion(suggestion.link, suggestion.words);

  return look === undefined ? suggestion.words : suggestionHeard(look);
}

/** A line's words as VoiceOver hears them, each chip and suggestion as it now stands; none where the line holds neither. */
function lineHeard(runs: readonly MarkdownRun[], drawing: Drawing): string | undefined {
  return heardLine(
    runs,
    (chip) => chipHeard(chip, drawing),
    (suggestion) => suggestionRunHeard(suggestion, drawing),
  );
}

/** What opens from a line of words: each chip and link that goes anywhere, by the words it is heard as, and each comment thread its words stand under, by its id. */
type LineOpening = {
  readonly name: string;
  readonly label: string;
  readonly onOpen: () => void;
  readonly thread?: string | undefined;
};

/** What a line's custom action says before what it opens. */
const OPEN_WORD = "Open";

/** What a line's custom action says before the words a comment thread stands on. */
const OPEN_COMMENT_WORDS = "Open comment on";

/**
 * Each chip, link, and comment thread in a line that opens somewhere, in the order they
 * stand. Note that iOS lists only a paragraph's words to VoiceOver, never a
 * view standing in it, so a chip is never its own element; it is offered as
 * one of the line's actions instead, named by what it opens.
 */
function lineOpenings(runs: readonly MarkdownRun[], drawing: Drawing): readonly LineOpening[] {
  const openings: LineOpening[] = [];
  collectOpenings(runs, runs, drawing, openings);

  return openings;
}

/** Adds each chip and link in `runs` that opens somewhere to `openings`, a link's own first and then any its words hold, and each comment thread its words stand under once, named by its words across the whole `line`. */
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
          // Note that what the picture is drawn from is read as the action runs, since a picture kept by its id lands after the line is drawn.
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

/** The words of a line's runs one comment thread stands on, across every run its words are cut into, a link's words among them, as VoiceOver names the thread. */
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

/** A run's plain words, as a link's text is heard. */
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

/** Reads a laid-out line's first line for `onFirstLine`. Note that iOS reports each line's `ascender` as its baseline's offset from the line's top, measured, so a chip's height is in it. */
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

/** A line of words: a paragraph's, a heading's, or a table cell's. */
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
  /** Whether the line is heard as a heading. */
  readonly heading?: boolean | undefined;
  readonly onFirstLine?: OnFirstLine;
  /** Muted words that run on after the line's own, as an edited message's mark; none on most lines. */
  readonly after?: string | undefined;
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
      // Note that a line of words alone is heard from its words and the mark after them as they stand, so only a line heard by a label of its own takes the mark into it.
      accessibilityLabel={heard === undefined || after === undefined ? heard : `${heard} ${after}`}
      {...(heading === true ? { accessibilityRole: "header" as const } : {})}
      {...actions}
      {...(onFirstLine === undefined ? {} : { onTextLayout: firstLineOf(onFirstLine) })}
      style={[drawing.prose, style, leading]}
    >
      <Runs runs={runs} drawing={lined} />
      {after === undefined ? null : (
        <Text style={{ fontSize: ROLE_SIZE.TIME, color: drawing.colors.TEXT_MUTED }}>
          {` ${after}`}
        </Text>
      )}
    </Text>
  );
}

/** What a task box in a list is heard as, ticked or not. */
const TASK_BOX_HEARD = { DONE: "Done", OPEN: "Not done" } as const;

/** A bullet's mark at each depth, as the desktop's browser marks nested lists: a disc, a ring, a square, then round again. */
const BULLET_MARK = { DISC: "disc", RING: "ring", SQUARE: "square" } as const;

type BulletMark = (typeof BULLET_MARK)[keyof typeof BULLET_MARK];

const BULLET_MARKS: readonly BulletMark[] = [
  BULLET_MARK.DISC,
  BULLET_MARK.RING,
  BULLET_MARK.SQUARE,
];

/** The ring's line, a share of the bullet's width, as the field draws it. */
const RING_LINE = 0.16;

/** A square's side, a share of the bullet's width, so it reads no heavier than the disc, as the field draws it. */
const SQUARE_SHARE = 0.84;

/** A list item's marker: its task box, its number, or its bullet. */
function Marker({
  checked,
  number,
  firstLine,
  drawing,
}: {
  readonly checked: boolean | undefined;
  readonly number: number | undefined;
  /** The item's first line as laid out; none until it is, or where the item opens with no line of words. */
  readonly firstLine: FirstLine | undefined;
  readonly drawing: Drawing;
}) {
  const { colors, fontScale } = drawing;
  const width = PROSE_SIZE * MARKER_WIDTH * fontScale;
  const size = PROSE_SIZE * fontScale;

  // Note that each marker centers on the first line as measured, a box on its capitals and a bullet on its lowercase letters, and falls back to the body size's own place until the line is laid out.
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

  // Note that a bullet is a dot drawn at the panel's disc's size on the first line's lowercase letters, since the bullet character stands small and high in the system face; it is never heard, while an ordered list's number is, since its order is part of what it says.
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

/** An ordered item's number, set on the item's first line's baseline: it measures its own and stands lower by however far the item's line sets its words lower. */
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

  // Note that the drop stands on a box around the number rather than on its words, so the number's own measured baseline never moves with it.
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

/**
 * A list's items, each its marker in the margin beside its blocks. Note that
 * an item is a column indented by the marker's width, the marker standing in
 * that margin, rather than a row of the marker and a growing body, because
 * a hosted page (`RNHostView`) measures a row's growing child at its
 * unwrapped width, so a long item ran past the edge rather than wrapping,
 * as a quote, a column with padding, never did.
 */
function ListView({
  block,
  drawing,
}: {
  readonly block: Extract<MarkdownBlock, { kind: typeof MARKDOWN_BLOCK.LIST }>;
  readonly drawing: Drawing;
}) {
  const indent = PROSE_SIZE * MARKER_WIDTH * drawing.fontScale + SPACE.TIGHT;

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

/** One list item: its marker in the margin, placed on the item's first line as laid out, beside its blocks. */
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

  // Note that a layout reporting the same line keeps the state as it stands, so a redraw of the words never draws the item again.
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
      {/* Note that an empty item's marker stands in the flow, pulled back into the margin, since an item with no words would otherwise take no height and the next item would draw over its marker. */}
      <View style={item.blocks.length === 0 ? { marginLeft: -indent } : styles.marker}>
        <Marker checked={item.checked} number={number} firstLine={firstLine} drawing={drawing} />
      </View>
      {/* Note that the item's chips are held to the width left beside its marker, so one in a list never runs past the column. */}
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

/** A fade over a sideways scroller's edge into its card's fill, toward the edge it stands at. */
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

/**
 * What stands wider than its card scrolls sideways inside it, as the
 * desktop's card scrolls a block of code or a table: the system's scroll
 * indicator at its foot, flashed once as it first stands wider than the
 * card, as iOS hints at more past a scroller's edge, and, given the card's
 * fill as `ground`, a fade at each edge more stands past, so a line cut at
 * the card's edge reads as one that goes on rather than one the screen
 * cut. Note that it takes a pan only once the pan moves sideways, as UIKit
 * settles a pan between two scrollers crossing, so the page still scrolls
 * up and down over it.
 */
function SidewaysScroll({
  ground,
  lines,
  children,
}: {
  readonly ground?: string | undefined;
  /** The inset its content stands in from its own edges, which the content scrolls through. */
  readonly lines?: ViewStyle | undefined;
  readonly children: ReactNode;
}) {
  const scroller = useRef<ScrollViewInstance>(null);
  const [card, setCard] = useState(0);
  const [content, setContent] = useState(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const wider = card > 0 && content > card + EDGE_SLACK;

  // Note that the hint flashes once, as the block first stands wider than its card.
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

/**
 * A table, scrolling sideways inside its own bordered box, which stands
 * still at the words' width while its columns move inside it, as a code
 * block's well does, so a table wider than the page scrolls within the
 * page's inset rather than running past its edge, its border showing where
 * the box ends. Note that React Native has
 * no table layout, so every cell is first drawn at its own width, held
 * between the column's bounds, and each column then stands at its widest
 * cell's; the table is laid out afresh when the reader's text size changes.
 */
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

/** The tint each row of a suggestion or a diff stands on, by what it does: the done tone for a line added and the danger tone for one removed, faint, as the panel's `bg-code-added` and `bg-code-removed` mix them at 14%, and none for a line as it stood. */
function rowTint(kind: CodeRow, colors: BrandColors): string | undefined {
  if (kind === CODE_ROW.ADDED) return `${colors.COMPLETE}${ROW_TINT_ALPHA}`;

  return kind === CODE_ROW.REMOVED ? `${colors.DANGER}${ROW_TINT_ALPHA}` : undefined;
}

/**
 * A block of code, in the monospaced face on a well, scrolling sideways
 * rather than wrapping its lines, which run under the well's edge into a
 * fade where more of them stands past it. A fence that names its language
 * is headed by it, muted, as the panel's code card heads one ("TypeScript",
 * "Suggested change"), and a suggestion's or a diff's lines stand as rows on
 * the added and removed lines' tints, each as wide as the widest, edge to
 * edge.
 */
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
              // Note that two rows may hold the same words, so each is keyed by its place.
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

/** The mark a diff's row is written with, as a unified diff writes it. */
const ROW_MARK = {
  [CODE_ROW.ADDED]: "+",
  [CODE_ROW.REMOVED]: "-",
  [CODE_ROW.CONTEXT]: " ",
} as const satisfies Record<CodeRow, string>;

/** One line of a diff excerpt: what it does, its words without its mark, and whether it is one of the lines the excerpt is about, which stand lit. */
export interface ExcerptRow {
  readonly kind: CodeRow;
  readonly text: string;
  readonly lit: boolean;
}

/**
 * The lines a review thread is on, as the panel's thread card draws its
 * hunk: each line in the monospaced face with its mark, on the added and
 * removed lines' tints, the thread's own lines lit by a rule in the accent
 * at their leading edge, on a well that scrolls sideways rather than
 * wrapping them.
 */
export function DiffExcerpt({ rows }: { readonly rows: readonly ExcerptRow[] }) {
  const colors = useColors();
  const face = { fontFamily: MONOSPACE_FONT, fontSize: ROLE_SIZE.TIME, color: colors.TEXT };

  return (
    <View style={[styles.well, { backgroundColor: colors.WELL }]}>
      <SidewaysScroll ground={colors.WELL}>
        <View style={styles.rows}>
          {rows.map((row, at) => (
            // Note that two rows may hold the same words, so each is keyed by its place.
            <Text
              key={`${at}`}
              selectable
              style={[
                face,
                styles.codeRow,
                styles.excerptRow,
                {
                  backgroundColor: rowTint(row.kind, colors),
                  borderLeftColor: row.lit ? colors.ACCENT : "transparent",
                },
              ]}
            >
              {`${ROW_MARK[row.kind]}${row.text}`}
            </Text>
          ))}
        </View>
      </SidewaysScroll>
    </View>
  );
}

/** What a picture that could not be read is heard as, its own words first, as the panel's stand-in says it. */
function unreadWords(alt: string): string {
  return `${alt.trim() === "" ? "This picture" : alt} ${MEDIA_READ_WORDS.COULD_NOT_READ}`;
}

type PictureProps = {
  /** What the picture is drawn from, a file's or the service's address, or its id for the page to read here (`usePictureRef`); none while it is still on its way, which stands its well alone, and `null` where it could not be read, which says so in its well. */
  readonly source: PictureRef | null | undefined;
  /** What the picture shows, heard in its place. */
  readonly alt: string;
  /** The words drawn under it, which its viewer stands over its foot; none where it has none. */
  readonly caption?: string | undefined;
  /** A tile's fixed shape, width over height, the picture standing whole inside it, as wide as its tile; the picture's own shape and size, held to `MEDIA_BOUNDS`, where none is given. */
  readonly tileAspect?: number | undefined;
  /** Reads the picture again where it could not be read; none offers nothing. */
  readonly onRetry?: (() => void) | undefined;
  /** Whether it fills its tile, cropped as a set's tiles stand, rather than standing whole inside it. */
  readonly fill?: boolean | undefined;
  /** Its own size in points where it is known before it loads, as a diagram drawn at the screen's scale is, whose pixels would read as three times its size; the pixels it reports, one to a point, where none is given. */
  readonly size?: MediaSize | undefined;
  /** The most it stands at, a message's `MEDIA_BOUNDS` where none is given; a diagram's is its column's width alone (`COLUMN_BOUNDS`). */
  readonly bounds?: MediaBounds | undefined;
};

/** A quote, as the panel's transcript quotes: what it holds behind a rule down its left, in from the column by `QUOTE_INSET`, as a quote in Markdown stands, and what a call sent another agent stands too. */
export function Quote({ children }: { readonly children: ReactNode }) {
  const colors = useColors();

  return <View style={[styles.quote, { borderColor: colors.CHIP_EDGE }]}>{children}</View>;
}

/**
 * A picture at its message's width, which a press opens full screen in the
 * app's viewer, grown out of the thumbnail and drawn at once from the bitmap
 * the thumbnail shows, as Photos opens one, where a drag down closes it, a
 * double tap or a pinch zooms it, and its share button copies, saves or
 * shares it. A long press offers the same
 * acts in place. Note that a picture still on its way stands as its well at
 * the shape a picture most often is, the system's spinner in it as Photos
 * stands one, so the words under it do not jump twice and it never reads as
 * an empty box.
 */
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
  // Note that a picture kept by its id is read here, so its landing draws this picture again and never its row, which may hold an open long-press menu.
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

  // Note that a tile fills its tile at the tile's shape, and any other picture stands at its own shape and size, held to the one rule every message's media keeps (`mediaFrame`) in its box (`MediaBox`).
  const frame = tileAspect === undefined ? mediaFrame(size ?? natural, bounds) : undefined;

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

  // Note that a picture that could not be read says so in its well, as the panel's stand-in does, rather than spin as one still on its way, and still holds what its message hands it, such as Reply in thread or Show work, since it may be the one thing of its message drawn.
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

  // Note that the picture stands as its well until the width its box gives it is known, and is then held to that width from its first frame in its menu's host, since a host that measures its own width a frame later laid the picture out with none, at no height, and its message stood collapsed until the picture drew. The box keeps measuring, so a turn of the screen bounds it anew.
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

/** What a file's chip is named where its words gave it no name. */
const UNNAMED_FILE = "Attachment";

/** A picture's block: the file its address names, as its chip, the video or sound clip, played in its place, or the picture. */
function PictureBlock({
  source,
  alt,
  caption,
  drawing,
}: {
  readonly source: string;
  readonly alt: string;
  /** The words under it, which a picture's viewer stands over its foot too. */
  readonly caption: string | undefined;
  readonly drawing: Drawing;
}) {
  const file = drawing.fileAt(source);

  // Note that a file is named by the words naming it, as the panel's chip is, since its address names no file.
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
    // Note that a clip plays from a file alone.
    const played = video.source == null || Predicate.isString(video.source) ? video.source : null;

    return <AudioClip source={played} label={label} onRetry={video.onRetry} />;
  }

  return (
    <Video
      source={video.source}
      label={label}
      onOpenElsewhere={video.onOpenElsewhere}
      onRetry={video.onRetry}
    />
  );
}

/** A picture's block over the caption its Markdown's title gives it, as the panel's stands one; the block alone where it gives none. */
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

/** The ink each of GitHub's alerts draws its rule and title in, the panel's own (`prose.css`'s `--ui-markdown-alert-ink`). */
const ALERT_INK = {
  [ALERT_KIND.NOTE]: "WORKING",
  [ALERT_KIND.TIP]: "COMPLETE",
  [ALERT_KIND.IMPORTANT]: "MERGED",
  [ALERT_KIND.WARNING]: "ATTENTION",
  [ALERT_KIND.CAUTION]: "DANGER_TEXT",
} as const satisfies Record<AlertKind, keyof BrandColors>;

/**
 * One of GitHub's alerts, as GitHub and the panel draw one: a quote whose
 * rule stands in its kind's ink, headed by its kind's glyph and title in
 * that ink ("Note", "Warning"), over its words. The title is heard as the
 * alert's first words, its glyph left unheard.
 */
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
      {/* Note that an alert's chips are held to the width inside its rule and padding, as a quote's are. */}
      <Blocks
        blocks={block.blocks}
        drawing={{ ...drawing, lineWidth: drawing.lineWidth - QUOTE_INSET }}
        gap={NESTED_GAP}
      />
    </View>
  );
}

/** What VoiceOver hears of a folded section's state, as a disclosure's. */
const DETAILS_HEARD = { HINT: "Shows or hides what it folds" } as const;

/**
 * A folded section of GitHub's words (`<details>`), as GitHub's page draws
 * one: its summary after a chevron, folded as it lands, and a press on it
 * opening what it folds under it, or folding it again. Its blocks are drawn
 * only while open, so a long log a bot folded costs nothing until read.
 */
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
  /** Reports a heading's or a paragraph's first line, where a list item opens with it. */
  readonly onFirstLine?: OnFirstLine;
  /** Muted words a paragraph runs on into after its own (`Line`'s `after`). */
  readonly after?: string | undefined;
}) {
  const { colors } = drawing;

  switch (block.kind) {
    case MARKDOWN_BLOCK.HEADING:
      // Note that a message's heading is styled, never announced as one, as the panel's are: a reader walking the screen's headings meets the screen's, not a message's. A page of words alone, such as a task's description opened whole, announces its own.
      return (
        <Line
          runs={block.runs}
          drawing={drawing}
          style={{ ...HEADING_LOOK[block.level], color: colors.TEXT }}
          heading={drawing.headings}
          onFirstLine={onFirstLine}
        />
      );
    case MARKDOWN_BLOCK.PARAGRAPH:
      return <Line runs={block.runs} drawing={drawing} onFirstLine={onFirstLine} after={after} />;
    case MARKDOWN_BLOCK.LIST:
      return <ListView block={block} drawing={drawing} />;
    case MARKDOWN_BLOCK.QUOTE:
      return (
        <Quote>
          {/* Note that a quote's chips are held to the width inside its rule and padding. */}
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

/** The space over a block, in body sizes, by what stands before it: none over the first, a heading's close gap under a heading, a rule's wider gap around a rule, and `gap` otherwise. */
function gapOver(block: MarkdownBlock, before: MarkdownBlock | undefined, gap: number): number {
  if (before === undefined) return 0;

  if (block.kind === MARKDOWN_BLOCK.RULE || before.kind === MARKDOWN_BLOCK.RULE) {
    return BLOCK_GAP.RULE;
  }

  return before.kind === MARKDOWN_BLOCK.HEADING ? BLOCK_GAP.UNDER_HEADING : gap;
}

/** A run of blocks, each set its gap below the one before it, as the panel's flow spaces them; `gap` is the plain gap, a page's or a list item's. */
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
  /** Reports the first block's first line, a list item's, which its marker stands on. */
  readonly onFirstLine?: OnFirstLine;
  /** Muted words the last block, a paragraph, runs on into after its own. */
  readonly after?: string | undefined;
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

/** How a run of words is set: as a message's, in the body's size and ink, as a row's muted line under its title, an option's detail say, or in the body's size in the muted ink, as an ask asked no longer stands stepped back (`SteppedBack`). */
export const MARKDOWN_LOOK = {
  MESSAGE: "message",
  /** A conversation's words, a flat message's (`MessageRow`) and an agent's under its name: a message's, its lines at the prose's leading (`PROSE_LEADING`). */
  CONVERSATION: "conversation",
  LINE: "line",
  STEPPED_BACK: "stepped-back",
} as const;

export type MarkdownLook = (typeof MARKDOWN_LOOK)[keyof typeof MARKDOWN_LOOK];

/**
 * How tall a line of its own size stands (`style`) where the look sets its
 * words' leading, such as a conversation's (`PROSE_LEADING`): the look's
 * share of the line's size, so a heading keeps its words' room rather than
 * the body's height; none where the look sets none or the line keeps the
 * look's size.
 */
function lineLeading(prose: TextStyle, style: TextStyle | undefined): TextStyle | undefined {
  const size = style?.fontSize;

  if (prose.lineHeight === undefined || size === undefined) return undefined;

  return { lineHeight: (size * prose.lineHeight) / (prose.fontSize ?? PROSE_SIZE) };
}

/** What a line's words are set in, by the look and the window's colors. */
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
        fontSize: PROSE_SIZE,
        lineHeight: PROSE_SIZE * PROSE_LEADING,
        color: colors.TEXT_BODY,
      };
  }
}

type MarkdownProps = {
  /** The words, as written. */
  readonly words: string;
  /** How its lines are set; a message's where none is given. */
  readonly look?: MarkdownLook | undefined;
  /** The task's repository, `owner/name`, whose GitHub pages are its files' chips; none where it has none. */
  readonly repository?: string | null | undefined;
  /** Opens a link or a chip pressed, by the address it was written as: on the app's own screen where it draws one, such as a `vespin.dev` place or a pull request, and in Safari otherwise. */
  readonly onOpenLink: (address: string) => void;
  /** Whether a person typed the words line by line, whose line breaks are kept; an agent's join as Markdown reads them. */
  readonly typed?: boolean | undefined;
  /** Whether the words are GitHub's, whose raw HTML is read as GitHub's page draws it (a picture, a table, a folded section), every other tag unseen; it is drawn as written where none is given. */
  readonly githubWords?: boolean | undefined;
  /** The address a picture is drawn from, by the address its words name it by, such as a `data:` address of a thread's own file; none while it is on its way, and `null` where it could not be read. Each is drawn from the address it names where none is given. */
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  /** The size a picture stands at before its bytes land, by the address its words name it by, such as the size a thread's file row carries; each stands at the size its bytes report where none is given. */
  readonly pictureSize?: ((written: string) => MediaSize | undefined) | undefined;
  /** Reads a picture that could not be read again, by the address its words name it by; a picture that could not be read offers nothing where none is given. */
  readonly onRetryPicture?: ((written: string) => void) | undefined;
  /** The video a picture's address names, such as a recording a thread carried, played in its place; every address names a picture where none is given. */
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  /** The file a picture's address names, such as a PDF a description keeps, drawn as its chip in its place; every address names a picture where none is given. */
  readonly fileAt?: ((written: string) => MarkdownFile | undefined) | undefined;
  /** Whether its headings are heard as headings, on a page of words alone; a message's are styled alone. */
  readonly headings?: boolean | undefined;
  /** What GitHub holds of a pull request or issue a chip names, by its page (`markdownGithubPages`), which the chip says where it stands; every chip says what its link says where none is given. */
  readonly linkStanding?: ((page: string) => LinkStanding | undefined) | undefined;
  /** How a suggestion an agent wrote into its reply stands, by its button (`markdownReplyButtons`) and its words; every suggestion is drawn as its plain link where none is given. */
  readonly suggestion?:
    | ((link: ReplyButtonLink, words: string) => SuggestionLook | undefined)
    | undefined;
  /** The widest the words stand where the caller knows it before they are laid out, as a transcript's row does, which holds a chip until they are measured; the window's width less a page's margins where none is given. */
  readonly width?: number | undefined;
  /** Whether a Mermaid fence is drawn as its diagram, as a description's are (`DiagramBlock`); it stands as its code where none is given, as a transcript still being written keeps it. */
  readonly diagrams?: boolean | undefined;
  /** The names of the pictures the message carries that its words name by their markers ("Picture 1"), each marker drawn as its chip (`PictureChip`); every marker stays its words where none is given. Note that the words are read again only when this changes, so a caller hands the same one while the names stand. */
  readonly wordPictures?: Pick<ReadonlySet<string>, "has"> | undefined;
  /** The picture a marker names, by its name, which its chip is drawn from. */
  readonly wordPicture?: ((name: string) => MarkdownWordPicture | undefined) | undefined;
  /** Muted words standing right after the words, run on after the last paragraph's, as an edited message's "(edited)"; none on most words. */
  readonly after?: string | undefined;
  /** The words comment threads stand on, by offsets into the words, each underlined in the attention ink; none marks nothing. Note that the words are read again only when this changes, so a caller hands the same one while the threads stand. */
  readonly marked?: readonly MarkedWords[] | undefined;
  /** Opens the thread marked words stand under, on a press on them. */
  readonly onOpenMarked?: ((id: string) => void) | undefined;
};

/** A picture the words name by its marker, as its chip draws it: the address it is drawn from, none while its bytes are on their way and `null` where they could not be read, and what reads it again. */
export interface MarkdownWordPicture {
  readonly source: PictureRef | null | undefined;
  readonly onRetry?: (() => void) | undefined;
}

/** A video or a sound clip the words name as a picture, played in its place: the file it plays from, none while it is on its way and `null` where it could not be read, its name, whether it is a sound clip, where a video opens where the player cannot read it, and what reads it again. */
export interface MarkdownVideo {
  /** A clip's file, or a recording's file or one kept by its id that it reads where it is drawn. */
  readonly source: PictureRef | null | undefined;
  readonly label: string;
  /** Whether it is a sound clip, played in its strip (`AudioClip`) rather than a film's player. */
  readonly audio?: boolean | undefined;
  readonly onOpenElsewhere?: (() => void) | undefined;
  readonly onRetry?: (() => void) | undefined;
}

/** A file the words name as a picture, drawn as its chip in its place: the file of the app's caches it opens from, its type, and its size in words. One that could not be read stands as a picture that could not be. */
export interface MarkdownFile {
  readonly source: string;
  readonly mediaType: string;
  readonly size: string | undefined;
}

/** Each picture drawn from the address its words name it by. */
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

/**
 * Words drawn as the Markdown they were written in, as the panel draws a
 * message: the panel's parse (`@repo/features/markdown-tree`), read into
 * blocks by `markdown-model.ts`, in the brand's colors for the window's
 * scheme and at the reader's Dynamic Type size. It draws no scroller of its
 * own, so a screen stands it in its own. Note that a chip is held to the
 * width the words stand in, measured once they are laid out, since an open
 * iPhone Duo's or an iPad's detail column is far narrower than the window;
 * until then, to the width its caller knows they stand in, else the window's
 * width less a page's margins.
 */
export function Markdown({
  words,
  look = MARKDOWN_LOOK.MESSAGE,
  repository = null,
  onOpenLink,
  typed,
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
}: MarkdownProps) {
  const colors = useColors();
  const { fontScale, width } = useWindowDimensions();
  const markOf = useChipMarkOf();
  const viewPictures = usePicturesView();
  // Note that the width measured is the drawn words', so a recycled row's words handed another item measure theirs anew rather than hold the last item's (`useRecycledRowState`).
  // Note that a change of the window's width, a fold, an unfold, or a turn, forgets the width measured too, since words in a bubble that wraps its words are measured no wider than they stood and would hold their chips there for good.
  const [measured, setMeasured] = useRecycledRowState<number | undefined>(undefined, [width]);
  // Note that the blocks a recycled row drew for another item are drawn anew, so nothing one of them held of its item (a table's widths, a picture's size, a fold left open, a block's scroll) stands under the next; the same item's words growing as it streams keep them.
  const row = useRecycledRow();

  const blocks = useMemo(
    () =>
      markdownBlocks(words, {
        repository,
        now: Date.now(),
        zone: readerZone(),
        typed,
        githubWords,
        diagrams,
        pictures: wordPictures,
        marked,
      }),
    [words, repository, typed, githubWords, diagrams, wordPictures, marked],
  );

  // The names the words' chips found as they drew, by chip, for the blocks they were read from, so a line's label and actions say what each chip shows; the words read again start none.
  const [named, setNamed] = useState<NamedChips>({ blocks, chips: NO_NAMED_CHIPS });

  const onNamed = useCallback(
    (chip: MarkdownChip, heard: string) =>
      setNamed((held) => {
        // Note that a chip back at its words' own name lets go of the name it held, so its line says that name again.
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
    lineWidth: measured ?? known ?? width - SPACE.PAGE * 2,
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
  };

  // Note that muted words after the words run on after the last paragraph's, as Slack's "(edited)" does, and stand on a line of their own after any other block.
  const runsOn = blocks.at(-1)?.kind === MARKDOWN_BLOCK.PARAGRAPH;

  // Note that the words' pictures are one set a viewer swipes through, as a description's are, or join the set of the thread or message around them.
  return (
    <PictureSetProvider>
      <View
        onLayout={(event) => {
          // Note that a width of none, as a view hidden behind another lays out, keeps the last, so no chip is held to nothing.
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
          <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{after}</Text>
        )}
      </View>
    </PictureSetProvider>
  );
}
