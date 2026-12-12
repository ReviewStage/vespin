// @vitest-environment jsdom

import { iosAppLinkTarget, LINK_PLATFORM, OPEN_IN_APP } from "@repo/features/link-open";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IosAppBarForAddress } from "./ios-app-bar.js";
import { fakeAppPlatform } from "./testing/app-platform.js";

const roots: Root[] = [];

class StillResizeObserver {
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  window.localStorage.clear();
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.style.removeProperty("--ios-app-bar-height");
  document.body.innerHTML = "";
});

function mount(address: string, ios = true): HTMLElement {
  fakeAppPlatform(ios ? { iosAppLink: (value) => iosAppLinkTarget(LINK_PLATFORM.IOS, value) } : {});
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(IosAppBarForAddress, { address })));

  return container;
}

describe("IosAppBarForAddress", () => {
  it("draws a vespin:// link on an iOS-supported route and persists dismissal", () => {
    const view = mount("https://vespin.dev/stage/task/13410/agent/agent-1");
    const link = view.querySelector<HTMLAnchorElement>("a[href]");

    expect(link?.getAttribute("href")).toBe("vespin://vespin.dev/stage/task/13410/agent/agent-1");
    expect(link?.getAttribute("aria-label")).toBe(OPEN_IN_APP);
    expect(view.textContent).toContain(OPEN_IN_APP);
    expect(document.documentElement.style.getPropertyValue("--ios-app-bar-height")).not.toBe("");

    const dismiss = view.querySelector<HTMLButtonElement>(
      `button[aria-label="Dismiss ${OPEN_IN_APP}"]`,
    );

    expect(dismiss).not.toBeNull();
    act(() => dismiss?.click());

    expect(view.querySelector("a[href]")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--ios-app-bar-height")).toBe("");

    const remounted = mount("https://vespin.dev/stage/task/13410");

    expect(remounted.querySelector("a[href]")).toBeNull();
  });

  it("draws nothing on an unsupported route or non-iOS platform", () => {
    const unsupported = mount("https://vespin.dev/stage/settings", true);

    expect(unsupported.querySelector("a[href]")).toBeNull();

    const desktop = mount("https://vespin.dev/stage/task/13410", false);

    expect(desktop.querySelector("a[href]")).toBeNull();
  });
});
