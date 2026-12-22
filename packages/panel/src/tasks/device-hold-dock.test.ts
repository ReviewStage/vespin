// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { DeviceHoldDock } from "./device-hold-dock.js";

const roots: Root[] = [];

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawn(deviceName: string | undefined, onCancel = async () => true): HTMLElement {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(DeviceHoldDock, { deviceName, onCancel })));

  return host;
}

test("a turn held for an offline Mac names it, and Cancel stops the turn", () => {
  const onCancel = vi.fn(async () => true);
  const host = drawn("Studio", onCancel);

  expect(host.textContent).toContain(
    "Waiting for Studio to come online — your message will run automatically when it reconnects",
  );
  act(() => host.querySelector("button")?.click());
  expect(onCancel).toHaveBeenCalledOnce();
  expect(drawn(undefined).textContent).toContain("Waiting for Mac to come online");
});
