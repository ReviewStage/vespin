import { describe, expect, it } from "vitest";
import { skillTokens } from "./skill-mention.js";

const NAMES = new Set(["socratic-tutor"]);

describe("skillTokens", () => {
  it.each([
    ["using /socratic-tutor", [{ start: 6, end: 21 }]],
    ["using /socratic-tutor.", [{ start: 6, end: 21 }]],
    ["using /socratic-tutor, please", [{ start: 6, end: 21 }]],
    ["using /socratic-tutor.md", []],
    ["using /other.", []],
  ])("%s", (text, expected) => {
    expect(skillTokens(text, NAMES)).toEqual(expected);
  });
});
