import { describe, expect, it, vi } from "vitest";
import { BUZZ, dispatchBuzz, type HapticDriver } from "./haptics-model.js";

describe("dispatchBuzz", () => {
  it("no-ops when no driver is available", () => {
    expect(() => dispatchBuzz(BUZZ.LIGHT, undefined)).not.toThrow();
  });

  it("swallows rejected promises from the driver", async () => {
    const played = vi.fn(() => Promise.reject(new Error("unavailable")));

    const driver: HapticDriver = {
      [BUZZ.SELECTION]: played,
      [BUZZ.LIGHT]: played,
      [BUZZ.MEDIUM]: played,
      [BUZZ.SUCCESS]: played,
      [BUZZ.WARNING]: played,
      [BUZZ.ERROR]: played,
    };

    for (const kind of Object.values(BUZZ)) dispatchBuzz(kind, driver);

    await Promise.resolve();
    expect(played).toHaveBeenCalledTimes(Object.values(BUZZ).length);
  });
});
