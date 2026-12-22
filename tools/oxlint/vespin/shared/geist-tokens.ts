import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";
import { scanCss } from "./style-guard.ts";

const TOKEN_FOLDER = "packages/ui/src/tokens/";
const THEME_SHEET = "packages/ui/src/tailwind/theme.css";

const GEIST_SHEETS: ReadonlySet<string> = new Set([
  `${TOKEN_FOLDER}geist.css`,
  `${TOKEN_FOLDER}geist-scale.css`,
]);

const IDENTITY_SHEETS: ReadonlySet<string> = new Set([
  `${TOKEN_FOLDER}identity.css`,
  `${TOKEN_FOLDER}manager-face.css`,
  `${TOKEN_FOLDER}file-icon.css`,
]);

export const GEIST_EXCEPTIONS: Readonly<Record<string, string>> = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.NonEmptyString, Schema.NonEmptyString)),
)(readPluginFile("geist-exceptions.json"));

const HEX = /#[0-9a-f]{3,8}\b/giu;
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/iu;
const COLOR_TOKEN = /^--(?:ui-)?color-/u;
const VARIABLE_NAME = /--[\w-]+/gu;
const COLOR_WORD = /(?<![\w#-])[a-z][a-z-]*/giu;
const TAKEN_COLOR_WORDS: ReadonlySet<string> = new Set([
  "var",
  "light-dark",
  "color-mix",
  "in",
  "srgb",
  "oklab",
  "transparent",
  "currentcolor",
]);
const SCALE_TOKEN =
  /^--(?:radius|text|leading|tracking|font-weight)-|^--ui-(?:type|weight|radius)-|^--ui-display-[\w-]+-size$|-(?:radius|leading|tracking|weight)$/u;
const WEIGHT_TOKEN = /weight/u;
const FIXED_LENGTH = /(?<![\w.-])-?(?:\d*\.)?\d*[1-9]\d*(?:\.\d+)?(?:px|rem|pt)\b/iu;
const FIXED_WEIGHT = /(?<![\w.-])[1-9]\d{2}\b/u;

export interface GeistViolation {
  readonly token: string;
  readonly line: number;
  readonly excerpt: string;
}

export function isGeistBacked(file: string): boolean {
  if (GEIST_SHEETS.has(file) || IDENTITY_SHEETS.has(file)) return false;
  return file === THEME_SHEET || (file.startsWith(TOKEN_FOLDER) && file.endsWith(".css"));
}

export function geistSteps(sheet: string): ReadonlySet<string> {
  return new Set([...sheet.matchAll(HEX)].map(([hex]) => hex.toLowerCase()));
}

function holdsNamedColor(value: string): boolean {
  return [...value.replace(VARIABLE_NAME, " ").matchAll(COLOR_WORD)].some(
    ([word]) => !TAKEN_COLOR_WORDS.has(word.toLowerCase()),
  );
}

function offGeist(token: string, value: string, steps: ReadonlySet<string>): boolean {
  if (COLOR_FUNCTION.test(value)) return true;
  if ([...value.matchAll(HEX)].some(([hex]) => !steps.has(hex.toLowerCase()))) return true;
  if (COLOR_TOKEN.test(token) && holdsNamedColor(value)) return true;
  if (!SCALE_TOKEN.test(token)) return false;
  return FIXED_LENGTH.test(value) || (WEIGHT_TOKEN.test(token) && FIXED_WEIGHT.test(value));
}

export function geistViolations(
  text: string,
  steps: ReadonlySet<string>,
): readonly GeistViolation[] {
  return scanCss(text).blocks.flatMap((block) =>
    block.declarations
      .filter(
        ({ property, value }) => property.startsWith("--") && offGeist(property, value, steps),
      )
      .map(({ property, value, line }) => ({
        token: property,
        line,
        excerpt: `${property}: ${value}`,
      })),
  );
}
