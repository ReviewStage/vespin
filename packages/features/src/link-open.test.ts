import { describe, expect, it } from "vitest";
import { iosAppLinkTarget, LINK_OPEN, LINK_PLATFORM, linkOpenTarget } from "./link-open.js";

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
