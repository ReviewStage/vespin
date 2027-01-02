import { describe, expect, it } from "vitest";
import { EMOJI_DATA } from "./generated/emoji-data.js";
import { SLACK_EMOJI_NAMES } from "./generated/slack-emoji-names.js";
import { reactionOfEmoji, reactionOfName } from "./manager-chat-live.js";
import { slackEmojiIndex } from "./slack-emoji.js";

const index = slackEmojiIndex(SLACK_EMOJI_NAMES, EMOJI_DATA);

describe("slackEmojiIndex", () => {
  it.each([
    ["👍🏻", "thumbsup::skin-tone-2"],
    ["👍🏼", "thumbsup::skin-tone-3"],
    ["👍🏽", "thumbsup::skin-tone-4"],
    ["👍🏾", "thumbsup::skin-tone-5"],
    ["👍🏿", "thumbsup::skin-tone-6"],
    ["👍", "thumbsup"],
    ["✌🏽", "v::skin-tone-4"],
    ["👩🏽‍💻", "female-technologist::skin-tone-4"],
  ])("names %s %s and reads it back", (emoji, name) => {
    expect(reactionOfEmoji(index, emoji)).toEqual({ emoji, name });
    expect(reactionOfName(index, name)).toEqual({ emoji, name });
  });

  it("reads a toned alias as the emoji's one name", () => {
    expect(reactionOfName(index, "+1::skin-tone-4")).toEqual({
      emoji: "👍🏽",
      name: "thumbsup::skin-tone-4",
    });
  });

  it("knows no tone the emoji or Slack lacks", () => {
    expect(index.byName("rocket::skin-tone-4")).toBeUndefined();
    expect(index.byName("+1::skin-tone-7")).toBeUndefined();
  });

  it("gives every toned emoji a name that reads back to it and fits the wire", () => {
    const named = new Set(SLACK_EMOJI_NAMES.map(([emoji]) => emoji));

    const toned = EMOJI_DATA.flatMap((group) => group.emojis)
      .filter((one) => named.has(one.emoji))
      .flatMap((one) => Object.values(one.tones ?? {}));

    const names = toned.map((emoji) => reactionOfEmoji(index, emoji)?.name ?? "");

    expect(names.map((name) => reactionOfName(index, name)?.emoji)).toEqual(toned);
    expect(Math.max(...names.map((name) => name.length))).toBeLessThanOrEqual(100);
  });
});
