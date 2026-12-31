import { EMOJI_SKIN_TONE, type EmojiGroup, emojiGroups } from "@repo/features/emoji-model";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { GlyphChoice } from "@repo/features/section-icon-model";
import { describe, expect, it } from "vitest";
import {
  FACE_PICKER_WORDS,
  FACE_TAB,
  faceGroups,
  faceLabel,
  faceToSave,
  openingColor,
  openingFace,
  openingTab,
  pickedEmojiFace,
  swatchRows,
  withFaceColor,
} from "./manager-face-picker-model.js";

const SAMPLE_GLYPHS: readonly GlyphChoice[] = [
  { glyph: "rocket", label: "Rocket", words: ["rocket", "launch", "ship", "space"] },
  { glyph: "cat", label: "Cat", words: ["cat", "pet", "animal", "kitty"] },
  { glyph: "coffee", label: "Coffee", words: ["coffee", "mug", "cup", "drink"] },
  { glyph: "ghost", label: "Ghost", words: ["ghost", "spooky", "spirit"] },
];

const SAMPLE_EMOJI: readonly EmojiGroup[] = emojiGroups([
  {
    name: "Smileys & Emotion",
    emojis: [
      {
        emoji: "👻",
        name: "ghost",
        version: 1,
        keywords: ["spooky", "halloween"],
        shortcodes: ["ghost"],
      },
      {
        emoji: "😀",
        name: "grinning face",
        version: 1,
        keywords: ["happy", "smile"],
        shortcodes: ["grinning"],
      },
    ],
  },
  {
    name: "Animals & Nature",
    emojis: [
      {
        emoji: "🐱",
        name: "cat face",
        version: 1,
        keywords: ["pet", "kitty"],
        shortcodes: ["cat"],
      },
      {
        emoji: "🦊",
        name: "fox",
        version: 3,
        keywords: ["animal"],
        shortcodes: ["fox"],
      },
    ],
  },
  {
    name: "Food & Drink",
    emojis: [
      {
        emoji: "☕",
        name: "hot beverage",
        version: 1,
        keywords: ["coffee", "mug", "tea"],
        shortcodes: ["coffee"],
      },
    ],
  },
]);

