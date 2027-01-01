export const INLINE_CODE_SCALE = 0.88;

export const INLINE_CODE_PAD = "\u00A0";

export const INLINE_CODE_PAD_TRIM = 0.4;

const MAY_BREAK = "\u200B";

const NO_BREAK = "\u2060";

const KEPT_WHOLE = 16;

const LONGEST_PART = 24;

const PARTS =
  /(?<=[\p{L}\p{N})\]}][/\\_:,=&?|;-])(?=[^/\\_:,=&?|;-])|(?<=[\p{L}\p{N}])(?=\.\p{L}[^.]{4,})|(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u;

const BESIDE_PUNCTUATION = /(?<=[!-/:-@[-`{-~])(?=.)|(?<=.)(?=[!-/:-@[-`{-~])/gu;

const PAST_DASHES = /(?<=[^-])/u;

const ASCII = /^[!-~]+$/u;

function keptWhole(part: string): string {
  return part.replace(BESIDE_PUNCTUATION, NO_BREAK);
}

function drawnPart(part: string): string {
  return part.length > LONGEST_PART && ASCII.test(part)
    ? part.split(PAST_DASHES).map(keptWhole).join(MAY_BREAK)
    : keptWhole(part);
}

function drawnWord(word: string): string {
  return word.length <= KEPT_WHOLE
    ? keptWhole(word)
    : word.split(PARTS).map(drawnPart).join(MAY_BREAK);
}

export function inlineCodeWords(code: string): string {
  return `${NO_BREAK}${code.split(" ").map(drawnWord).join(" ")}${NO_BREAK}`;
}
