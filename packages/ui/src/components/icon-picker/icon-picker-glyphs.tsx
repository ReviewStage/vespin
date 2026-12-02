import {
  findGlyphs,
  type GlyphChoice,
  glyphChoices,
  glyphKey,
  isSuggestedGlyph,
} from "@repo/features/section-icon-model";
import {
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_COLOR,
  type TaskSectionGlyph,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import { noMatchWords, readingWords } from "@repo/features/words";
import {
  QueryClient,
  QueryClientContext,
  queryOptions,
  type UseQueryResult,
  useQuery,
} from "@tanstack/react-query";
import { memo, type ReactNode, useContext, useMemo } from "react";
import {
  BookmarkIcon,
  BriefcaseIcon,
  BugIcon,
  CircleIcon,
  FlagIcon,
  FlaskConicalIcon,
  FolderIcon,
  HeartIcon,
  LayersIcon,
  type LucideIcon,
  RocketIcon,
  StarIcon,
  ZapIcon,
} from "../../icons/icons.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { IconPickerChoice, IconPickerGroup } from "./icon-picker.js";

/**
 * icon-picker-glyphs.tsx -- the icon picker's Lucide glyphs: a glyph drawn by its name in a color's ink, Lucide loaded whole the first time one outside the suggested is needed, and the grid's groups of glyphs, a section's icon and a Manager's face alike.
 *
 * A glyph travels by its Lucide name (`@repo/features/glyph-wire`). The few
 * the picker suggests are drawn from the bundle every window parses, so an
 * icon wearing one draws it at once; any other is drawn from the whole of
 * Lucide, a chunk of its own loaded once per window the first time an icon
 * or a picker needs it (`useLucideGlyphs`), and a name this build's Lucide
 * does not know draws an empty cell rather than failing. A glyph is drawn
 * in one of a section's inks, from the file tree's palette, which answers
 * light and dark, or, with none, the text's full ink (`NamedGlyph`).
 *
 * In a picker, a glyph is drawn in the grid's quiet ink but the one chosen,
 * which its owner draws (`IconPickerGlyphColors`), and a press floats its
 * colors from it (`IconPickerChoice`'s flyout), as an emoji picked in a
 * color does. With nothing searched, `IconPickerGlyphs` offers whatever
 * its owner offers first (a Recent), then Suggested, then every other
 * glyph by name; a search's glyphs stand under Icons (`useGlyphsFound`),
 * beside the emoji the search found (`IconPickerEmoji`'s `beside`). The
 * glyph chosen leads Suggested where it is none of them and its owner's
 * Recent does not hold it, so the icon an item wears is always the first
 * thing offered, and its colors one press away, as Notion's picker offers
 * the icon standing first.
 */

/** The glyphs drawn without loading Lucide whole, by their name on the wire. */
const SUGGESTED_ICONS = {
  [TASK_SECTION_GLYPH.FOLDER]: FolderIcon,
  [TASK_SECTION_GLYPH.STAR]: StarIcon,
  [TASK_SECTION_GLYPH.BOOKMARK]: BookmarkIcon,
  [TASK_SECTION_GLYPH.FLAG]: FlagIcon,
  [TASK_SECTION_GLYPH.ROCKET]: RocketIcon,
  [TASK_SECTION_GLYPH.ZAP]: ZapIcon,
  [TASK_SECTION_GLYPH.BUG]: BugIcon,
  [TASK_SECTION_GLYPH.FLASK]: FlaskConicalIcon,
  [TASK_SECTION_GLYPH.BRIEFCASE]: BriefcaseIcon,
  [TASK_SECTION_GLYPH.LAYERS]: LayersIcon,
  [TASK_SECTION_GLYPH.HEART]: HeartIcon,
  [TASK_SECTION_GLYPH.CIRCLE]: CircleIcon,
} as const satisfies Record<TaskSectionGlyph, LucideIcon>;

/** The suggested glyphs, looked up by any name an icon may wear. */
const SUGGESTED_BY_NAME = new Map<string, LucideIcon>(Object.entries(SUGGESTED_ICONS));

/** The ink each color of the palette draws a glyph in, from the file tree's palette, which already answers light and dark. */
const COLOR_INK = {
  [TASK_SECTION_ICON_COLOR.RED]: "text-file-icon-red",
  [TASK_SECTION_ICON_COLOR.ORANGE]: "text-file-icon-orange",
  [TASK_SECTION_ICON_COLOR.YELLOW]: "text-file-icon-yellow",
  [TASK_SECTION_ICON_COLOR.GREEN]: "text-file-icon-green",
  [TASK_SECTION_ICON_COLOR.TEAL]: "text-file-icon-teal",
  [TASK_SECTION_ICON_COLOR.BLUE]: "text-file-icon-blue",
  [TASK_SECTION_ICON_COLOR.PURPLE]: "text-file-icon-purple",
  [TASK_SECTION_ICON_COLOR.PINK]: "text-file-icon-pink",
} as const satisfies Record<TaskSectionIconColor, string>;

/** What the suggested glyphs are offered under. */
const SUGGESTED = "Suggested";

/** What every other glyph is offered under. */
const ALL_ICONS = "All icons";

/** What the glyphs a search found are offered under. */
const FOUND_ICONS = "Icons";

/** What the picker says where Lucide could not be loaded. */
const ICONS_FAILED = "The icons could not be loaded.";

/** What the picker says while Lucide loads. */
const ICONS_READING = readingWords("icons");

/** What the picker says where the search found no glyph. */
const NO_ICON_MATCH = noMatchWords({ one: "icon", many: "icons" });

/** Lucide's query, a key no other read of the window's takes. */
const LUCIDE_KEY = ["icon-picker-glyphs"] as const;

/** Lucide's every glyph, by its PascalCase name. */
export type LucideGlyphs = Readonly<Record<string, LucideIcon>>;

/**
 * The whole of Lucide's `icons`, loaded once per window the first time a
 * glyph outside the suggested ones is drawn or picked. Note that the
 * desktop's build answers this `import()` with Lucide's CommonJS build, not
 * the ES build the window's own glyphs come from (`scripts/build.mjs`'s
 * `lucideWholeOnDemand`), so the whole stays out of the bundle every
 * window parses.
 */
const lucideQuery = queryOptions({
  queryKey: LUCIDE_KEY,
  queryFn: (): Promise<LucideGlyphs> =>
    import("lucide-react").then(
      (module) => module.icons,
      () => Promise.reject(new Error(ICONS_FAILED)),
    ),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});

/** Where Lucide is kept for a surface drawn under no Query client of its own's window, as a face beside a name may be. */
let ownQueries: QueryClient | undefined;

/** This module's own Query client, made the first time a surface under none asks. */
function ownQueryClient(): QueryClient {
  ownQueries ??= new QueryClient();

  return ownQueries;
}

/**
 * Lucide whole, as TanStack Query keeps it, read the first time a glyph
 * outside the suggested ones is drawn or a picker shows them: on the
 * window's Query client, or, where whatever draws the glyph stands under
 * none, a client of this module's own, so a glyph never fails a surface
 * that never needed a query before it could wear one.
 */
export function useLucideGlyphs(): UseQueryResult<LucideGlyphs> {
  return useQuery(lucideQuery, useContext(QueryClientContext) ?? ownQueryClient());
}

/** A glyph found in Lucide's own map, or nothing for a name it does not know. */
function lucideGlyphOf(icons: LucideGlyphs, glyph: string): LucideIcon | undefined {
  const key = glyphKey(glyph);

  return Object.hasOwn(icons, key) ? icons[key] : undefined;
}

/** The ink a glyph is drawn in: its color's, or, where it has none, the text's full ink, white over a dark ground and black over a light one, rather than the quieter ink of whatever holds it. */
function inkOf(color: TaskSectionIconColor | undefined): string {
  return color === undefined ? "text-foreground" : COLOR_INK[color];
}

/** A glyph outside the suggested ones, drawn once Lucide has loaded, and an empty cell until then or where Lucide knows no such glyph. */
function LoadedGlyph({
  glyph,
  color,
}: {
  glyph: string;
  color: TaskSectionIconColor | undefined;
}): React.JSX.Element {
  const loaded = useLucideGlyphs();
  const Glyph = loaded.data === undefined ? undefined : lucideGlyphOf(loaded.data, glyph);

  if (Glyph === undefined)
    return <span className="section-glyph-blank block size-control-icon" aria-hidden="true" />;

  return <Glyph data-icon-color={color} className={inkOf(color)} />;
}

/** A glyph by its Lucide name in a color's ink, or the text's own with none: one of the suggested at once, any other once Lucide has loaded. */
export function NamedGlyph({
  glyph,
  color,
}: {
  glyph: string;
  color: TaskSectionIconColor | undefined;
}): React.JSX.Element {
  const Suggested = SUGGESTED_BY_NAME.get(glyph);

  if (Suggested !== undefined)
    return <Suggested data-icon-color={color} className={inkOf(color)} />;

  return <LoadedGlyph glyph={glyph} color={color} />;
}

/**
 * How an owner draws the glyph chosen and floats each glyph's colors, as a
 * section's icon and a Manager's face each do in their own colors; the
 * rest are drawn in the grid's quiet ink. Note that it is held across
 * presses (`useMemo`), since every cell of a group is drawn again where it
 * changes.
 */
export interface IconPickerGlyphColors {
  /** The glyph chosen drawn in its cell, in the color it was chosen in. */
  readonly chosen: (glyph: string) => ReactNode;
  /** The glyph's colors (`IconPickerColors`), floated from its cell while they stand open. */
  readonly colors: (glyph: string) => ReactNode;
  /** Hears a glyph pressed in `group`, which opens its colors, or closes them where they stand open. */
  readonly onOpen: (group: string, glyph: string) => void;
  /** Hears the colors put away, by Escape or a press away. */
  readonly onClose: () => void;
}

/** A glyph whose colors stand open over the grid: the group it was pressed in, and its name. */
export interface IconPickerOpenedGlyph {
  readonly group: string;
  readonly glyph: string;
}

/** Whether `glyph` is `chosen`, a name Lucide draws alike (`flask` and `flask-conical`) being the same glyph. */
function isChosen(chosen: string | undefined, glyph: string): boolean {
  return chosen !== undefined && glyphKey(chosen) === glyphKey(glyph);
}

/**
 * One glyph's cell, drawn chosen by its owner or in the grid's quiet ink,
 * floating its colors while `open`. Note that it is drawn again only where
 * what it shows changed, so opening a glyph's colors draws that one cell and
 * not some two thousand around it.
 */
const GlyphCell = memo(function GlyphCell({
  Glyph,
  group,
  choice,
  pressed,
  stop,
  open,
  colors,
}: {
  Glyph: LucideIcon | undefined;
  group: string;
  choice: GlyphChoice;
  pressed: boolean;
  stop: boolean;
  open: boolean;
  colors: IconPickerGlyphColors;
}): React.JSX.Element {
  const bare = Glyph === undefined ? null : <Glyph />;

  return (
    <IconPickerChoice
      label={choice.label}
      pressed={pressed}
      stop={stop}
      face={pressed ? colors.chosen(choice.glyph) : bare}
      popup
      flyout={
        open
          ? {
              label: `${choice.label} color`,
              content: colors.colors(choice.glyph),
              onClose: colors.onClose,
            }
          : undefined
      }
      onPress={() => colors.onOpen(group, choice.glyph)}
    />
  );
});

/**
 * A group of glyphs under `name`, `chosen` drawn by its owner, `opened`
 * floating its colors and `stop` the grid's tab stop. Note that it is drawn
 * again only where what it holds changed, so opening a glyph's colors walks
 * the group it stands in and not the other groups' some two thousand cells.
 */
const GlyphGroup = memo(function GlyphGroup({
  name,
  icons,
  choices,
  chosen,
  opened,
  stop,
  colors,
}: {
  name: string;
  icons: LucideGlyphs;
  choices: readonly GlyphChoice[];
  chosen: string | undefined;
  /** The glyph whose colors stand open in this group; none where they stand in another, or nowhere. */
  opened: string | undefined;
  /** The glyph that is the grid's tab stop in this group; none where it stands in another. */
  stop: string | undefined;
  colors: IconPickerGlyphColors;
}): React.JSX.Element {
  return (
    <IconPickerGroup name={name}>
      {choices.map((choice) => (
        <GlyphCell
          key={choice.glyph}
          Glyph={lucideGlyphOf(icons, choice.glyph)}
          group={name}
          choice={choice}
          pressed={isChosen(chosen, choice.glyph)}
          stop={stop === choice.glyph}
          open={opened === choice.glyph}
          colors={colors}
        />
      ))}
    </IconPickerGroup>
  );
});

/** The glyph whose colors stand open in `group`, none where they stand elsewhere. */
function openedIn(group: string, opened: IconPickerOpenedGlyph | undefined): string | undefined {
  return opened?.group === group ? opened.glyph : undefined;
}

/** What the grid says in the glyphs' place while Lucide loads or failed to; that nothing matched once it has. */
function glyphsNote(loaded: UseQueryResult<unknown>): string {
  if (loaded.isError) return ICONS_FAILED;

  return loaded.isSuccess ? NO_ICON_MATCH : ICONS_READING;
}

/** Every glyph Lucide draws, as the picker offers them, once it has loaded. */
function useGlyphChoices(icons: LucideGlyphs | undefined): readonly GlyphChoice[] {
  return useMemo(() => glyphChoices(Object.keys(icons ?? {})), [icons]);
}

/** What an owner offers before the suggested glyphs, a Recent of its own: drawn with the grid's tab stop where `stop`. */
export interface IconPickerGlyphsBefore {
  /** Whether it holds the choice standing, which then keeps the tab stop. */
  readonly holdsChosen: boolean;
  /** Whether it holds anything, so its first keeps the tab stop where nothing chosen is shown. */
  readonly holdsAny: boolean;
  readonly draw: (stop: boolean) => ReactNode;
}

/**
 * The glyphs with nothing searched: what the owner offers first (`before`),
 * then Suggested, led by the glyph chosen where it is not already offered
 * before it, then every other glyph by name, or a note while Lucide loads
 * or where it failed. The choice standing, wherever it is first shown, or
 * else the first drawn, is the grid's tab stop.
 */
export const IconPickerGlyphs = memo(function IconPickerGlyphs({
  chosen,
  opened,
  colors,
  before,
}: {
  /** The glyph chosen, by its name; none where the choice standing is no glyph. */
  chosen: string | undefined;
  opened: IconPickerOpenedGlyph | undefined;
  colors: IconPickerGlyphColors;
  before?: IconPickerGlyphsBefore | undefined;
}): React.JSX.Element {
  const loaded = useLucideGlyphs();
  const icons = loaded.data;
  const choices = useGlyphChoices(icons);

  const rest = useMemo(
    () => choices.filter((choice) => !isSuggestedGlyph(choice.glyph)),
    [choices],
  );

  // Note that the glyph chosen leads Suggested where it is none of them and `before` does not hold it, and stays in its place among the rest too.
  const pinned = before?.holdsChosen === true ? undefined : chosen;

  const suggested = useMemo(() => {
    const offered = choices.filter((choice) => isSuggestedGlyph(choice.glyph));
    const current = rest.find((choice) => isChosen(pinned, choice.glyph));

    return current === undefined ? offered : [current, ...offered];
  }, [choices, rest, pinned]);

  if (icons === undefined)
    return <NoteLine look={NOTE_LINE_LOOK.LIST}>{glyphsNote(loaded)}</NoteLine>;

  // Note that a glyph this build's Lucide does not know is chosen but shown nowhere, so the first drawn keeps the stop.
  const shownIn = (group: readonly GlyphChoice[]) =>
    group.find((choice) => isChosen(chosen, choice.glyph))?.glyph;

  const beforeStop = before?.holdsChosen === true;
  const suggestedChosen = beforeStop ? undefined : shownIn(suggested);
  const restChosen = beforeStop || suggestedChosen !== undefined ? undefined : shownIn(rest);
  const anyChosen = beforeStop || suggestedChosen !== undefined || restChosen !== undefined;
  const beforeFirst = !anyChosen && before?.holdsAny === true;
  const suggestedFirst = !anyChosen && !beforeFirst ? suggested[0]?.glyph : undefined;

  return (
    <>
      {before?.draw(beforeStop || beforeFirst)}
      <GlyphGroup
        name={SUGGESTED}
        icons={icons}
        choices={suggested}
        chosen={chosen}
        opened={openedIn(SUGGESTED, opened)}
        stop={suggestedChosen ?? suggestedFirst}
        colors={colors}
      />
      <GlyphGroup
        name={ALL_ICONS}
        icons={icons}
        choices={rest}
        chosen={chosen}
        opened={openedIn(ALL_ICONS, opened)}
        stop={restChosen}
        colors={colors}
      />
    </>
  );
});

/** What a search found of the glyphs: their group, the grid's tab stop on the first where `stop`, none where it found none; and why there is nothing to find yet, while Lucide loads or where it failed. */
export interface IconPickerGlyphsFound {
  readonly found: ((stop: boolean) => ReactNode) | undefined;
  readonly unloaded: string | undefined;
}

/** The glyphs whose name holds the words of `query`, under Icons, as a search shows them beside the emoji it found (`IconPickerEmoji`'s `beside`). */
export function useGlyphsFound({
  query,
  chosen,
  opened,
  colors,
}: {
  query: string;
  chosen: string | undefined;
  opened: IconPickerOpenedGlyph | undefined;
  colors: IconPickerGlyphColors;
}): IconPickerGlyphsFound {
  const loaded = useLucideGlyphs();
  const icons = loaded.data;
  const choices = useGlyphChoices(icons);

  const glyphs = useMemo(
    () => (icons === undefined ? [] : findGlyphs(choices, query)),
    [icons, choices, query],
  );

  const found =
    icons === undefined || glyphs.length === 0
      ? undefined
      : (stop: boolean) => (
          <GlyphGroup
            name={FOUND_ICONS}
            icons={icons}
            choices={glyphs}
            chosen={chosen}
            opened={openedIn(FOUND_ICONS, opened)}
            stop={stop ? glyphs[0]?.glyph : undefined}
            colors={colors}
          />
        );

  return { found, unloaded: loaded.isSuccess ? undefined : glyphsNote(loaded) };
}
