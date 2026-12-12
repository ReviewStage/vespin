import { APP_HOME_LINK } from "@repo/features/link-home";
import { LINK_PLATFORM, OPEN_IN_APP, OPEN_IN_MAC_APP } from "@repo/features/link-open";
import { describe, expect, it } from "vitest";
import { linkPlatformOf } from "../src/link-platform";
import { openNativeApp } from "../src/open-app";

describe("linkPlatformOf", () => {
  it.each([
    {
      name: "iPhone Safari",
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5,
      expected: LINK_PLATFORM.IOS,
    },
    {
      name: "iPod touch",
      userAgent:
        "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      maxTouchPoints: 5,
      expected: LINK_PLATFORM.IOS,
    },
    {
      name: "legacy iPad",
      userAgent:
        "Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      maxTouchPoints: 5,
      expected: LINK_PLATFORM.IOS,
    },
    {
      name: "iPadOS desktop mode",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      maxTouchPoints: 5,
      expected: LINK_PLATFORM.IOS,
    },
    {
      name: "macOS Safari",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      maxTouchPoints: 0,
      expected: LINK_PLATFORM.MAC,
    },
    {
      name: "macOS with single touch point",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      maxTouchPoints: 1,
      expected: LINK_PLATFORM.MAC,
    },
    {
      name: "Android Chrome",
      userAgent:
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      maxTouchPoints: 5,
      expected: LINK_PLATFORM.OTHER,
    },
    {
      name: "Windows Chrome",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      maxTouchPoints: 0,
      expected: LINK_PLATFORM.OTHER,
    },
  ])("identifies $name as $expected", ({ userAgent, maxTouchPoints, expected }) => {
    expect(linkPlatformOf(userAgent, maxTouchPoints)).toBe(expected);
  });
});

describe("openNativeApp", () => {
  it("offers Open in Vespin on iOS and Open in the Mac app on Mac", () => {
    expect(openNativeApp(LINK_PLATFORM.IOS)).toEqual({
      label: OPEN_IN_APP,
      href: APP_HOME_LINK,
    });
    expect(openNativeApp(LINK_PLATFORM.MAC)).toEqual({
      label: OPEN_IN_MAC_APP,
      href: APP_HOME_LINK,
    });
    expect(openNativeApp(LINK_PLATFORM.OTHER)).toBeUndefined();
  });
});
