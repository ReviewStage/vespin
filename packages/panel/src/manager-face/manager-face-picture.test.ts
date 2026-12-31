import { MANAGER_FACE_FILL } from "@repo/brand/palette";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFaceColor,
} from "@repo/features/manager-face";
import { describe, expect, it } from "vitest";
import { managerFacePictureSvg } from "./manager-face-picture.js";

function glyphPicture(color: ManagerFaceColor): string {
  return managerFacePictureSvg({ character: MANAGER_FACE_CHARACTER.CAT, color, glyph: "rocket" });
}

describe("managerFacePictureSvg", () => {
  it("draws a glyph face on its color's fill", () => {
    expect(glyphPicture(MANAGER_FACE_COLOR.BLUE)).toContain(
      `fill="${MANAGER_FACE_FILL.blue.LIGHT}"`,
    );
  });

  it.each([
    ["with its emoji", "<svg></svg>"],
    ["with no emoji to draw", undefined],
  ])("draws an emoji face on gray, never its own color, %s", (_, emojiSvg) => {
    const picture = managerFacePictureSvg(
      { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE, emoji: "🚀" },
      emojiSvg,
    );

    expect(picture).toContain(MANAGER_FACE_FILL.gray.LIGHT);
    expect(picture).not.toContain(MANAGER_FACE_FILL.blue.LIGHT);
  });

  it("draws a gray glyph face in black, which reads on the gray fill", () => {
    expect(glyphPicture(MANAGER_FACE_COLOR.GRAY)).toContain('stroke="#000000"');
  });
});
