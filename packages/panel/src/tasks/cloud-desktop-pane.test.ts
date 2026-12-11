// @vitest-environment jsdom

import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_REFUSAL,
  BROWSER_LIVE_SERVER,
  type BrowserLiveServerMessage,
} from "@repo/features/browser-live-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import type { BrowserLiveListener } from "./cloud-browser-live.js";
import { CloudDesktopPane } from "./cloud-desktop-pane.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());

  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.replaceChildren();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function mountDesktop() {
  const previousResizeObserver = globalThis.ResizeObserver;

  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  cleanups.push(() => {
    globalThis.ResizeObserver = previousResizeObserver;
  });

  let listener: BrowserLiveListener | undefined;
  const sent: string[] = [];

  cleanups.push(
    fakeAppPlatform({
      openBrowserLive: (_target, next) => {
        listener = next;

        return {
          send: (text) => sent.push(text),
          close: () => undefined,
        };
      },
    }),
  );

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() => {
    root.render(
      withQueryClient(
        createElement(CloudDesktopPane, {
          agentId: "agent-1",
          agentName: "Ada",
          shown: true,
          memberName: (userId) => (userId === "user-2" ? "Grace" : undefined),
        }),
      ),
    );
  });

  return {
    host,
    sent,
    deliver: async (message: BrowserLiveServerMessage) => {
      listener?.message(JSON.stringify(message));
      await flush();
    },
  };
}

test("watching desktop shows View only, Take control, click nudge, and driving switches to Hand back", async () => {
  const { host, sent, deliver } = mountDesktop();
  await flush();

  await deliver({ type: BROWSER_LIVE_SERVER.DRIVER, driver: null, yours: false });

  expect(host.querySelector(".cloud-browser-standing")).toBeNull();
  expect(host.textContent).toContain("View only");
  expect(host.textContent).toContain("Take control");

  const surface = host.querySelector("canvas");

  if (surface === null) throw new Error("The desktop surface did not draw");
  expect(surface.hasAttribute("data-driving")).toBe(false);

  act(() => {
    surface.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 40, clientY: 30 }),
    );
  });

  expect(host.textContent).toContain("View only. Take control to click and type.");

  const noticeButton = host.querySelector(".ui-remote-notice button");

  if (!(noticeButton instanceof HTMLButtonElement)) {
    throw new Error("The refused-click notice did not offer Take control");
  }

  act(() => {
    noticeButton.click();
  });

  expect(sent.some((each) => each.includes(BROWSER_LIVE_CLIENT.TAKE_OVER))).toBe(true);
  expect(host.querySelector(".ui-remote-notice")).toBeNull();

  await deliver({
    type: BROWSER_LIVE_SERVER.DRIVER,
    driver: { userId: "user-1", heldUntil: 60_000 },
    yours: true,
  });

  expect(host.textContent).toContain("Hand back");
  expect(host.textContent).not.toContain("View only");
  expect(surface.hasAttribute("data-driving")).toBe(true);
});

test("teammate driving and takeover refusal show desktop notices without Take control action", async () => {
  const { host, deliver } = mountDesktop();
  await flush();

  await deliver({
    type: BROWSER_LIVE_SERVER.DRIVER,
    driver: { userId: "user-2", heldUntil: 60_000 },
    yours: false,
  });

  expect(host.textContent).toContain("Grace is driving");

  const surface = host.querySelector("canvas");

  if (surface === null) throw new Error("The desktop surface did not draw");

  act(() => {
    surface.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 40, clientY: 30 }),
    );
  });

  expect(host.textContent).toContain(
    "Grace is driving this desktop. Wait until they hand it back.",
  );
  expect(host.querySelector(".ui-remote-notice button")).toBeNull();

  await deliver({
    type: BROWSER_LIVE_SERVER.REFUSED,
    reason: BROWSER_LIVE_REFUSAL.NOT_PERMITTED,
  });

  expect(host.textContent).toContain("Only whoever started this agent can drive its desktop.");
});
