import { describe, expect, it } from "vitest";
import { spokenProse } from "./spoken-prose.js";

describe("spokenProse", () => {
  it("leaves out the fence lines of a code block under a nested list item", () => {
    const text = "- run it:\n    - in a shell:\n\n      ```bash\n      pnpm *dev*\n      ```";

    expect(spokenProse(text)).toBe("run it:\nin a shell:\n\n      pnpm *dev*");
  });
});
