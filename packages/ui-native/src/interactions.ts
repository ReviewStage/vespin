import {
  createModifier,
  createModifierWithEventListener,
  type ModifierConfig,
  scrollEdgeEffectStyle,
} from "@expo/ui/swift-ui/modifiers";
import { flow, Option, Schema } from "effect";
import type { TitleMark } from "./bar-title-model.js";
import { ROW_INSET } from "./tokens/space.js";

const MODIFIER = {
  CELL_FOCUS_RING_OFF: "vespinCellFocusRingOff",
  PROMINENT_INK: "vespinProminentInk",
  COLUMN_SUBTITLE: "vespinColumnSubtitle",
  STACK_SUBTITLE: "vespinStackSubtitle",
  STACK_SCROLL_EDGE: "vespinStackScrollEdge",
  SIDE_MARGINS: "vespinSideMargins",
  ROW_MIN_HEIGHT: "vespinRowMinHeight",
  HOLDS_PLACE: "vespinHoldsPlace",
  KEEPS_PLACE: "vespinKeepsPlace",
  FLOATING_FIELD_ROOM: "vespinFloatingFieldRoom",
  KEEPS_FIELD_IN_VIEW: "vespinKeepsFieldInView",
  DRAG_LINK: "vespinDragLink",
  DROP_PICTURES: "vespinDropPictures",
  DROP_LINK: "vespinDropLink",
  DROP_ON_ROW: "vespinDropOnRow",
  ROW_MENU: "vespinRowMenu",
  ROW_SWIPES: "vespinRowSwipes",
  ROW_HEARD: "vespinRowHeard",
  HEADER_MENU: "vespinHeaderMenu",
  ROW_TIME: "vespinRowTime",
  WORKING_BREATH: "vespinWorkingBreath",
  DICTATION_WAVE: "vespinDictationWave",
  SPARED_MARKS: "vespinSparedMarks",
  CORNER_DOT: "vespinCornerDot",
  REPLAY_PRIVATE: "vespinReplayPrivate",
  REPLAY_SHOWN_GLYPH: "vespinReplayShownGlyph",
} as const;

export const BAR_KIND = { COLUMN: "column", STACK: "stack" } as const;

export type BarKind = (typeof BAR_KIND)[keyof typeof BAR_KIND];

export function rowTime(at: number): ModifierConfig {
  return createModifier(MODIFIER.ROW_TIME, { at });
}

export function workingBreath(): ModifierConfig {
  return createModifier(MODIFIER.WORKING_BREATH, {});
}

export interface DictationWaveOptions {
  readonly level: number;
  readonly active: boolean;
  readonly barWidth: number;
  readonly barGap: number;
  readonly restRatio: number;
}

export function dictationWave(options: DictationWaveOptions): ModifierConfig {
  return createModifier(MODIFIER.DICTATION_WAVE, { ...options });
}

export interface SparedMarksOptions {
  readonly drops: readonly number[];
  readonly ends: readonly boolean[];
  readonly endGap: number;
  readonly gap: number;
  readonly bareGap: number;
  readonly endInset: number;
}

export function sparedMarks(options: SparedMarksOptions): ModifierConfig {
  return createModifier(MODIFIER.SPARED_MARKS, {
    ...options,
    drops: [...options.drops],
    ends: [...options.ends],
  });
}

export interface CornerDotOptions {
  readonly color: string;
  readonly size: number;
  readonly gap: number;
  readonly bottom?: boolean | undefined;
}

export function cornerDot(options: CornerDotOptions): ModifierConfig {
  return createModifier(MODIFIER.CORNER_DOT, { ...options });
}

export function replayPrivate(): ModifierConfig {
  return createModifier(MODIFIER.REPLAY_PRIVATE, {});
}

export function replayShownGlyph(
  image: { readonly assetName: string } | { readonly systemName: string },
  color: string,
): ModifierConfig {
  return createModifier(MODIFIER.REPLAY_SHOWN_GLYPH, { ...image, color });
}

export function cellFocusRingOff(): ModifierConfig {
  return createModifier(MODIFIER.CELL_FOCUS_RING_OFF, {});
}

export type OwnInk = { readonly color: string } | { readonly secondary: true };

export function prominentInk(
  own: OwnInk,
  { tint = false }: { readonly tint?: boolean } = {},
): ModifierConfig {
  return createModifier(MODIFIER.PROMINENT_INK, { ...own, tint });
}

export function barSubtitle(
  bar: BarKind,
  subtitle: string | undefined,
  leading = false,
  titleMark?: BarTitleMark,
  inked: readonly InkedWords[] = [],
): ModifierConfig {
  if (bar === BAR_KIND.COLUMN)
    return createModifier(MODIFIER.COLUMN_SUBTITLE, { subtitle: subtitle ?? "", leading });

  return createModifier(MODIFIER.STACK_SUBTITLE, {
    subtitle: subtitle ?? "",
    leading,
    title: titleMark?.title ?? "",
    titleMark: titleMark?.asset ?? "",
    titleGap: ROW_INSET.GUTTER,
    titleMarkInk: titleMark?.ink?.light ?? "",
    titleMarkInkDark: titleMark?.ink?.dark ?? "",
    titleEmoji: titleMark?.emoji?.emoji ?? "",
    titleEmojiFill: titleMark?.emoji?.fill ?? "",
    titleEmojiFillDark: titleMark?.emoji?.fillDark ?? "",
    titleEmojiEdge: titleMark?.emoji?.edge ?? "",
    runs: inked.map((run) =>
      run.ink === undefined ? { text: run.words } : { text: run.words, color: run.ink },
    ),
  });
}

export type InkedWords = { readonly words: string; readonly ink?: string | undefined };

export type BarTitleMark = TitleMark & {
  readonly title: string;
};

