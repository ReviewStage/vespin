import { describe, expect, it } from "vitest";
import {
  BUZZ,
  type Buzz,
  dispatchBuzz,
  type HapticDriver,
  IMPACT_STYLE,
  NOTIFICATION_STYLE,
} from "./haptics-model.js";

function recordingDriver() {
  const calls: string[] = [];

  const driver: HapticDriver = {
    selection: async () => {
      calls.push("selection");
    },
    impact: async (style) => {
      calls.push(`impact:${style}`);
    },
    notification: async (style) => {
      calls.push(`notification:${style}`);
    },
  };

  return { driver, calls };
}

describe("dispatchBuzz", () => {
  it.each<[Buzz, string]>([
    [BUZZ.SELECTION, "selection"],
    [BUZZ.LIGHT, `impact:${IMPACT_STYLE.LIGHT}`],
    [BUZZ.MEDIUM, `impact:${IMPACT_STYLE.MEDIUM}`],
    [BUZZ.SUCCESS, `notification:${NOTIFICATION_STYLE.SUCCESS}`],
    [BUZZ.WARNING, `notification:${NOTIFICATION_STYLE.WARNING}`],
    [BUZZ.ERROR, `notification:${NOTIFICATION_STYLE.ERROR}`],
  ])("routes %s to %s", (kind, expected) => {
    const { driver, calls } = recordingDriver();

    dispatchBuzz(kind, driver);

    expect(calls).toEqual([expected]);
  });

  it("no-ops when no driver is available", () => {
    expect(() => dispatchBuzz(BUZZ.LIGHT, undefined)).not.toThrow();
  });

  it("swallows rejected promises from the driver", async () => {
    const driver: HapticDriver = {
      selection: () => Promise.reject(new Error("unavailable")),
      impact: () => Promise.reject(new Error("unavailable")),
      notification: () => Promise.reject(new Error("unavailable")),
    };

    expect(() => {
      dispatchBuzz(BUZZ.SELECTION, driver);
      dispatchBuzz(BUZZ.MEDIUM, driver);
      dispatchBuzz(BUZZ.ERROR, driver);
    }).not.toThrow();

    await Promise.resolve();
  });

  it("swallows synchronous throws from the driver", () => {
    const driver: HapticDriver = {
      selection: () => {
        throw new Error("no native module");
      },
      impact: () => {
        throw new Error("no native module");
      },
      notification: () => {
        throw new Error("no native module");
      },
    };

    expect(() => {
      dispatchBuzz(BUZZ.SELECTION, driver);
      dispatchBuzz(BUZZ.LIGHT, driver);
      dispatchBuzz(BUZZ.WARNING, driver);
    }).not.toThrow();
  });
});
