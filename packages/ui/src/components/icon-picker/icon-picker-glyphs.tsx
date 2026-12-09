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
import { loadingWords, noMatchWords } from "@repo/features/words";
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

const SUGGESTED_BY_NAME = new Map<string, LucideIcon>(Object.entries(SUGGESTED_ICONS));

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

const SUGGESTED = "Suggested";

const ALL_ICONS = "All icons";

const FOUND_ICONS = "Icons";

const ICONS_FAILED = "The icons could not be loaded.";

const ICONS_READING = loadingWords("icons");

const NO_ICON_MATCH = noMatchWords({ one: "icon", many: "icons" });

const LUCIDE_KEY = ["icon-picker-glyphs"] as const;

export type LucideGlyphs = Readonly<Record<string, LucideIcon>>;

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

let ownQueries: QueryClient | undefined;

function ownQueryClient(): QueryClient {
  ownQueries ??= new QueryClient();

  return ownQueries;
}

export function useLucideGlyphs(): UseQueryResult<LucideGlyphs> {
  return useQuery(lucideQuery, useContext(QueryClientContext) ?? ownQueryClient());
}

function lucideGlyphOf(icons: LucideGlyphs, glyph: string): LucideIcon | undefined {
  const key = glyphKey(glyph);

  return Object.hasOwn(icons, key) ? icons[key] : undefined;
}

function inkOf(color: TaskSectionIconColor | undefined): string {
  return color === undefined ? "text-foreground" : COLOR_INK[color];
}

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

export interface IconPickerGlyphColors {
  readonly chosen: (glyph: string) => ReactNode;
  readonly colors: (glyph: string) => ReactNode;
  readonly onOpen: (group: string, glyph: string) => void;
  readonly onClose: () => void;
}

export interface IconPickerOpenedGlyph {
  readonly group: string;
  readonly glyph: string;
}

function isChosen(chosen: string | undefined, glyph: string): boolean {
  return chosen !== undefined && glyphKey(chosen) === glyphKey(glyph);
}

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
  opened: string | undefined;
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

function openedIn(group: string, opened: IconPickerOpenedGlyph | undefined): string | undefined {
  return opened?.group === group ? opened.glyph : undefined;
}

function glyphsNote(loaded: UseQueryResult<unknown>): string {
  if (loaded.isError) return ICONS_FAILED;

  return loaded.isSuccess ? NO_ICON_MATCH : ICONS_READING;
}

function useGlyphChoices(icons: LucideGlyphs | undefined): readonly GlyphChoice[] {
  return useMemo(() => glyphChoices(Object.keys(icons ?? {})), [icons]);
}

export interface IconPickerGlyphsBefore {
  readonly holdsChosen: boolean;
  readonly holdsAny: boolean;
  readonly draw: (stop: boolean) => ReactNode;
}

export const IconPickerGlyphs = memo(function IconPickerGlyphs({
  chosen,
  opened,
  colors,
  before,
}: {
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

  const pinned = before?.holdsChosen === true ? undefined : chosen;

  const suggested = useMemo(() => {
    const offered = choices.filter((choice) => isSuggestedGlyph(choice.glyph));
    const current = rest.find((choice) => isChosen(pinned, choice.glyph));

    return current === undefined ? offered : [current, ...offered];
  }, [choices, rest, pinned]);

  if (icons === undefined)
    return <NoteLine look={NOTE_LINE_LOOK.LIST}>{glyphsNote(loaded)}</NoteLine>;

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

export interface IconPickerGlyphsFound {
  readonly found: ((stop: boolean) => ReactNode) | undefined;
  readonly unloaded: string | undefined;
}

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
