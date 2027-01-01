// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_VIEW } from "@repo/features/manager-overview-model";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { pageTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { type SidePanelControl, useSidePanel } from "../tasks/use-side-panel.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { settleQueries, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { messageRow, THREADS_MANAGER } from "../testing/manager-threads.js";
import {
  MANAGER_SIDEBAR_OPENED,
  MANAGER_SIDEBAR_TAB,
  ManagerPageHeld,
} from "./manager-page-held.js";
import {
  ManagerSidebarButtons,
  type ManagerSidebarControl,
  useManagerSidebar,
} from "./manager-sidebar.js";

const MANAGER = "agent-manager";
const PAGE = "page-plan";
const { THREAD, PANEL, PINNED } = MANAGER_SIDEBAR_OPENED;
const { OVERVIEW, INBOX, SETTINGS } = MANAGER_SIDEBAR_TAB;

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function mountSidebar() {
  const held = new ManagerPageHeld();
  let panel: SidePanelControl | undefined;
  let sidebar: ManagerSidebarControl | undefined;

  function Probe(): null {
    panel = useSidePanel(
      undefined,
      { id: undefined, holds: {}, bare: true, stop: MANAGER },
      [],
      [],
      [PAGE],
    );
    sidebar = useManagerSidebar({ on: true, held, panel });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Probe)));
  const unmount = () => act(() => root.unmount());

  const now = () => sidebar ?? assert.fail("the sidebar is drawn");

  const openThread = (thread: string) =>
    act(() => {
      held.besideThread.setState(() => thread);
      now().show(THREAD);
    });

  const closeThread = () =>
    act(() => {
      now().leave(THREAD);
      held.besideThread.setState(() => undefined);
    });

  return {
    held,
    now,
    unmount,
    openThread,
    closeThread,
    panel: () => panel ?? assert.fail("the side panel is drawn"),
  };
}

test("the sidebar starts closed, and stays as it was left when the window opens again", () => {
  const first = mountSidebar();
  expect(first.now().open).toBe(false);

  act(() => first.now().onToggle());
  act(() => first.now().onResize(520));
  first.unmount();

  const second = mountSidebar();
  onTestFinished(second.unmount);
  expect(second.now()).toMatchObject({ open: true, tab: OVERVIEW, width: 520 });
});

test("closing a thread goes back to the tab shown before it", () => {
  const { now, openThread, closeThread, unmount } = mountSidebar();
  onTestFinished(unmount);
  act(() => now().onChoose(SETTINGS));

  openThread("root-1");
  expect(now()).toMatchObject({ open: true, tab: THREAD, opened: [THREAD] });

  closeThread();
  expect(now()).toMatchObject({ open: true, tab: SETTINGS, opened: [] });
});

test("a sidebar only a thread opened closes with it, and one a tab was then chosen on stays", () => {
  const { now, openThread, closeThread, unmount } = mountSidebar();
  onTestFinished(unmount);

  openThread("root-1");
  closeThread();
  expect(now().open).toBe(false);

  openThread("root-2");
  act(() => now().onChoose(INBOX));
  closeThread();
  expect(now()).toMatchObject({ open: true, tab: INBOX });
});

test("a page opened in the side panel is the sidebar's tab, and a thread closed over it shows it again", () => {
  const { now, panel, openThread, closeThread, unmount } = mountSidebar();
  onTestFinished(unmount);

  act(() => panel().onOpen(pageTab(PAGE)));
  expect(now()).toMatchObject({ open: true, tab: PANEL, opened: [PANEL] });

  openThread("root-1");
  expect(now()).toMatchObject({ tab: THREAD, opened: [THREAD, PANEL] });
  expect(panel().open).toBe(false);

  closeThread();
  expect(now().tab).toBe(PANEL);
  expect(panel().open).toBe(true);

  act(() => panel().onClose(pageTab(PAGE)));
  expect(now().open).toBe(false);
});

test("hiding the sidebar over a page hides the page too, and showing it brings the page back", () => {
  const { now, panel, unmount } = mountSidebar();
  onTestFinished(unmount);
  act(() => panel().onOpen(pageTab(PAGE)));

  act(() => now().onToggle());
  expect(now().open).toBe(false);

  act(() => now().onToggle());
  expect(now()).toMatchObject({ open: true, tab: PANEL });
});

test("pins open as a tab that closes, and a step back to a thread opens the sidebar on it", () => {
  const { held, now, unmount } = mountSidebar();
  onTestFinished(unmount);

  act(() => now().show(PINNED));
  expect(now()).toMatchObject({ open: true, tab: PINNED, opened: [PINNED] });
  act(() => now().leave(PINNED));
  expect(now().open).toBe(false);

  act(() =>
    held.stand({ view: MANAGER_VIEW.MESSAGES, threads: { agentId: MANAGER, itemId: "root-1" } }),
  );
  expect(now()).toMatchObject({ open: true, tab: THREAD });
});

test("a thread that opened the sidebar closes it, whatever tabs were left from before it was hidden", () => {
  const { now, panel, openThread, closeThread, unmount } = mountSidebar();
  onTestFinished(unmount);

  act(() => now().show(PINNED));
  act(() => now().onHide());
  openThread("root-1");
  closeThread();
  expect(now().open).toBe(false);

  act(() => panel().onOpen(pageTab(PAGE)));
  act(() => now().onHide());
  openThread("root-2");
  closeThread();
  expect(now().open).toBe(false);
  expect(panel().open).toBe(false);
});

test("a thread opened over the pins goes back to them", () => {
  const { now, openThread, closeThread, unmount } = mountSidebar();
  onTestFinished(unmount);

  act(() => now().show(PINNED));
  openThread("root-1");
  closeThread();
  expect(now()).toMatchObject({ open: true, tab: PINNED });
});

test("the header's pin button counts the pinned threads in its name and opens them", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });
  const pinned = { ...messageRow("m1", 1), pinnedAt: 40, pinnedByName: "Dana" };
  writeAppState({
    ...signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" }),
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.PINNED]: { [THREADS_MANAGER]: { rows: [pinned] } } },
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { "user-dana": { rows: [] } } },
    },
  });

  const onPinned = vi.fn();
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerSidebarButtons, {
          managerId: THREADS_MANAGER,
          sidebar: {
            open: false,
            onToggle: () => undefined,
            pinnedShown: false,
            onPinned,
            transcript: undefined,
          },
        }),
      ),
    ),
  );
  await settleQueries();

  const button = container.querySelector<HTMLElement>('[aria-label="Pinned, 1"]');
  act(() => button?.click());
  expect(onPinned).toHaveBeenCalledOnce();
});
