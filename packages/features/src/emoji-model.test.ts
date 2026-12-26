import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  EMOJI_SKIN_TONE,
  emojiGroups,
  findEmoji,
  retonedEmoji,
  tonedEmojiGroups,
} from "./emoji-model.js";
import { EMOJI_DATA } from "./generated/emoji-data.js";
import {
  drawableManagerFace,
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  managerFacePickSchema,
  managerFaceSchema,
} from "./manager-face.js";
import { VIEW_CHOICE_KEY, viewChoiceStored } from "./view-choice-wire.js";

const GROUPS = emojiGroups(EMOJI_DATA);

const inTone = (query: string, tone: (typeof EMOJI_SKIN_TONE)[keyof typeof EMOJI_SKIN_TONE]) =>
  findEmoji(tonedEmojiGroups(GROUPS, tone), query)[0]?.emoji;

describe("emoji skin tones", () => {
  it("tones each emoji that takes one and leaves the rest", () => {
    expect(inTone("waving hand", EMOJI_SKIN_TONE.MEDIUM)).toBe("👋🏽");
    expect(inTone("people holding hands", EMOJI_SKIN_TONE.DARK)).toBe("🧑🏿‍🤝‍🧑🏿");
    expect(inTone("ringed planet", EMOJI_SKIN_TONE.MEDIUM)).toBe("🪐");
    expect(inTone("waving hand", EMOJI_SKIN_TONE.DEFAULT)).toBe("👋");
  });

  it("moves a picked emoji between tones", () => {
    expect(retonedEmoji(GROUPS, "👋", EMOJI_SKIN_TONE.LIGHT)).toBe("👋🏻");
    expect(retonedEmoji(GROUPS, "👋🏻", EMOJI_SKIN_TONE.DARK)).toBe("👋🏿");
    expect(retonedEmoji(GROUPS, "👋🏿", EMOJI_SKIN_TONE.DEFAULT)).toBe("👋");
    expect(retonedEmoji(GROUPS, "🚀", EMOJI_SKIN_TONE.DARK)).toBe("🚀");
  });

  it("gives only emoji a Manager's face keeps and draws unchanged", () => {
    const toned = GROUPS.flatMap((group) => group.emojis).flatMap((one) =>
      Object.values(one.tones ?? {}),
    );

    expect(toned.length).toBeGreaterThan(1000);

    for (const emoji of toned) {
      const face = {
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.BLUE,
        emoji,
      };

      expect(Schema.decodeUnknownSync(managerFacePickSchema)(face)).toEqual(face);
      expect(Schema.decodeUnknownSync(managerFaceSchema)(face)).toEqual(face);
      expect(drawableManagerFace(face)).toEqual(face);
    }
  });

  it("keeps the chosen tone as an account's view choice", () => {
    const key = VIEW_CHOICE_KEY.EMOJI_SKIN_TONE;

    expect(viewChoiceStored(key, EMOJI_SKIN_TONE.MEDIUM_DARK)).toBe(EMOJI_SKIN_TONE.MEDIUM_DARK);
    expect(viewChoiceStored(key, "purple")).toBeUndefined();
  });
});
