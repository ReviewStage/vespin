// interactions.ts -- the modifiers @expo/ui lacks, which the app's native module registers (`apps/mobile/modules/native-interactions`): the keyboard focus's ring left off a list's row, a mark inked as its row's selection is prominent or not, a bar's subtitle under its title, a list followed by the stack's large title, a list's rows set in from its sides, a list's least row height, a list's rows held still as rows land above them, a list keeping its focused field over the keyboard, a list's rows scrolled clear of a search field on the keyboard, a view dragged out as its link, pictures or a link dropped on a view, a row's long press menu, swipes, and VoiceOver Actions and a section header's menu built from data, and a row's time said and moved on natively.

import {
  createModifier,
  createModifierWithEventListener,
  type ModifierConfig,
} from "@expo/ui/swift-ui/modifiers";
import { flow, Option, Schema } from "effect";
import { ROW_INSET } from "./tokens/space.js";

/** The names the native module registers each modifier under, which its Swift names too. */
const MODIFIER = {
  CELL_FOCUS_RING_OFF: "vespinCellFocusRingOff",
  PROMINENT_INK: "vespinProminentInk",
  FILL_OFF_PROMINENCE: "vespinFillOffProminence",
  COLUMN_SUBTITLE: "vespinColumnSubtitle",
  STACK_SUBTITLE: "vespinStackSubtitle",
  STACK_SCROLL_EDGE: "vespinStackScrollEdge",
  SIDE_MARGINS: "vespinSideMargins",
  ROW_MIN_HEIGHT: "vespinRowMinHeight",
  HOLDS_PLACE: "vespinHoldsPlace",
  FLOATING_FIELD_ROOM: "vespinFloatingFieldRoom",
  KEEPS_FIELD_IN_VIEW: "vespinKeepsFieldInView",
  DRAG_LINK: "vespinDragLink",
  DROP_PICTURES: "vespinDropPictures",
  DROP_LINK: "vespinDropLink",
  ROW_MENU: "vespinRowMenu",
  ROW_SWIPES: "vespinRowSwipes",
  ROW_HEARD: "vespinRowHeard",
  HEADER_MENU: "vespinHeaderMenu",
  ROW_TIME: "vespinRowTime",
} as const;

/** Which bar a subtitle stands under: a split view column's, SwiftUI's own, or the native stack's a compact screen is pushed under. */
export const BAR_KIND = { COLUMN: "column", STACK: "stack" } as const;

export type BarKind = (typeof BAR_KIND)[keyof typeof BAR_KIND];

/**
 * A row's time said by the native module from the moment `at`, in epoch
 * milliseconds, as `@repo/features/time-format`'s `sinceText` says it ("now",
 * "5m", "3h", "Oct 1"), and heard as `sinceHeard` says it, moved on by
 * SwiftUI's own minute timeline and on the app's return to the front, so no
 * row draws again in JavaScript as the minute turns. It stands on a `Text`
 * and draws in that text's place, the text's own font and inks around it; a
 * build without the module draws the text as it was given.
 */
export function rowTime(at: number): ModifierConfig {
  return createModifier(MODIFIER.ROW_TIME, { at });
}

/** A list's row whose cell draws no keyboard focus ring, such as a row of a list that keeps a selection, which its own fill already shows; the views inside the row keep their own focus effects. */
export function cellFocusRingOff(): ModifierConfig {
  return createModifier(MODIFIER.CELL_FOCUS_RING_OFF, {});
}

/** A mark's own ink: a color, or the system's secondary style, as a sidebar row's time takes. */
export type OwnInk = { readonly color: string } | { readonly secondary: true };

/**
 * A mark's ink on a list's selection: the system's primary style while its
 * row stands on a prominent selection (the sidebar's tint while its list
 * holds the focus), and its `own` ink otherwise, as on the selection's soft
 * gray. Note that it stands in the place of the mark's own ink rather than
 * inside it, since the primary style resolves against the ink around it and
 * took the mark's own copper on the copper fill. With `tint`, it sets the
 * view's tint, such as a gauge's, rather than its foreground.
 */
export function prominentInk(
  own: OwnInk,
  { tint = false }: { readonly tint?: boolean } = {},
): ModifierConfig {
  return createModifier(MODIFIER.PROMINENT_INK, { ...own, tint });
}

/** A capsule of `color` under a view, such as a needs-you count's, left off while its row stands on a prominent selection, whose tint the capsule vanished into. */
export function fillOffProminence(color: string): ModifierConfig {
  return createModifier(MODIFIER.FILL_OFF_PROMINENCE, { color });
}