describe("manager-face-picker-model", () => {
  it("arranges the 9 color swatches into 2 rows of 5 and 4, and reflows at larger Dynamic Type", () => {
    expect(swatchRows(42, 312).map((row) => row.length)).toEqual([5, 4]);

    const largeRows = swatchRows(84, 312);

    expect(largeRows).toHaveLength(3);
    expect(largeRows.map((row) => row.length)).toEqual([3, 3, 3]);
  });

  it("searches Emoji and Icons together, never Characters", () => {
    const groups = faceGroups({
      tab: FACE_TAB.ICONS,
      query: "cat",
      color: MANAGER_FACE_COLOR.PINK,
      recent: [],
      standing: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.YELLOW },
      glyphs: SAMPLE_GLYPHS,
      emoji: SAMPLE_EMOJI,
      tones: new Map(),
    });

    expect(groups.map((group) => group.name)).toEqual([
      FACE_PICKER_WORDS.EMOJI,
      FACE_PICKER_WORDS.ICONS,
    ]);
    expect(groups[0]?.cells.map((cell) => cell.face.emoji)).toEqual(["🐱"]);
    expect(groups[1]?.cells.map((cell) => cell.face.glyph)).toEqual(["cat"]);
  });

  it("accepts a pasted literal emoji without duplicating the named match", () => {
    const groups = faceGroups({
      tab: FACE_TAB.EMOJI,
      query: "🦊",
      color: MANAGER_FACE_COLOR.ORANGE,
      recent: [],
      standing: undefined,
      glyphs: SAMPLE_GLYPHS,
      emoji: SAMPLE_EMOJI,
      tones: new Map(),
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.name).toBe(FACE_PICKER_WORDS.EMOJI);
    expect(groups[0]?.cells.map((cell) => cell.face.emoji)).toEqual(["🦊"]);
  });

  it("shows Recent emoji above categories on the Emoji tab when query is empty", () => {
    const recentEmoji: ManagerFace = {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.BLUE,
      emoji: "🦊",
    };

    const groups = faceGroups({
      tab: FACE_TAB.EMOJI,
      query: "",
      color: MANAGER_FACE_COLOR.BLUE,
      recent: [
        { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PINK },
        recentEmoji,
      ],
      standing: recentEmoji,
      glyphs: SAMPLE_GLYPHS,
      emoji: SAMPLE_EMOJI,
      tones: new Map(),
    });

    expect(groups[0]?.name).toBe(FACE_PICKER_WORDS.RECENT);
    expect(groups[0]?.cells).toHaveLength(1);
    expect(groups[0]?.cells[0]?.picked).toBe(true);
    expect(groups[1]?.name).toBe("Smileys & People");
  });

  it("offers a hand's skin tones in the tone the face wears, else the one kept", () => {
    const tones = {
      light: "👋🏻",
      "medium-light": "👋🏼",
      medium: "👋🏽",
      "medium-dark": "👋🏾",
      dark: "👋🏿",
    };

    const emoji = emojiGroups([
      {
        name: "People & Body",
        emojis: [
          { emoji: "👋", name: "waving hand", version: 1, keywords: [], shortcodes: [], tones },
          {
            emoji: "✋",
            name: "raised hand",
            version: 1,
            keywords: [],
            shortcodes: [],
            tones: {
              light: "✋🏻",
              "medium-light": "✋🏼",
              medium: "✋🏽",
              "medium-dark": "✋🏾",
              dark: "✋🏿",
            },
          },
          { emoji: "🧠", name: "brain", version: 5, keywords: [], shortcodes: [] },
        ],
      },
    ]);

    const [group] = faceGroups({
      tab: FACE_TAB.EMOJI,
      query: "",
      color: MANAGER_FACE_COLOR.BLUE,
      recent: [],
      standing: {
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.BLUE,
        emoji: "👋🏽",
      },
      glyphs: [],
      emoji,
      tones: new Map([["✋", EMOJI_SKIN_TONE.DARK]]),
    });

    expect(group?.cells).toMatchObject([
      { key: "👋", face: { emoji: "👋🏽" }, picked: true },
      { key: "✋", face: { emoji: "✋🏿" }, picked: false },
      { key: "🧠", face: { emoji: "🧠" }, picked: false, variants: [] },
    ]);
    expect(group?.cells[0]?.variants?.map((one) => one.emoji)).toEqual([
      "👋",
      ...Object.values(tones),
    ]);

    const [pasted] = faceGroups({
      tab: FACE_TAB.EMOJI,
      query: "👋🏽",
      color: MANAGER_FACE_COLOR.BLUE,
      recent: [],
      standing: undefined,
      glyphs: [],
      emoji,
      tones: new Map([["👋", EMOJI_SKIN_TONE.DARK]]),
    });

    expect(pasted?.cells).toMatchObject([{ key: "👋", face: { emoji: "👋🏽" } }]);
    expect(pasted?.cells[0]?.variants).toHaveLength(6);
  });

  it("opens on Emoji unless the face wears an icon", () => {
    const character = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

    expect(openingTab(undefined)).toBe(FACE_TAB.EMOJI);
    expect(openingTab(character)).toBe(FACE_TAB.EMOJI);
    expect(openingTab({ ...character, emoji: "🦊" })).toBe(FACE_TAB.EMOJI);
    expect(openingTab({ ...character, glyph: "rocket" })).toBe(FACE_TAB.ICONS);
  });

  it("opens a new Manager on an emoji and keeps a character already worn", () => {
    const character = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

    expect(openingFace(undefined).emoji).toBe("👻");
    expect(openingFace(character)).toEqual(character);
    expect(faceToSave(character, openingFace(character))).toBeUndefined();
    expect(openingColor({ ...character, color: MANAGER_FACE_COLOR.PEACH })).toBe(
      MANAGER_FACE_COLOR.ORANGE,
    );
    expect(withFaceColor(character, MANAGER_FACE_COLOR.TEAL)).toEqual({
      ...character,
      color: MANAGER_FACE_COLOR.TEAL,
    });
  });

  it("picks an emoji in the color already worn, else gray, and never recolors or names one", () => {
    const cat = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };
    const fox = { ...cat, emoji: "🦊" };

    expect(pickedEmojiFace({ ...cat, glyph: "rocket" }, "🦊")).toEqual(fox);
    expect(pickedEmojiFace(undefined, "🦊").color).toBe(MANAGER_FACE_COLOR.GRAY);
    expect(withFaceColor(fox, MANAGER_FACE_COLOR.TEAL)).toEqual(fox);
    expect(faceLabel(fox)).toBe("🦊");
    expect(faceLabel(cat)).toBe("Blue cat");
  });

  it("saves a face only when it changed", () => {
    const initial: ManagerFace = {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.YELLOW,
    };

    const blue = withFaceColor(initial, MANAGER_FACE_COLOR.BLUE);

    const peach: ManagerFace = {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.PEACH,
    };

    expect(faceToSave(initial, blue)).toEqual(blue);
    expect(faceToSave(initial, initial)).toBeUndefined();
    expect(faceToSave(undefined, initial)).toEqual(initial);
    expect(faceToSave(peach, openingFace(peach))).toBeUndefined();
  });
});
