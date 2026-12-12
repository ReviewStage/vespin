import { AGENT_ATTACHMENT_TYPE, AGENT_BOUNDS, type AgentAttachment } from "./agent-wire.js";
import { base64Of } from "./attached-files.js";

const LONG_PASTE = {
  CHARS: 4_000,
  LINES: 40,
} as const;

export const PASTED_TEXT_BYTES = AGENT_BOUNDS.MAX_TEXT_BYTES;

const PASTED_NAME = /^Pasted text (\d+)\.txt$/u;

const HIGH_SURROGATE = { FIRST: 0xd8_00, LAST: 0xdb_ff } as const;

function longPaste(words: string): boolean {
  if (words.length >= LONG_PASTE.CHARS) return true;
  let lines = 1;

  for (let at = words.indexOf("\n"); at !== -1; at = words.indexOf("\n", at + 1)) {
    lines += 1;

    if (lines >= LONG_PASTE.LINES) return true;
  }

  return false;
}

function opensPair(words: string, at: number): boolean {
  const unit = words.charCodeAt(at);

  return unit >= HIGH_SURROGATE.FIRST && unit <= HIGH_SURROGATE.LAST;
}

function pastedName(used: Iterable<string>): string {
  let highest = 0;

  for (const name of used) {
    const number = PASTED_NAME.exec(name)?.[1];

    if (number !== undefined) highest = Math.max(highest, Number(number));
  }

  return `Pasted text ${String(highest + 1)}.txt`;
}

export function pastedFile(words: string, used: Iterable<string>): AgentAttachment | undefined {
  if (!longPaste(words)) return undefined;
  const bytes = new TextEncoder().encode(words);

  if (bytes.length > PASTED_TEXT_BYTES) return undefined;

  return { name: pastedName(used), mediaType: AGENT_ATTACHMENT_TYPE.TEXT, data: base64Of(bytes) };
}

export interface LongPasteIn {
  readonly words: string;
  readonly kept: string;
}

export function longPasteIn(was: string, now: string): LongPasteIn | undefined {
  if (now.length < LONG_PASTE.LINES - 1) return undefined;

  if (now.length === was.length + 1 && now.startsWith(was)) return undefined;

  if (now.length === was.length - 1 && was.startsWith(now)) return undefined;

  const most = Math.min(was.length, now.length);
  let start = 0;

  while (start < most && was.charCodeAt(start) === now.charCodeAt(start)) start += 1;

  if (start > 0 && opensPair(now, start - 1)) start -= 1;
  let end = 0;

  while (
    end < most - start &&
    was.charCodeAt(was.length - 1 - end) === now.charCodeAt(now.length - 1 - end)
  )
    end += 1;

  if (end > 0 && opensPair(now, now.length - 1 - end)) end -= 1;
  const words = now.slice(start, now.length - end);

  if (!longPaste(words)) return undefined;

  return { words, kept: now.slice(0, start) + now.slice(now.length - end) };
}
