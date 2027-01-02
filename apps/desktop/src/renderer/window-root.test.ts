// @vitest-environment jsdom

import type { ProductEvent } from "@repo/features/analytics";
import { PANEL_PATH } from "@repo/features/link-home";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateDelivery, AppStateSnapshot } from "@repo/host/app-state";
import { PUSH_METHOD } from "@repo/host/contract";
import { servePortTable } from "@repo/host/port-table";
import { createPanelRouter, PanelRouterProvider } from "@repo/panel/panel-router";
import { queryClient } from "@repo/panel/query-client";
import { stateWith } from "@repo/panel/testing/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { desktopReplay } from "./session-replay";
import { mountWindow } from "./window-root";

class LongTasks {
  static readonly supportedEntryTypes = ["longtask"];
  observe(): void {}
  disconnect(): void {}
  takeRecords(): PerformanceEntry[] {
    return [];
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

test("the app's window counts a boot not ready, then ready, its launch's load, and a return's", async () => {
  const counted: ProductEvent[] = [];
  let now = 12_000;
  let visibility: DocumentVisibilityState = "visible";
  let deliver: (delivery: AppStateDelivery) => void = () => undefined;
  vi.spyOn(desktopReplay, "capture").mockImplementation((event) => void counted.push(event));
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.stubGlobal("PerformanceObserver", LongTasks);
  vi.stubGlobal("requestIdleCallback", () => 0);
  vi.stubGlobal("cancelIdleCallback", () => undefined);

  const tasks = { ...IDLE_TASKS_VIEW, listStatus: TASKS_READ.READING };
  const state: AppStateSnapshot = stateWith({}, { tasks });

  vi.spyOn(window, "postMessage").mockImplementation((...args: readonly unknown[]) => {
    // SAFETY: `mountWindow` posts its two ports as the transfer list.
    const [line, acts] = args[2] as [MessagePort, MessagePort];
    servePortTable(line, {
      requestAppState: () => state,
      pageTaskList: () => undefined,
      wantTaskListRows: () => undefined,
    });
    servePortTable(acts, {
      pushes: async function* () {
        for (;;) {
          yield {
            push: PUSH_METHOD.onAppState,
            payload: await new Promise<AppStateDelivery>((resolve) => {
              deliver = resolve;
            }),
          };
        }
      },
    });
  });
  vi.stubGlobal("appBridge", { notifyReady: () => undefined });
  document.body.innerHTML = '<div id="root"></div>';

  const names = () =>
    counted.flatMap(({ name }) => (/^(?:app|launch|resume):/u.test(name) ? [name] : []));

  const show = (next: DocumentVisibilityState) => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  };

  const history = createMemoryHistory({ initialEntries: [PANEL_PATH] });
  const router = createPanelRouter(history, queryClient);
  mountWindow(createElement(PanelRouterProvider, { router }), { timesStart: true });
  await vi.waitFor(() => expect(names()).toEqual(["app:not_ready"]), 10_000);

  deliver({
    version: state.version + 1,
    entries: { tasks: { ...tasks, listStatus: TASKS_READ.READY, listed: true } },
  });
  await vi.waitFor(() => expect(names()).toEqual(["app:not_ready", "app:ready"]), 10_000);

  now = 200_000;
  show("hidden");
  show("visible");
  show("hidden");
  expect(names()).toEqual(["app:not_ready", "app:ready", "launch:load", "resume:load"]);
});
