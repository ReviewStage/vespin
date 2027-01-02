// @vitest-environment jsdom

import { PANEL_PATH } from "@repo/features/link-home";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateDelivery } from "@repo/host/app-state";
import type { AppBridge } from "@repo/host/bridge";
import { stateWith } from "@repo/panel/testing/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { startWebPanel } from "../src/app/web-panel";
import { webPlatform } from "../src/app/web-platform";
import { startWebSentry } from "../src/app/web-sentry";

class LongTasks {
  static readonly supportedEntryTypes = ["longtask"];
  observe(): void {}
  disconnect(): void {}
  takeRecords(): PerformanceEntry[] {
    return [];
  }
}

function reactSchedulerDrained(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

test("the tab's panel counts a boot not ready, then ready, its launch's load, and a return's", async () => {
  const counted: string[] = [];
  let now = 12_000;
  let visibility: DocumentVisibilityState = "visible";
  let deliver: (delivery: AppStateDelivery) => void = () => undefined;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.stubGlobal("PerformanceObserver", LongTasks);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );

  const tasks = { ...IDLE_TASKS_VIEW, listStatus: TASKS_READ.READING };
  const state = stateWith({}, { tasks });
  const quiet = () => () => undefined;

  const bridge: Partial<AppBridge> = {
    requestAppState: () => Promise.resolve(state),
    onAppState: (listener) => {
      deliver = listener;

      return () => undefined;
    },
    onShowLink: quiet,
    onChime: quiet,
    onVoiceCallPress: quiet,
    onSharePicker: quiet,
    notifyReady: () => undefined,
    pageTaskList: () => undefined,
    wantTaskListRows: () => undefined,
  };

  const panel = startWebPanel(
    createMemoryHistory({ initialEntries: [PANEL_PATH] }),
    startWebSentry({ dsn: "", environment: "test", release: "test" }),
    false,
  );

  onTestFinished(async () => {
    panel.uninstall();
    await reactSchedulerDrained();
  });

  const taskList = await panel.followed({
    // SAFETY: the tab makes only the calls answered above.
    bridge: () => Promise.resolve(bridge as AppBridge),
    actPort: new MessageChannel().port1,
    actPortClient: (client) => client,
    platform: webPlatform({
      recordSurfaceEvent: (name) => {
        if (/^(?:app|launch|resume):/u.test(name)) counted.push(name);
      },
    }),
  });

  const show = (next: DocumentVisibilityState) => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  };

  const rootElement = document.body.appendChild(document.createElement("div"));
  panel.drawn(rootElement, taskList);
  await vi.waitFor(() => expect(counted).toEqual(["app:not_ready"]), 10_000);

  deliver({
    version: state.version + 1,
    entries: { tasks: { ...tasks, listStatus: TASKS_READ.READY, listed: true } },
  });
  await vi.waitFor(() => expect(counted).toEqual(["app:not_ready", "app:ready"]), 10_000);

  now = 200_000;
  show("hidden");
  show("visible");
  show("hidden");
  expect(counted).toEqual(["app:not_ready", "app:ready", "launch:load", "resume:load"]);

  expect(rootElement.childElementCount).toBeGreaterThan(0);
  panel.uninstall();
  expect(rootElement.childElementCount).toBe(0);
});