/**
 * A bar's subtitle under its title, as Mail names its filter under Inbox:
 * SwiftUI's own, for a split view's column, or the native stack's, for a
 * compact screen, whose bar no SwiftUI modifier reaches. Note that a view
 * takes it whether or not it has a subtitle, an empty one drawing none,
 * since adding or removing a modifier redraws everything under the view.
 * A stack's subtitle may stand in `inked` runs, some in an ink of their
 * own, which a build without them draws as the plain `subtitle`.
 */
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
    // Mail's gap between a row's mark and its words.
    titleGap: ROW_INSET.GUTTER,
    titleEmoji: titleMark?.emoji?.emoji ?? "",
    titleEmojiFill: titleMark?.emoji?.fill ?? "",
    titleEmojiFillDark: titleMark?.emoji?.fillDark ?? "",
    titleEmojiEdge: titleMark?.emoji?.edge ?? "",
    runs: inked.map((run) =>
      run.ink === undefined ? { text: run.words } : { text: run.words, color: run.ink },
    ),
  });
}

/** A run of a stack bar's subtitle: its words, and the ink they take where they take one of their own, the subtitle's own gray elsewhere. */
export type InkedWords = { readonly words: string; readonly ink?: string | undefined };

/** A picture of the asset catalog a stack's bar leads its title with, such as a Manager's face, `ROW_INSET.GUTTER` clear of the title it leads; an emoji on its disc in the picture's place where one is given, such as a Manager's emoji face. */
export type BarTitleMark = {
  readonly title: string;
  readonly asset: string;
  readonly emoji?:
    | {
        readonly emoji: string;
        readonly fill: string;
        readonly fillDark: string;
        /** The hairline the disc stands inside in the light alone. */
        readonly edge: string;
      }
    | undefined;
};

/**
 * A list the native stack's bar follows as it scrolls, so a tab root's large
 * title collapses into the bar as Mail's does, and a search field standing
 * in the bar (`hideWhenScrolling` off) stands over the list's top edge
 * effect, which UIKit never finds on its own inside a hosting controller.
 * Note that for a list it acts only under a stack bar standing a large title
 * or a standing search field, so every list may carry it, a pushed page's
 * plain bar, a field the bar tucks away, and a split view's column standing
 * as before; for a page's own scroll (`inline`) it acts under an inline bar
 * too, so the bar draws the system's scroll edge over what scrolls under it.
 */
export function stackScrollEdge({
  inline = false,
}: {
  readonly inline?: boolean;
} = {}): ModifierConfig {
  return createModifier(MODIFIER.STACK_SCROLL_EDGE, { inline });
}

/** A scroll view's content set in from its sides by `length` points, SwiftUI's `contentMargins` for its scroll content, while the scroll view keeps its whole width, so the ground beside the content still scrolls it. */
export function sideMargins(length: number): ModifierConfig {
  return createModifier(MODIFIER.SIDE_MARGINS, { length });
}

/** The least height a list's rows stand at, in points, SwiftUI's `defaultMinListRowHeight`, so a row's own padding sets its height above it; a row whose words grow with Dynamic Type grows past it. */
export function rowMinHeight(height: number): ModifierConfig {
  return createModifier(MODIFIER.ROW_MIN_HEIGHT, { height });
}

/** A list's rows as its caller keys them, all in one section: `lead` rows standing before the keyed ones, then a row per key in the order they stand. */
export interface KeyedRows {
  readonly keys: readonly string[];
  readonly lead: number;
}

/**
 * A list whose rows stand still on the screen as rows land above them, as
 * Mail's and Slack's do, so the row a thumb is about to tap stays under it;
 * scrolled to its very top, a new row shows there as before. Note that it is
 * the app's own, since SwiftUI's `scrollPosition(id:)` holds a lazy stack
 * but never a `List`, and it leaves the list as the system scrolls it under
 * the reader's finger, on an iOS it was not proven on, or where it finds no
 * one collection view. Handed its rows' keys (`rows`), it keeps the row the
 * reader reads by its key, so a row drawn anew, moved, or landing above
 * never moves the list; without them, by where the rows stand.
 */
export function holdsPlace(rows?: KeyedRows): ModifierConfig {
  return createModifier(
    MODIFIER.HOLDS_PLACE,
    rows === undefined ? {} : { keys: [...rows.keys], lead: rows.lead, keyed: true },
  );
}

/**
 * A list whose rows scroll clear of a search field floating on the keyboard,
 * as Apple's own search tabs' results do: while a search bar's field takes
 * the keyboard's words standing on it over the list's foot, such as the
 * Search tab's or a compact bar's integrated field, the room it takes above
 * the keyboard's top is added to the list's bottom content and indicator
 * margins, measured from UIKit's own frames, since SwiftUI insets a hosted
 * list for the keyboard alone.
 */
export function floatingFieldRoom(): ModifierConfig {
  return createModifier(MODIFIER.FLOATING_FIELD_ROOM, {});
}

