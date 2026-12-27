import { expect, it } from "vitest";
import { codePieces } from "./code-runs-model.js";

it("cuts code into its colored runs and the plain words between them", () => {
  const code = '# tools\necho "hi" now';

  const pieces = codePieces(code, [
    [0, 7, 2],
    [8, 4, 3],
    [13, 4, 1],
  ]);

  expect(pieces).toEqual([
    { start: 0, text: "# tools", style: 2 },
    { start: 7, text: "\n" },
    { start: 8, text: "echo", style: 3 },
    { start: 12, text: " " },
    { start: 13, text: '"hi"', style: 1 },
    { start: 17, text: " now" },
  ]);
  expect(pieces.map((piece) => piece.text).join("")).toBe(code);
});
