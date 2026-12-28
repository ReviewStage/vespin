import { describe, expect, it } from "vitest";
import { mediaRuns, tileHeard } from "./media-run-model.js";

describe("mediaRuns", () => {
  it("joins neighbors and leaves what stands alone between them", () => {
    expect(mediaRuns([1, 2, -1, -2, 3, 4], (item) => item > 0)).toEqual([
      [1, 2],
      [-1],
      [-2],
      [3, 4],
    ]);
  });
});

describe("tileHeard", () => {
  it("says a caption the tile does not draw", () => {
    expect(tileHeard("Send", "Step 4")).toBe("Send, Step 4");
    expect(tileHeard("Send", "Send")).toBe("Send");
    expect(tileHeard("Send", "")).toBe("Send");
  });
});
