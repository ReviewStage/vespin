import { EMOJI_SKIN_TONE, type EmojiGroup, emojiGroups } from "@repo/features/emoji-model";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { GlyphChoice } from "@repo/features/section-icon-model";
import { describe, expect, it } from "vitest";
import {
  FACE_COLORS,
  FACE_PICKER_WORDS,
  FACE_TAB,
  faceGroups,
  faceToSave,
  openingColor,
  openingFace,
  openingTab,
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
    expect(FACE_COLORS).toHaveLength(9);
    expect(swatchRows(42, 312).map((row) => row.length)).toEqual([5, 4]);

    const largeRows = swatchRows(84, 312);

    expect(largeRows).toHaveLength(3);
    expect(largeRows.map((row) => row.length)).toEqual([3, 3, 3]);
  });

  it("searches across Characters, Icons, and Emoji together for a unified query", () => {
    const groups = faceGroups({
      tab: FACE_TAB.CHARACTERS,
      query: "cat",
      color: MANAGER_FACE_COLOR.PINK,
      recent: [],
      standing: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.YELLOW },
      glyphs: SAMPLE_GLYPHS,
      emoji: SAMPLE_EMOJI,
      tones: new Map(),
    });

    expect(groups.map((group) => group.name)).toEqual([
      FACE_PICKER_WORDS.CHARACTERS,
      FACE_PICKER_WORDS.ICONS,
      FACE_PICKER_WORDS.EMOJI,
    ]);
    expect(groups[0]?.cells.map((cell) => cell.label)).toEqual(["Cat"]);
    expect(groups[0]?.cells[0]?.face).toEqual({
      character: MANAGER_FACE_CHARACTER.CAT,
      color: MANAGER_FACE_COLOR.PINK,
    });
    expect(groups[1]?.cells.map((cell) => cell.face.glyph)).toEqual(["cat"]);
    expect(groups[2]?.cells.map((cell) => cell.face.emoji)).toEqual(["🐱"]);
  });

  it("matches Vespin characters by keyword as well as name in unified search", () => {
    const groups = faceGroups({
      tab: FACE_TAB.ICONS,
      query: "coffee",
      color: MANAGER_FACE_COLOR.ORANGE,
      recent: [],
      standing: undefined,
      glyphs: SAMPLE_GLYPHS,
      emoji: SAMPLE_EMOJI,
      tones: new Map(),
    });

    expect(groups.map((group) => group.name)).toEqual([
      FACE_PICKER_WORDS.CHARACTERS,
      FACE_PICKER_WORDS.ICONS,
      FACE_PICKER_WORDS.EMOJI,
    ]);
    expect(groups[0]?.cells.map((cell) => cell.face.character)).toEqual([
      MANAGER_FACE_CHARACTER.MUG,
    ]);
    expect(groups[1]?.cells.map((cell) => cell.face.glyph)).toEqual(["coffee"]);
    expect(groups[2]?.cells.map((cell) => cell.face.emoji)).toEqual(["☕"]);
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
    expect(groups[0]?.cells[0]?.disc).toBe(true);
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

  it("normalizes opening face and updates color live", () => {
    expect(
      openingColor({ character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PEACH }),
    ).toBe(MANAGER_FACE_COLOR.ORANGE);
    expect(
      openingTab({
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.BLUE,
        glyph: "rocket",
      }),
    ).toBe(FACE_TAB.ICONS);

    const initial = openingFace(undefined);
    expect(initial).toEqual({
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.YELLOW,
    });

    expect(withFaceColor(initial, MANAGER_FACE_COLOR.TEAL)).toEqual({
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.TEAL,
    });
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