export function stackScrollEdge({
  inline = false,
}: {
  readonly inline?: boolean;
} = {}): ModifierConfig {
  return createModifier(MODIFIER.STACK_SCROLL_EDGE, { inline });
}

export function softTopEdge(): ModifierConfig {
  return scrollEdgeEffectStyle("soft", "top");
}

export function sideMargins(length: number): ModifierConfig {
  return createModifier(MODIFIER.SIDE_MARGINS, { length });
}

export function rowMinHeight(height: number): ModifierConfig {
  return createModifier(MODIFIER.ROW_MIN_HEIGHT, { height });
}

export interface KeyedRows {
  readonly keys: readonly string[];
  readonly lead: number;
}

export function holdsPlace(rows?: KeyedRows): ModifierConfig {
  return createModifier(
    MODIFIER.HOLDS_PLACE,
    rows === undefined ? {} : { keys: [...rows.keys], lead: rows.lead, keyed: true },
  );
}

export function keepsPlace(): ModifierConfig {
  return createModifier(MODIFIER.KEEPS_PLACE, {});
}

export function floatingFieldRoom(): ModifierConfig {
  return createModifier(MODIFIER.FLOATING_FIELD_ROOM, {});
}

export function keepsFieldInView(): ModifierConfig {
  return createModifier(MODIFIER.KEEPS_FIELD_IN_VIEW, {});
}

export function dragLink(url: string): ModifierConfig {
  return createModifier(MODIFIER.DRAG_LINK, { url });
}

const DroppedPicturesSchema = Schema.Struct({
  uris: Schema.Array(Schema.String),
  dropped: Schema.optionalKey(Schema.Number),
});

const DroppedLinkSchema = Schema.Struct({ url: Schema.String });

const DroppedFileSchema = Schema.Struct({
  uri: Schema.String,
  name: Schema.String,
  mimeType: Schema.String,
});

const RowDropSchema = Schema.Struct({
  pictures: Schema.Array(Schema.String),
  files: Schema.Array(DroppedFileSchema),
  texts: Schema.Array(Schema.String),
  unreadable: Schema.Number,
});

export type DroppedFile = typeof DroppedFileSchema.Type;

export type RowDrop = typeof RowDropSchema.Type;

const decodeRowDrop = Schema.decodeUnknownOption(RowDropSchema);

const PressedPlaceSchema = Schema.Struct({ path: Schema.Array(Schema.Number) });

const decodePressedPlace = Schema.decodeUnknownOption(PressedPlaceSchema);

const HeaderMenuEventSchema = Schema.Union([
  PressedPlaceSchema,
  Schema.Struct({ fold: Schema.Literal(true) }),
]);

const decodeHeaderMenuEvent = Schema.decodeUnknownOption(HeaderMenuEventSchema);

const decodeDroppedPictures = Schema.decodeUnknownOption(DroppedPicturesSchema);
const decodeDroppedLink = Schema.decodeUnknownOption(DroppedLinkSchema);

export interface DroppedPictures {
  readonly uris: readonly string[];
  readonly unreadable: number;
}

export type TakeDroppedPictures = (pictures: DroppedPictures | Promise<DroppedPictures>) => void;

export function dropPictures(onDrop: (pictures: DroppedPictures) => void): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.DROP_PICTURES,
    flow(
      decodeDroppedPictures,
      Option.match({
        onNone: () => undefined,
        onSome: ({ uris, dropped }) => {
          const unreadable = Math.max(0, (dropped ?? uris.length) - uris.length);

          if (uris.length + unreadable > 0) onDrop({ uris, unreadable });
        },
      }),
    ),
  );
}

export function dropLink(onDrop: (url: string) => void): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.DROP_LINK,
    flow(
      decodeDroppedLink,
      Option.map(({ url }) => onDrop(url)),
    ),
  );
}

export interface RowDropFill {
  readonly color: string;
  readonly corner: number;
  readonly leading: number;
  readonly trailing: number;
  readonly vertical: number;
}

export function rowDropCarries(drop: RowDrop): boolean {
  return drop.pictures.length + drop.files.length + drop.texts.length > 0 || drop.unreadable > 0;
}

export function dropOnRow(fill: RowDropFill, onDrop: (drop: RowDrop) => void): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.DROP_ON_ROW,
    flow(
      decodeRowDrop,
      Option.map((drop) => (rowDropCarries(drop) ? onDrop(drop) : undefined)),
    ),
    {
      fill: fill.color,
      corner: fill.corner,
      leading: fill.leading,
      trailing: fill.trailing,
      vertical: fill.vertical,
    },
  );
}

export function rowMenu(
  menu: string,
  previewed: boolean,
  onPress: (path: readonly number[]) => void,
  card = 0,
): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.ROW_MENU,
    flow(
      decodePressedPlace,
      Option.map(({ path }) => onPress(path)),
    ),
    { menu, previewed, card },
  );
}

export function rowSwipes(
  swipes: string,
  onPress: (path: readonly number[]) => void,
): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.ROW_SWIPES,
    flow(
      decodePressedPlace,
      Option.map(({ path }) => onPress(path)),
    ),
    { swipes },
  );
}

export function rowHeard(menu: string, onPress: (path: readonly number[]) => void): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.ROW_HEARD,
    flow(
      decodePressedPlace,
      Option.map(({ path }) => onPress(path)),
    ),
    { menu },
  );
}

export function headerMenu(
  menu: string,
  onPress: (path: readonly number[]) => void,
  fold: (() => void) | undefined,
): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.HEADER_MENU,
    flow(
      decodeHeaderMenuEvent,
      Option.map((event) => ("path" in event ? onPress(event.path) : fold?.())),
    ),
    { menu, folds: fold !== undefined },
  );
}
