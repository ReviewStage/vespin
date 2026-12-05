import { matchesTokens, searchTokens } from "./search-tokens.js";
import {
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_KIND,
  type TaskSectionIcon,
} from "./task-section-wire.js";
import { sectionGlyphWords } from "./task-sections-model.js";

const RENAMED_GLYPH = new Map<string, string>([[TASK_SECTION_GLYPH.FLASK, "flask-conical"]]);

const SUGGESTED_GLYPHS = Object.values(TASK_SECTION_GLYPH).map(
  (glyph) => RENAMED_GLYPH.get(glyph) ?? glyph,
);

const SUGGESTED_RANK = new Map(SUGGESTED_GLYPHS.map((glyph, at) => [glyph, at]));

export interface GlyphChoice {
  readonly glyph: string;
  readonly label: string;
  readonly words: readonly string[];
}

function glyphName(pascal: string): string {
  return (pascal.match(/[A-Z][^A-Z]*|^[^A-Z]+/g) ?? []).map((word) => word.toLowerCase()).join("-");
}

export function glyphKey(glyph: string): string {
  const drawn = RENAMED_GLYPH.get(glyph) ?? glyph;

  return drawn
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

export function isSuggestedGlyph(glyph: string): boolean {
  return SUGGESTED_GLYPHS.includes(glyph);
}

function sameIcon(a: TaskSectionIcon, b: TaskSectionIcon): boolean {
  if (a.kind === TASK_SECTION_ICON_KIND.EMOJI) {
    return b.kind === TASK_SECTION_ICON_KIND.EMOJI && a.emoji === b.emoji;
  }

  return b.kind === TASK_SECTION_ICON_KIND.GLYPH && glyphKey(a.glyph) === glyphKey(b.glyph);
}

export function recentIcons(
  recent: readonly TaskSectionIcon[],
  chosen: TaskSectionIcon,
  most: number,
): TaskSectionIcon[] {
  return [chosen, ...recent.filter((one) => !sameIcon(one, chosen))].slice(0, most);
}

export function glyphChoices(keys: readonly string[]): GlyphChoice[] {
  const choices = keys.map((key): GlyphChoice => {
    const glyph = glyphName(key);

    return { glyph, label: sectionGlyphWords(glyph), words: [glyph.split("-").join(" ")] };
  });

  const rank = (choice: GlyphChoice) => SUGGESTED_RANK.get(choice.glyph) ?? SUGGESTED_GLYPHS.length;

  return choices.sort(
    (a, b) => rank(a) - rank(b) || (a.glyph < b.glyph ? -1 : a.glyph > b.glyph ? 1 : 0),
  );
}

export function findGlyphs(choices: readonly GlyphChoice[], query: string): readonly GlyphChoice[] {
  const tokens = searchTokens(query);

  if (tokens.length === 0) return choices;

  return choices.filter((choice) => matchesTokens(choice.words, tokens));
}
