import { EMOJI_SKIN_TONE, emojiToneOf } from "@repo/features/emoji-model";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import { expect, test } from "vitest";
import {
  type ChatReactionPicking,
  chatReactionGroups,
  chatReactionPills,
} from "./chat-reaction-offers-model.js";

const THUMB = { kind: "thumbsup::skin-tone-4", emoji: "👍🏽" };

const TADA = { kind: "tada", emoji: "🎉" };

const picking: ChatReactionPicking = {
  messageId: "comment",
  reactions: [
    { ...THUMB, count: 1, reacted: true, by: [], byUserIds: [] },
    { ...TADA, count: 1, reacted: false, by: ["Charles"], byUserIds: ["user-charles"] },
  ],
};

test("a pill draws its toned emoji and count, and a press on it toggles the reader's own", () => {
  const presses: ManagerChatReactionPress[] = [];
  const pills = chatReactionPills(picking, (press) => presses.push(press));

  expect(pills).toMatchObject([
    { emoji: "👍🏽", count: 1, mine: true, who: "You reacted with thumbs up" },
    { emoji: "🎉", count: 1, mine: false, who: "Charles reacted with :tada:" },
  ]);

  for (const pill of pills) pill.press?.onPress();

  expect(presses).toEqual([
    { messageId: "comment", ...THUMB, reacted: false },
    { messageId: "comment", ...TADA, reacted: true },
  ]);
});

test("the quick row offers the reader's kept skin tone, on where they gave it", () => {
  const presses: ManagerChatReactionPress[] = [];
  const tones = emojiToneOf([{ emoji: "👍", tone: EMOJI_SKIN_TONE.MEDIUM }]);

  const [group] = chatReactionGroups(
    picking,
    (press) => presses.push(press),
    tones,
    () => undefined,
  );

  const [row] = group ?? [];
  const choices = row !== undefined && "choices" in row ? row.choices : [];

  expect(choices).toMatchObject([
    { label: "Thumbs up", mark: { emoji: "👍🏽" }, on: true },
    { label: "Thumbs down", mark: { emoji: "👎" }, on: false },
  ]);

  for (const choice of choices) choice.onPress();

  expect(presses).toEqual([
    { messageId: "comment", ...THUMB, reacted: false },
    { messageId: "comment", kind: "thumbsdown", emoji: "👎", reacted: true },
  ]);
});