/**
 * A list that keeps the field holding the keyboard over the keyboard as the
 * row it stands in grows, lifting it just over the keyboard, such as a feed
 * card whose box stands an `@`'s list over its field, as the system keeps a
 * focused field in view. Note that it is the app's own, since a `List`
 * scrolls a field into view only as it takes the keyboard, and SwiftUI's
 * `scrollPosition(id:)` never moves a `List`; a field the reader scrolled out
 * of view is left there.
 */
export function keepsFieldInView(): ModifierConfig {
  return createModifier(MODIFIER.KEEPS_FIELD_IN_VIEW, {});
}

/** A view dragged out as its link: another app takes it as a URL, and a place here that takes a link reads it back. */
export function dragLink(url: string): ModifierConfig {
  return createModifier(MODIFIER.DRAG_LINK, { url });
}

/** What a drop of pictures sends: the addresses of the files it kept, in the order they were dropped, and how many were dropped, which an older build leaves out. */
const DroppedPicturesSchema = Schema.Struct({
  uris: Schema.Array(Schema.String),
  dropped: Schema.optionalKey(Schema.Number),
});

/** What a drop of a link sends: its address. */
const DroppedLinkSchema = Schema.Struct({ url: Schema.String });

/** What a press in a row's menu or on its swipe sends: the item's place, its group or edge's first, then its place in each menu within. */
const PressedPlaceSchema = Schema.Struct({ path: Schema.Array(Schema.Number) });

const decodePressedPlace = Schema.decodeUnknownOption(PressedPlaceSchema);

/** What a section header's menu sends: an item's place, as a row's menu sends it, or its fold, the menu button's primary action. */
const HeaderMenuEventSchema = Schema.Union([
  PressedPlaceSchema,
  Schema.Struct({ fold: Schema.Literal(true) }),
]);

const decodeHeaderMenuEvent = Schema.decodeUnknownOption(HeaderMenuEventSchema);

const decodeDroppedPictures = Schema.decodeUnknownOption(DroppedPicturesSchema);
const decodeDroppedLink = Schema.decodeUnknownOption(DroppedLinkSchema);

/** Pictures dropped on a view, from Photos, Files, or another app, each kept as a JPEG and handed on by its file's address, with how many could not be kept, so the holder can say so; an event of no shape this reads is passed over. */
export function dropPictures(
  onDrop: (uris: readonly string[], unreadable: number) => void,
): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.DROP_PICTURES,
    flow(
      decodeDroppedPictures,
      Option.match({
        onNone: () => undefined,
        onSome: ({ uris, dropped }) => {
          const unreadable = Math.max(0, (dropped ?? uris.length) - uris.length);

          if (uris.length + unreadable > 0) onDrop(uris, unreadable);
        },
      }),
    ),
  );
}

/** A link dropped on a view, such as a task's row dragged onto a section, handed on by its address. */
export function dropLink(onDrop: (url: string) => void): ModifierConfig {
  return createModifierWithEventListener(
    MODIFIER.DROP_LINK,
    flow(
      decodeDroppedLink,
      Option.map(({ url }) => onDrop(url)),
    ),
  );
}

/**
 * A row's long press menu, SwiftUI's own, which the native module builds from
 * `menu`, the row's menu tree as JSON (`menuTree`, and its preview's,
 * `previewTree`, where `previewed`), only as a long press opens it, so a row holds no view of
 * an item or a preview nobody opened. A press hands on the place of the item
 * pressed (`menuPressAt`). Note that it stands on the row's content inside
 * its frame, so the menu lifts the row's words as the system's own does;
 * with `card`, its corners, the content lifts as a rounded card capped to
 * the room beside the menu (`LiftedCardShape` in `RowMenu.swift`).
 */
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

/**
 * A row's swipes from either edge, SwiftUI's own swipe actions, which the
 * native module builds from `swipes`, the trees of both edges as JSON
 * (`swipeTree`): a press hands on the place of the item pressed, its edge's
 * first, trailing then leading. Note that it stands on the row's frame, the
 * list's row itself, since a list reads swipes off its row alone.
 */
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

/**
 * A row's VoiceOver Actions, the rotor's list a person flicks through, which
 * the native module reads from `menu`, the same tree its long press menu is
 * built from (each node's `heard` words), only while VoiceOver, Switch
 * Control, or a hardware keyboard reads them, so a row's redraw builds
 * nothing for them otherwise. The press of the one run hands on its place
 * in the menu, as the menu's own press does. Note that it stands on the
 * row's frame after the row is made one element, since a view that ignores
 * its children's accessibility offers these and no others.
 */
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

/**
 * A section header's menu: the system's menu button around the header,
 * which the native module builds from `menu`, the header's menu tree as JSON
 * (`menuTree`), only as the menu opens. A tap runs `fold` where one is
 * given, its primary action, and a long press opens the menu; a header with
 * no fold opens it on a tap. A press hands on the place of the item pressed
 * (`menuPressAt`).
 */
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
