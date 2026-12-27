import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  EMOJI_SKIN_TONE,
  EMOJI_TONES_MOST,
  emojiGroups,
  emojiInKeptTone,
  emojiToneOf,
  emojiVariants,
  findEmoji,
  wearsEmoji,
  withEmojiTone,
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

const named = (query: string) => {
  const [found] = findEmoji(GROUPS, query);

  if (found === undefined) throw new Error(`no emoji is named ${query}`);

  return found;
};

describe("emoji skin tones", () => {
  it("offers an emoji's default and five tones, and none where it takes none", () => {
    expect(emojiVariants(named("waving hand")).map((one) => one.emoji)).toEqual([
      "👋",
      "👋🏻",
      "👋🏼",
      "👋🏽",
      "👋🏾",
      "👋🏿",
    ]);
    expect(emojiVariants(named("ringed planet"))).toEqual([]);
  });

  it("knows an emoji worn in any of its tones", () => {
    expect(wearsEmoji(named("waving hand"), "👋🏿")).toBe(true);
    expect(wearsEmoji(named("waving hand"), "👋")).toBe(true);
    expect(wearsEmoji(named("waving hand"), "✋🏿")).toBe(false);
    expect(wearsEmoji(named("ringed planet"), undefined)).toBe(false);
  });

  it("remembers the last tone picked for each emoji", () => {
    const wave = named("waving hand");
    const thumb = named("thumbs up");

    const kept = [
      { emoji: wave.emoji, tone: EMOJI_SKIN_TONE.LIGHT },
      { emoji: thumb.emoji, tone: EMOJI_SKIN_TONE.DARK },
      { emoji: wave.emoji, tone: EMOJI_SKIN_TONE.MEDIUM },
    ].reduce(withEmojiTone, []);

    const tones = emojiToneOf(kept);

    expect(kept).toHaveLength(2);
    expect(emojiInKeptTone(wave, tones)).toBe("👋🏽");
    expect(emojiInKeptTone(thumb, tones)).toBe("👍🏿");
    expect(emojiInKeptTone(named("raised fist"), tones)).toBe("✊");
  });

  it("keeps an account's tones up to the most it holds", () => {
    const key = VIEW_CHOICE_KEY.EMOJI_TONES;

    const toned = GROUPS.flatMap((group) => group.emojis).filter((one) => one.tones !== undefined);

    const kept = toned
      .map(({ emoji }) => ({ emoji, tone: EMOJI_SKIN_TONE.MEDIUM_LIGHT }))
      .reduce(withEmojiTone, []);

    expect(kept).toHaveLength(EMOJI_TONES_MOST);
    expect(
      viewChoiceStored(
        key,
        kept.map((one) => ({ ...one })),
      ),
    ).toEqual(kept);
    expect(viewChoiceStored(key, [{ emoji: "👋", tone: "purple" }])).toBeUndefined();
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
});
