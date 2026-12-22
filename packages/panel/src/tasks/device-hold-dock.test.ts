// @vitest-environment jsdom

import type { AgentSummary } from "@repo/features/agent-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { DeviceHoldDock } from "./device-hold-dock.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STUDIO_ID = "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b";

const roots: Root[] = [];

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawn(mac: AgentSummary["mac"], onCancel = async () => true): HTMLElement {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(DeviceHoldDock, { mac, onCancel }),
        }),
      ),
    ),
  );

  return host;
}

test("a turn held for an offline Mac names it, and Cancel stops the turn", () => {
  const onCancel = vi.fn(async () => true);
  const host = drawn({ name: "Studio", deviceId: STUDIO_ID }, onCancel);

  expect(host.textContent).toContain(
    "Waiting for machine Studio to come online — your message will run automatically when it reconnects",
  );
  expect(host.querySelector(".ui-inline-ref-label")?.textContent).toBe("Studio");
  const cancel = [...host.querySelectorAll("button")].find((each) => each.textContent === "Cancel");
  act(() => cancel?.click());
  expect(onCancel).toHaveBeenCalledOnce();
  expect(drawn({ name: "Studio" }).textContent).toContain("Waiting for Studio to come online");
  expect(drawn(undefined).textContent).toContain("Waiting for Mac to come online");
});
