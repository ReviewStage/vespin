import { EMOJI_SKIN_TONE, emojiGroups } from "@repo/features/emoji-model";
import { TASK_SECTION_ICON_KIND } from "@repo/features/task-section-wire";
import { describe, expect, it } from "vitest";
import { ICON_TAB, type IconPickerState, iconGroups } from "./section-icon-picker-model.js";

const WAVE_TONES = {
  light: "👋🏻",
  "medium-light": "👋🏼",
  medium: "👋🏽",
  "medium-dark": "👋🏾",
  dark: "👋🏿",
};

const HAND_TONES = {
  light: "✋🏻",
  "medium-light": "✋🏼",
  medium: "✋🏽",
  "medium-dark": "✋🏾",
  dark: "✋🏿",
};

const said = { version: 1, keywords: [], shortcodes: [] };

const STATE: IconPickerState = {
  tab: ICON_TAB.EMOJI,
  query: "",
  recent: [],
  standing: undefined,
  color: undefined,
  glyphs: [],
  emoji: emojiGroups([
    {
      name: "People & Body",
      emojis: [
        { ...said, emoji: "👋", name: "waving hand", tones: WAVE_TONES },
        { ...said, emoji: "✋", name: "raised hand", tones: HAND_TONES },
        { ...said, emoji: "🧠", name: "brain" },
      ],
    },
  ]),
  tones: new Map([
    ["👋", EMOJI_SKIN_TONE.DARK],
    ["✋", EMOJI_SKIN_TONE.DARK],
  ]),
};

describe("iconGroups", () => {
  it("draws an emoji in the tone the section wears, else the one kept", () => {
    const [group] = iconGroups({
      ...STATE,
      standing: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "👋🏽" },
    });

    expect(group?.cells).toMatchObject([
      { key: "👋", icon: { emoji: "👋🏽" }, picked: true },
      { key: "✋", icon: { emoji: "✋🏿" }, picked: false },
      { key: "🧠", icon: { emoji: "🧠" }, picked: false, variants: [] },
    ]);
    expect(group?.cells[0]?.variants?.map((one) => one.emoji)).toEqual([
      "👋",
      ...Object.values(WAVE_TONES),
    ]);
  });

  it("offers the tones of a found emoji, and of a pasted one in its own tone", () => {
    const [found] = iconGroups({ ...STATE, query: "raised" });
    const [pasted] = iconGroups({ ...STATE, query: "👋🏽" });

    expect(found?.cells).toMatchObject([{ key: "✋", icon: { emoji: "✋🏿" } }]);
    expect(found?.cells[0]?.variants).toHaveLength(6);
    expect(pasted?.cells).toMatchObject([{ key: "👋", icon: { emoji: "👋🏽" } }]);
    expect(pasted?.cells[0]?.variants).toHaveLength(6);
  });
});
