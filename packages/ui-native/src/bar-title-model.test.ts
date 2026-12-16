import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { agentTitleMark } from "./bar-title-model.js";
import { GLYPH } from "./glyph.js";
import { HARNESS_MARK_ASSET } from "./mark-look.js";

describe("agentTitleMark", () => {
  it("resolves a Manager character face to its asset without ink or emoji", () => {
    const mark = agentTitleMark({
      face: {
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.YELLOW,
      },
      working: false,
    });

    expect(mark).toEqual({
      asset: "ManagerFaces/ghost-rest-yellow",
      ink: undefined,
      emoji: undefined,
    });
  });

  it("resolves a Manager glyph face with light and dark ink", () => {
    const mark = agentTitleMark({
      face: {
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.BLUE,
        glyph: "compass",
      },
    });

    expect(mark?.asset).toBe("Compass");
    expect(mark?.ink).toEqual({
      light: expect.stringMatching(/^#/u),
      dark: expect.stringMatching(/^#/u),
    });
    expect(mark?.emoji).toBeUndefined();
  });

  it("resolves a Manager emoji face with light and dark fills", () => {
    const mark = agentTitleMark({
      face: {
        character: MANAGER_FACE_CHARACTER.GHOST,
        color: MANAGER_FACE_COLOR.GREEN,
        emoji: "🚀",
      },
    });

    expect(mark?.emoji).toEqual({
      emoji: "🚀",
      fill: expect.stringMatching(/^#/u),
      fillDark: expect.stringMatching(/^#/u),
      edge: expect.stringMatching(/^#/u),
    });
  });

  it("resolves a coding agent harness to its provider mark", () => {
    expect(agentTitleMark({ harness: MODEL_PROVIDER.ANTHROPIC })).toEqual({
      asset: HARNESS_MARK_ASSET[MODEL_PROVIDER.ANTHROPIC],
      ink: undefined,
      emoji: undefined,
    });
  });

  it("falls back to the generic agent glyph only when requested", () => {
    expect(agentTitleMark({})).toBeUndefined();
    expect(agentTitleMark({ fallbackAgent: true })).toEqual({
      asset: GLYPH.AGENT,
      ink: undefined,
      emoji: undefined,
    });
  });
});
