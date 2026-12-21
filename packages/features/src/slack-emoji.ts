export interface SlackEmoji {
  readonly emoji: string;
  readonly name: string;
}

export type SlackEmojiTable = readonly (readonly [
  emoji: string,
  name: string,
  ...aliases: string[],
])[];

export interface SlackEmojiIndex {
  readonly byName: (name: string) => SlackEmoji | undefined;
  readonly byEmoji: (emoji: string) => SlackEmoji | undefined;
}

const COLONS = /^:|:$/gu;

export function emojiNameOf(written: string): string {
  return written.trim().replace(COLONS, "");
}

const VARIATION_SELECTOR = /️/gu;

function bareEmoji(emoji: string): string {
  return emoji.replace(VARIATION_SELECTOR, "");
}

export function slackEmojiIndex(table: SlackEmojiTable): SlackEmojiIndex {
  const names = new Map<string, SlackEmoji>();
  const emoji = new Map<string, SlackEmoji>();

  for (const [face, name, ...aliases] of table) {
    const one = { emoji: face, name };

    for (const each of [name, ...aliases]) names.set(each, one);
    emoji.set(bareEmoji(face), one);
  }

  return {
    byName: (name) => names.get(name),
    byEmoji: (face) => emoji.get(bareEmoji(face.trim())),
  };
}
