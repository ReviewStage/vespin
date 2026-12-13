import { describe, expect, it } from "vitest";
import {
  iosAppLinkTarget,
  LINK_OPEN,
  LINK_PLATFORM,
  linkOpenTarget,
  linkPlatformOf,
} from "./link-open.js";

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

describe("iosAppLinkTarget", () => {
  it.each([
    {
      name: "a task",
      address: "https://vespin.dev/stage/task/13410",
      expected: "vespin://vespin.dev/stage/task/13410",
    },
    {
      name: "a task-nested agent",
      address: "https://vespin.dev/stage/task/13410/agent/agent-1",
      expected: "vespin://vespin.dev/stage/task/13410/agent/agent-1",
    },
    {
      name: "a task-nested agent message",
      address: "https://vespin.dev/stage/task/13410/agent/agent-1/message/msg-1",
      expected: "vespin://vespin.dev/stage/task/13410/agent/agent-1/message/msg-1",
    },
    {
      name: "an agent on a local origin",
      address: "http://localhost:5199/personal/agent/agent-1?fixture=inbox",
      expected: "vespin://vespin.dev/personal/agent/agent-1",
    },
    {
      name: "the inbox",
      address: "https://vespin.dev/stage/inbox",
      expected: "vespin://vespin.dev/stage/inbox",
    },
    {
      name: "a machine connect page",
      address: "https://vespin.dev/connect/BCDF-GHJK",
      expected: "vespin://vespin.dev/connect/BCDF-GHJK",
    },
  ])("returns a vespin:// target on iOS for $name", ({ address, expected }) => {
    expect(iosAppLinkTarget(LINK_PLATFORM.IOS, address)).toBe(expected);
  });

  it.each([
    { name: "settings", address: "https://vespin.dev/stage/settings" },
    { name: "agent changes", address: "https://vespin.dev/stage/agent/agent-1/changes" },
    { name: "the app root", address: "https://vespin.dev/app" },
  ])("returns undefined on iOS for unsupported route $name", ({ address }) => {
    expect(iosAppLinkTarget(LINK_PLATFORM.IOS, address)).toBeUndefined();
  });

  it("returns undefined on non-iOS platforms", () => {
    expect(
      iosAppLinkTarget(LINK_PLATFORM.MAC, "https://vespin.dev/stage/task/13410"),
    ).toBeUndefined();
    expect(
      iosAppLinkTarget(LINK_PLATFORM.OTHER, "https://vespin.dev/stage/task/13410"),
    ).toBeUndefined();
  });

  it("never auto-hands off on iOS via linkOpenTarget", () => {
    expect(
      linkOpenTarget(LINK_OPEN.MAC_APP, LINK_PLATFORM.IOS, "https://vespin.dev/stage/task/13410"),
    ).toBeUndefined();
  });
});
