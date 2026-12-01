// manager-face-picker-model.test.ts -- the face picker offers Recent and the characters, finds a character or an emoji by name, and a tap picks a face in the swatch's color.

import { emojiGroups } from "@repo/features/emoji-model";
import type { ManagerFace } from "@repo/features/manager-face";
import { glyphChoices } from "@repo/features/section-icon-model";
import { VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { describe, expect, it } from "vitest";
import {
  FACE_TAB,
  type FacePickerState,
  faceGroups,
  openingColor,
  openingTab,
  recentFaces,
} from "./manager-face-picker-model.js";

const EMOJI = emojiGroups([
  {
    name: "Animals & Nature",
    emojis: [
      { emoji: "🦊", name: "fox", version: 3, keywords: ["fox"], shortcodes: ["fox_face"] },
      { emoji: "🐱", name: "cat face", version: 0.6, keywords: ["cat"], shortcodes: ["cat"] },
    ],
  },
  {
    name: "Travel & Places",
    emojis: [
      { emoji: "🚀", name: "rocket", version: 0.6, keywords: ["space"], shortcodes: ["rocket"] },
    ],
  },
]);

const STANDING: ManagerFace = { character: "planet", color: "blue" };

const STATE: FacePickerState = {
  tab: FACE_TAB.CHARACTERS,
  query: "",
  color: "gray",
  recent: [],
  standing: STANDING,
  glyphs: glyphChoices(["Cat", "Rocket", "BookOpen", "Star"]),
  emoji: EMOJI,
};

/** Each group's name and its cells' names, as the grid lists them. */
function listed(state: FacePickerState) {
  return faceGroups(state).map((group) => [group.name, group.cells.map((cell) => cell.label)]);
}

describe("faceGroups", () => {
  // Note that the regression this catches is a grid that loses Recent, rings another character than the one standing, or lists the characters in another order than the panel's.
  it("offers Recent, then the characters, the one standing ringed", () => {
    const recent: ManagerFace[] = [{ character: "cat", color: "red", emoji: "🚀" }];
    const groups = faceGroups({ ...STATE, recent });

    expect(groups.map((group) => [group.name, group.cells.map((cell) => cell.label)])).toEqual([
      ["Recent", ["🚀"]],
      ["Characters", ["Ghost", "Planet", "Cat", "Backpack", "Mug", "Speech bubble"]],
    ]);
    expect(groups[0]?.cells[0]).toMatchObject({ face: recent[0], disc: true, picked: false });
    expect(groups[1]?.cells.map((cell) => cell.picked)).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  // Note that the regression this catches is a search that finds no emoji by its name, drops a typed emoji, or stops finding a character or a glyph.
  it.each([
    { query: "fox", found: [["Emoji", ["🦊"]]] },
    {
      query: "cat",
      found: [
        ["Characters", ["Cat"]],
        ["Icons", ["Cat"]],
        ["Emoji", ["🐱"]],
      ],
    },
    { query: "🦄", found: [["Emoji", ["🦄"]]] },
    { query: "zebra", found: [] },
  ])("finds $query", ({ query, found }) => {
    expect(listed({ ...STATE, query })).toEqual(found);
  });

  // Note that the regression this catches is an Icons tab that loses Suggested's lead, or a glyph tap that drops the standing character a build before glyph faces draws, or the swatch's color.
  it("offers Suggested then every other glyph on the Icons tab, a tap picking the glyph over the standing character in the swatch's color", () => {
    const groups = faceGroups({ ...STATE, tab: FACE_TAB.ICONS, color: "teal" });

    expect(groups.map((group) => [group.name, group.cells.map((cell) => cell.label)])).toEqual([
      ["Suggested", ["Star", "Rocket"]],
      ["All icons", ["Book open", "Cat"]],
    ]);
    expect(groups[1]?.cells[1]?.face).toEqual({ character: "planet", color: "teal", glyph: "cat" });
  });

  // Note that the regression this catches is a face stored under Lucide's older name, `flask`, left unringed beside `flask-conical`, the one name both draw.
  it("rings a glyph face stored under an older Lucide name", () => {
    const standing = { character: "cat", color: "blue", glyph: "flask" } as const;

    const [suggested] = faceGroups({
      ...STATE,
      tab: FACE_TAB.ICONS,
      standing,
      glyphs: glyphChoices(["FlaskConical"]),
    });

    expect(suggested?.cells.map((cell) => [cell.label, cell.picked])).toEqual([
      ["Flask conical", true],
    ]);
  });

  // Note that the regression this catches is Recent keying a glyph face by its name, which collides with the character of the same word, so a tap on one picks the other.
  it("tells Recent's faces apart by their place, so a cat glyph and the cat character both stand", () => {
    const recent: ManagerFace[] = [
      { character: "ghost", color: "red", glyph: "cat" },
      { character: "cat", color: "blue" },
    ];

    const [recentGroup] = faceGroups({ ...STATE, recent });

    expect(recentGroup?.cells.map((cell) => [cell.key, cell.label])).toEqual([
      ["0", "Cat"],
      ["1", "Cat"],
    ]);
  });

  it("offers every emoji by category on the Emoji tab, the one standing on its disc", () => {
    const standing = { character: "planet", color: "teal", emoji: "🚀" } as const;
    const groups = faceGroups({ ...STATE, tab: FACE_TAB.EMOJI, standing });

    expect(groups.map((group) => [group.name, group.cells.map((cell) => cell.label)])).toEqual([
      ["Animals & Nature", ["🦊", "🐱"]],
      ["Travel & Places", ["🚀"]],
    ]);
    expect(groups[1]?.cells[0]).toMatchObject({ disc: true, picked: true });
    expect(groups[0]?.cells[0]).toMatchObject({ disc: false, picked: false });
  });
});

describe("openingTab", () => {
  // Note that the regression this catches is a glyph face opening the sheet on Characters, where nothing it wears stands.
  it("opens a glyph face on Icons", () => {
    expect(openingTab({ character: "cat", color: "red", glyph: "book-open" })).toBe(FACE_TAB.ICONS);
  });
});

describe("a tap's face", () => {
  // Note that the regression this catches is a tap that picks a face in another color than the swatch shows, drops the emoji, or loses the standing character an older client draws.
  it("is the character or the emoji in the swatch's color, and a recent face in its own", () => {
    const standing = { character: "mug", color: "pink" } as const;
    const recent: ManagerFace[] = [{ character: "cat", color: "red" }];
    const state = { ...STATE, color: "teal", standing, recent } as const;
    const [recentGroup, characters] = faceGroups(state);
    const fox = faceGroups({ ...state, query: "fox" })[0]?.cells[0];

    expect(recentGroup?.cells[0]?.face).toEqual({ character: "cat", color: "red" });
    expect(characters?.cells[0]?.face).toEqual({ character: "ghost", color: "teal" });
    expect(fox?.face).toEqual({ character: "mug", color: "teal", emoji: "🦊" });
  });
});

describe("a glyph face standing", () => {
  // Note that the regression this catches is a character ringed over a glyph face, which keeps the character it falls back to, or a tap on it handing on the glyph rather than the character.
  it("leaves its fallback character unringed, and a tap picks that character without the glyph", () => {
    const standing = { character: "cat", color: "blue", glyph: "book-open" } as const;

    const cat = faceGroups({ ...STATE, color: "red", standing })
      .find((group) => group.name === "Characters")
      ?.cells.find((cell) => cell.label === "Cat");

    expect(cat?.picked).toBe(false);
    expect(cat?.face).toEqual({ character: "cat", color: "red" });
  });
});

describe("openingColor", () => {
  // Note that the regression this catches is a face still in peach, no longer offered, opening the swatch on a color it does not hold, drawn muted and unnamed.
  it("opens a peach face on orange, the fills peach is drawn in", () => {
    expect(openingColor({ character: "cat", color: "peach" })).toBe("orange");
  });
});

describe("recentFaces", () => {
  // Note that the regression this catches is Recent listing one face twice, in its old color and its new, or growing without end.
  it("puts the face picked first, once, in its color, and keeps at most the most", () => {
    const older: ManagerFace[] = [
      { character: "cat", color: "blue" },
      { character: "ghost", color: "gray", emoji: "🦊" },
    ];

    expect(recentFaces(older, { character: "ghost", color: "red", emoji: "🦊" })).toEqual([
      { character: "ghost", color: "red", emoji: "🦊" },
      { character: "cat", color: "blue" },
    ]);

    const many = Array.from({ length: VIEW_CHOICE_LIST_BOUNDS.RECENT }, (_, at) => ({
      character: "ghost" as const,
      color: "gray" as const,
      emoji: String.fromCodePoint(0x1f600 + at),
    }));

    expect(recentFaces(many, { character: "mug", color: "green" })).toHaveLength(
      VIEW_CHOICE_LIST_BOUNDS.RECENT,
    );
  });
});
