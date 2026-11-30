/**
 * refused-line-unsend.test.ts -- a refused line's Delete lays its words back in the box only where the host refuses to let it go.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { letRefusedLineGo } from "./refused-line-unsend.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("letRefusedLineGo", () => {
  it.each([
    { unsend: () => Promise.resolve(), box: "" },
    { unsend: () => Promise.reject(new Error("refused")), box: "Fix the build" },
  ])("leaves the box holding $box after a Delete", async ({ unsend, box }) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let held = "";
    const asked = unsend();

    letRefusedLineGo(asked, false, () => {
      held = "Fix the build";
    });
    await asked.then(
      () => undefined,
      () => undefined,
    );
    await Promise.resolve();

    expect(held).toBe(box);
  });
});
