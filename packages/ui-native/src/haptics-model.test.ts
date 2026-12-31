import { describe, expect, it } from "vitest";
import { BUZZ, type Buzz, dispatchBuzz, type HapticDriver } from "./haptics-model.js";

describe("dispatchBuzz", () => {
  it("no-ops when no driver is available", () => {
    expect(() => dispatchBuzz(BUZZ.LIGHT, undefined)).not.toThrow();
  });

  it("plays each kind on its own driver and swallows a driver's rejection", async () => {
    const played: Buzz[] = [];

    const rejecting = (kind: Buzz) => () => {
      played.push(kind);

      return Promise.reject(new Error("unavailable"));
    };

    const driver: HapticDriver = {
      [BUZZ.SELECTION]: rejecting(BUZZ.SELECTION),
      [BUZZ.LIGHT]: rejecting(BUZZ.LIGHT),
      [BUZZ.MEDIUM]: rejecting(BUZZ.MEDIUM),
      [BUZZ.SUCCESS]: rejecting(BUZZ.SUCCESS),
      [BUZZ.WARNING]: rejecting(BUZZ.WARNING),
      [BUZZ.ERROR]: rejecting(BUZZ.ERROR),
    };

    for (const kind of Object.values(BUZZ)) dispatchBuzz(kind, driver);

    await Promise.resolve();
    expect(played).toEqual(Object.values(BUZZ));
  });
});
