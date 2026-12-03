/**
 * workspace-key.ts -- the key a window names a workspace's numbered thing by: its workspace's prefix and its number, as `ACME-42`; the one grammar that reads one back, as written or as typed; and a task's key found among other words.
 *
 * The prefix is read off the workspace's name rather than kept, so it
 * follows a rename: the initials of a name of several words, or the head of
 * a name of one, upper-cased, so "Acme" is ACME and "Lunar Labs" is LL. A
 * task's number is its workspace's, counted from one and never reused, so
 * its key names one task of the workspace for good.
 */

/** The prefix a task's key falls back on where the workspace's name holds no letter or digit. */
const TASK_FALLBACK_PREFIX = "TASK";

/** The most characters a prefix spells. */
const MAX_PREFIX_CHARS = 4;

/** The prefix a workspace's tasks are keyed by, or `TASK_FALLBACK_PREFIX` where its name holds no letter or digit. */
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

/** A task's key in its workspace, as `ACME-42`. */
export function taskKey(workspaceName: string, number: number): string {
  return `${taskKeyPrefix(workspaceName)}-${number}`;
}

/** The largest number a task's key may name, Postgres's `integer`, so a number past it names no task rather than failing its read. */
export const MAX_TASK_NUMBER = 2_147_483_647;

/** A key's prefix as it is written, in capitals: up to four capitals or digits. */
const STRICT_PREFIX = String.raw`[\p{Lu}\p{N}]{1,4}`;

/**
 * A key's prefix as a person may type it, in any case and any length. Note
 * that its length is not held to four, because `taskKeyPrefix` upper-cases
 * after it cuts, so a name such as "ßabc" keys its tasks `SSABC`; the
 * caller compares the prefix with its workspace's own.
 */
const LENIENT_PREFIX = String.raw`[\p{L}\p{N}]+`;

/** A key's number: no leading zero, since a key is written as `taskKey` writes it and `ACME-007` names no task. */
const NUMBER = String.raw`[1-9]\d*`;

/** A whole key as it is written, in links: `ACME-42`. */
const STRICT_KEY = new RegExp(`^(${STRICT_PREFIX})-(${NUMBER})$`, "u");

/** A whole ref as a person types it: a key in any case, or its number alone. */
const LENIENT_KEY = new RegExp(`^(?:(${LENIENT_PREFIX})-)?(${NUMBER})$`, "u");

/**
 * What may be a task's key among words: a key as it is written, standing as
 * a word of its own. Note that a key in a path or an address, before it or
 * after it (`docs/STAG-1`, `STAG-1/notes`, `STAG-1.md`, `#STAG-1`,
 * `STAG-1#plan`), or one joined to more words (`STAG-1-fix`) is no key,
 * while a sentence's stop after one is no word, and that the case is held
 * to, since the keys are capitals and words in prose that happen to share
 * their letters (`utf-8`) are not keys.
 */
const KEY_IN_WORDS = new RegExp(
  String.raw`(?<![\p{L}\p{N}_\-/.#@])${STRICT_PREFIX}-${NUMBER}(?![\p{L}\p{N}_/#]|[-.][\p{L}\p{N}])`,
  "gu",
);

/** A task key's parts: its prefix as written, where it has one, and its number. */
export interface TaskKeyParts {
  readonly prefix: string | undefined;
  readonly number: number;
}

/** The number `digits` spell, where a task can carry it. */
function cappedNumber(digits: string | undefined): number | undefined {
  const number = Number(digits);

  return Number.isSafeInteger(number) && number >= 1 && number <= MAX_TASK_NUMBER
    ? number
    : undefined;
}

/** The parts `words` hold whole under `grammar`; none where they are no key or name a number no task can carry. */
function keyPartsOf(grammar: RegExp, words: string): TaskKeyParts | undefined {
  const parts = grammar.exec(words);
  const number = cappedNumber(parts?.[2]);

  return number === undefined ? undefined : { prefix: parts?.[1], number };
}

/** The number a task's number alone (`42`) names, as a link's step carries it; none for any other words. */
export function taskNumberIn(words: string): number | undefined {
  const parts = keyPartsOf(LENIENT_KEY, words);

  return parts?.prefix === undefined ? parts?.number : undefined;
}

/** The parts of a key as it is written, in capitals (`ACME-42`), as a link or the words around it hold one; none for any other words. */
export function writtenTaskKeyOf(words: string): TaskKeyParts | undefined {
  return keyPartsOf(STRICT_KEY, words);
}

/** The parts of a task's ref as a person types it, a key in any case (`acme-42`) or its number alone (`42`); none for any other words. */
export function typedTaskKeyOf(words: string): TaskKeyParts | undefined {
  return keyPartsOf(LENIENT_KEY, words);
}

/** One key found among words: the key, and where it stands in them. */
export interface KeySpan<Known> {
  readonly key: string;
  readonly start: number;
  readonly end: number;
  readonly known: Known;
}

/** Every word among `words` shaped like a task's key, in order, whether a task is listed by it or not. */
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

/**
 * Each task's key that `known` holds standing among the words, in order; a
 * word shaped like one that `known` does not hold, `UTF-8` say, is left as
 * words.
 */
export function keySpansIn<Known>(
  words: string,
  known: ReadonlyMap<string, Known>,
): readonly KeySpan<Known>[] {
  return keyWordsIn(words).flatMap((span) => {
    const held = known.get(span.key);

    return held === undefined ? [] : [{ ...span, known: held }];
  });
}

/** Whether the words typed are a task's key whole, as `stag-422` is STAG-422: the case and the space around them aside. */
export function namesTaskKey(words: string, key: string): boolean {
  return words.trim().toLocaleUpperCase() === key;
}
