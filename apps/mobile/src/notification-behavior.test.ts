import { describe, expect, it } from "vitest";
import { foregroundNotificationBehavior } from "./notification-behavior.js";

describe("foregroundNotificationBehavior", () => {
  it("suppresses banners, list entries, and sound while the app is active in front", () => {
    expect(foregroundNotificationBehavior("active")).toEqual({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: true,
    });
  });

  it("still shows a quiet banner and list entry when the app is not active", () => {
    for (const state of ["inactive", "background", null, undefined] as const) {
      expect(foregroundNotificationBehavior(state)).toEqual({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: true,
      });
    }
  });
});
