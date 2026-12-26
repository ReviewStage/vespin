import { MAX_TASK_NUMBER } from "@repo/wire/tasks";

const TASK_FALLBACK_PREFIX = "TASK";

const MAX_PREFIX_CHARS = 4;

export function taskKeyPrefix(workspaceName: string): string {
  const words = workspaceName
    .replaceAll(/['’]/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);

  if (words.length === 0) return TASK_FALLBACK_PREFIX;

  const prefix =
    words.length === 1
      ? Array.from(words[0] ?? "").slice(0, MAX_PREFIX_CHARS)
      : words.slice(0, MAX_PREFIX_CHARS).map((word) => Array.from(word)[0] ?? "");

  return prefix.join("").toLocaleUpperCase();
}

export function taskKey(workspaceName: string, number: number): string {
  return `${taskKeyPrefix(workspaceName)}-${number}`;
}

const STRICT_PREFIX = String.raw`[\p{Lu}\p{N}]{1,4}`;

const LENIENT_PREFIX = String.raw`[\p{L}\p{N}]+`;

const NUMBER = String.raw`[1-9]\d*`;

const STRICT_KEY = new RegExp(`^(${STRICT_PREFIX})-(${NUMBER})$`, "u");

const LENIENT_KEY = new RegExp(`^(?:(${LENIENT_PREFIX})-)?(${NUMBER})$`, "u");

const KEY_IN_WORDS = new RegExp(
  String.raw`(?<![\p{L}\p{N}_\-/.#@])${STRICT_PREFIX}-${NUMBER}(?![\p{L}\p{N}_/#]|[-.][\p{L}\p{N}])`,
  "gu",
);

export interface TaskKeyParts {
  readonly prefix: string | undefined;
  readonly number: number;
}

function cappedNumber(digits: string | undefined): number | undefined {
  const number = Number(digits);

  return Number.isSafeInteger(number) && number >= 1 && number <= MAX_TASK_NUMBER
    ? number
    : undefined;
}

function keyPartsOf(grammar: RegExp, words: string): TaskKeyParts | undefined {
  const parts = grammar.exec(words);
  const number = cappedNumber(parts?.[2]);

  return number === undefined ? undefined : { prefix: parts?.[1], number };
}

export function taskNumberIn(words: string): number | undefined {
  const parts = keyPartsOf(LENIENT_KEY, words);

  return parts?.prefix === undefined ? parts?.number : undefined;
}

export function writtenTaskKeyOf(words: string): TaskKeyParts | undefined {
  return keyPartsOf(STRICT_KEY, words);
}

export function typedTaskKeyOf(words: string): TaskKeyParts | undefined {
  return keyPartsOf(LENIENT_KEY, words);
}

export interface KeySpan<Known> {
  readonly key: string;
  readonly start: number;
  readonly end: number;
  readonly known: Known;
}

export function keyWordsIn(words: string): readonly KeySpan<undefined>[] {
  return [...words.matchAll(KEY_IN_WORDS)].flatMap((match) =>
    writtenTaskKeyOf(match[0]) === undefined
      ? []
      : [
          {
            key: match[0],
            start: match.index,
            end: match.index + match[0].length,
            known: undefined,
          },
        ],
  );
}

export function keySpansIn<Known>(
  words: string,
  known: ReadonlyMap<string, Known>,
): readonly KeySpan<Known>[] {
  return keyWordsIn(words).flatMap((span) => {
    const held = known.get(span.key);

    return held === undefined ? [] : [{ ...span, known: held }];
  });
}

export function namesTaskKey(words: string, key: string): boolean {
  return words.trim().toLocaleUpperCase() === key;
}
