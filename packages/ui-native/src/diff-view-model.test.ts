import { DIFF_SIDE, type ReviewThread } from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { drawnDiff } from "./diff-view-model.js";

const PATCH = "@@ -1,2 +1,2 @@\n one\n-two\n+TWO";

const OUTDATED_ON_DRAWN_LINE: ReviewThread = {
  path: "a.ts",
  line: 2,
  startLine: null,
  originalLine: 2,
  originalStartLine: null,
  side: DIFF_SIDE.RIGHT,
  startSide: null,
  diffHunk: "",
  resolved: false,
  outdated: true,
  comments: [
    {
      by: { login: "reviewer", bot: false },
      html: null,
      body: "Rename this",
      at: 0,
      url: "https://github.com/o/r/pull/1#discussion_r1",
    },
  ],
  more: 0,
};

it("keeps an outdated thread under its line while the diff still draws that line", () => {
  expect(drawnDiff(PATCH, [OUTDATED_ON_DRAWN_LINE], "a.ts")?.columns.kinds).toBe("hcrat");
});

it("carries old and new line numbers for context, removed, and added lines", () => {
  const columns = drawnDiff(PATCH, [OUTDATED_ON_DRAWN_LINE], "a.ts")?.columns;

  expect(columns?.oldLines).toEqual([0, 1, 2, 0, 0]);
  expect(columns?.newLines).toEqual([0, 1, 0, 2, 0]);
});
