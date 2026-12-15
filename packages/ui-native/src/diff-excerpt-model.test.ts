import { CODE_ROW } from "@repo/features/code-fence";
import { expect, it } from "vitest";
import { excerptGutter, excerptRowHeard } from "./diff-excerpt-model.js";

it("omits the gutter when no row carries a line number", () => {
  expect(excerptGutter([])).toBeUndefined();
  expect(excerptGutter([{ oldLine: undefined, newLine: undefined }])).toBeUndefined();
});

it("aligns old and new line numbers across additions, deletions, context, and digit boundaries", () => {
  const gutter = excerptGutter([
    { oldLine: 9, newLine: 9 },
    { oldLine: 10, newLine: undefined },
    { oldLine: undefined, newLine: 10 },
    { oldLine: undefined, newLine: undefined },
  ]);

  expect(gutter).toEqual({
    digits: 2,
    rows: [" 9   9", "10    ", "    10", "      "],
  });
});

it("widens both columns to the widest line number in the excerpt", () => {
  const gutter = excerptGutter([
    { oldLine: 99, newLine: 99 },
    { oldLine: undefined, newLine: 100 },
  ]);

  expect(gutter).toEqual({
    digits: 3,
    rows: [" 99   99", "     100"],
  });
});

it("reads change kind, line numbers, and code together for VoiceOver", () => {
  expect(
    excerptRowHeard({ kind: CODE_ROW.ADDED, text: "const x = 1;", lit: true, newLine: 16 }),
  ).toBe("Added, 16 const x = 1;");
  expect(
    excerptRowHeard({ kind: CODE_ROW.REMOVED, text: "const x = 0;", lit: false, oldLine: 14 }),
  ).toBe("Removed, 14 const x = 0;");
  expect(
    excerptRowHeard({
      kind: CODE_ROW.CONTEXT,
      text: "return x;",
      lit: false,
      oldLine: 15,
      newLine: 17,
    }),
  ).toBe("15 17 return x;");
  expect(excerptRowHeard({ kind: CODE_ROW.CONTEXT, text: "return x;", lit: false })).toBe(
    "return x;",
  );
});
