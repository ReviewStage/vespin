import { type AtWord, atWordAround } from "@repo/features/at-word";
import { readerZone } from "@repo/features/date-mention";
import type { Pill } from "@repo/features/pill-words";
import type { ChipMarkOf } from "./chip-mark-model.js";
import type { NativePill, NativeWord } from "./pill-field-native.js";
import { pillLook } from "./pill-look.js";

export interface CaretAtWord extends AtWord {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface CaretLine {
  readonly before: string;
  readonly after: string;
  readonly caret: number;
  readonly selected: boolean;
}

export function caretAtWord(line: CaretLine): CaretAtWord | undefined {
  if (line.selected) return undefined;
  const word = atWordAround(line.before, line.after);

  if (word === undefined) return undefined;
  const typed = `@${word.query}`;

  return {
    ...word,
    start: line.caret - typed.length,
    end: line.caret + word.rest,
    text: typed + line.after.slice(0, word.rest),
  };
}

export function toldWord(word: CaretAtWord | undefined): NativeWord | undefined {
  return word === undefined ? undefined : { start: word.start, text: word.text };
}

export function drawnPill(pill: Pill, repository: string | null, markOf?: ChipMarkOf): NativePill {
  const reading = { repository, now: Date.now(), zone: readerZone() };

  return { markdown: pill.markdown, ...pillLook(pill, reading, markOf) };
}

export function sameAtWord(one: CaretAtWord | undefined, other: CaretAtWord | undefined): boolean {
  return one?.query === other?.query && one?.start === other?.start && one?.end === other?.end;
}
