import { readFile, writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";

const SOURCE = "emoji-datasource 16.0.0";

const NEWEST_EMOJI_VERSION = 15.1;

const COMPONENT = "Component";

const OUT = fileURLToPath(new URL("../src/slack-emoji-names.ts", import.meta.url));

interface DatasourceEmoji {
  readonly unified: string;
  readonly short_names: readonly string[];
  readonly category: string;
  readonly sort_order: number;
  readonly added_in: string;
}

function emojiOf(unified: string): string {
  return String.fromCodePoint(...unified.split("-").map((point) => Number.parseInt(point, 16)));
}

function moduleOf(emoji: readonly DatasourceEmoji[]): string {
  const rows = emoji
    .filter((one) => one.category !== COMPONENT && Number(one.added_in) <= NEWEST_EMOJI_VERSION)
    .toSorted((a, b) => a.sort_order - b.sort_order)
    .map((one) => `  ${JSON.stringify([emojiOf(one.unified), ...one.short_names])},`);

  return [
    "/**",
    ` * slack-emoji-names.ts -- every emoji by the names Slack gives it, Slack's own first, which a reaction is kept and sent by: written by \`scripts/generate-slack-emoji.ts\` from ${SOURCE} (iamcal's emoji-data, MIT), never by hand.`,
    " */",
    "",
    'import type { SlackEmojiTable } from "./slack-emoji.js";',
    "",
    "/** Each emoji, then its Slack names, Slack's own first. */",
    "export const SLACK_EMOJI_NAMES: SlackEmojiTable = [",
    ...rows,
    "];",
    "",
  ].join("\n");
}

const path = argv[2];

if (path === undefined) {
  console.error("Usage: node generate-slack-emoji.ts <emoji.json>");
  exit(1);
}

// SAFETY: the file is emoji-datasource's own `emoji.json`, whose every entry carries the keys `DatasourceEmoji` names.
const emoji = JSON.parse(await readFile(path, "utf8")) as readonly DatasourceEmoji[];

await writeFile(OUT, moduleOf(emoji));
