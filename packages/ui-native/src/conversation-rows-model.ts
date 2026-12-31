import { BOT_TAG_WORDS } from "@repo/features/github-login";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { countWords, TERM } from "@repo/features/words";
import type { RowHeard } from "./row-look.js";

const PREVIEW_SOURCE_CHARS = 600;

export function commentsWords(count: number): string {
  return countWords(count, TERM.COMMENT);
}

export function previewOf(markdown: string): string {
  return markdownPlainText(markdown.slice(0, PREVIEW_SOURCE_CHARS)).replaceAll("\n", " ").trim();
}

export function entryHeard({
  by,
  bot,
  standing,
  preview,
  ago,
  reactions,
}: {
  readonly by: string;
  readonly bot: boolean;
  readonly standing: string | undefined;
  readonly preview: string;
  readonly ago: string;
  readonly reactions: readonly string[];
}): RowHeard {
  return { label: by, value: [bot && BOT_TAG_WORDS, standing, preview, ago, ...reactions] };
}

export function threadHeard({
  where,
  states,
  count,
  by,
  preview,
}: {
  readonly where: string;
  readonly states: readonly string[];
  readonly count: number;
  readonly by: string | undefined;
  readonly preview: string;
}): RowHeard {
  return { label: where, value: [...states, commentsWords(count), by, preview] };
}
