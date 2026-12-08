// @vitest-environment jsdom

import assert from "node:assert/strict";
import { fileTab, pageTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { type OpenTask, type SidePanelControl, useSidePanel } from "./use-side-panel.js";

const PAGE = "page-funnel";
const LINKED = "task-linked";
const BEFORE = "task-before";
const MANAGER = "agent-manager";
const MISSING = ".sandbox/agent.env";
const SHARED_KEY = "app.sidePanel";
const OTHER_WIDTH = 612;
const NEXT = "task-next";
const UNRECORDED = "task-unrecorded";
const SIDE_WIDTH = 400;

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
});

test("A page shown on another task stands open once the window lands there, past the task open before it", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task, pages }: { task: OpenTask; pages: readonly string[] }): null {
    panel = useSidePanel(undefined, task, undefined, [], pages);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const stand = (task: OpenTask, pages: readonly string[] = []) =>
    act(() => root.render(createElement(Probe, { task, pages })));

  stand({ id: undefined, holds: {}, bare: true, threads: true });
  act(() => panel?.onShow(LINKED, pageTab(PAGE)));
  stand({ id: BEFORE, holds: {} });
  stand({ id: LINKED, holds: {} }, [PAGE]);

  assert.equal(panel?.open, true);
  assert.deepEqual(panel?.tab, pageTab(PAGE));
  act(() => root.unmount());
});

test("A file opened on a Manager's page is the panel's file there, and not a task's", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const stand = (task: OpenTask) => act(() => root.render(createElement(Probe, { task })));

  stand({ id: undefined, holds: {}, bare: true, stop: MANAGER });
  act(() => panel?.onOpenFile({ path: MISSING }));

  assert.deepEqual(panel?.tab, fileTab(MISSING));
  assert.deepEqual(
    panel?.files.map((file) => file.path),
    [MISSING],
  );

  stand({ id: LINKED, holds: {} });

  assert.deepEqual(panel?.files, []);
  act(() => root.unmount());
});

test("A page open in the side panel stands open again after a reload, beside a width another window chose since, and not after a relaunch", () => {
  let panel: SidePanelControl | undefined;

  function Probe(): null {
    panel = useSidePanel(undefined, { id: LINKED, holds: {} }, undefined, [], [PAGE]);

    return null;
  }

  const mount = () => {
    const root = createRoot(document.body.appendChild(document.createElement("div")));

    act(() => root.render(createElement(Probe)));

    return root;
  };

  const first = mount();
  act(() => panel?.onOpen(pageTab(PAGE)));
  act(() => first.unmount());
  const shared = JSON.parse(window.localStorage.getItem(SHARED_KEY) ?? "{}");
  window.localStorage.setItem(SHARED_KEY, JSON.stringify({ ...shared, width: OTHER_WIDTH }));

  const reloaded = mount();

  assert.deepEqual(panel?.tab, pageTab(PAGE));
  assert.equal(panel?.width, OTHER_WIDTH);
  act(() => reloaded.unmount());
  window.sessionStorage.clear();

  const relaunched = mount();

  assert.notDeepEqual(panel?.tab, pageTab(PAGE));
  act(() => relaunched.unmount());
});

test("The side panel stands as each task left it across a switch", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task, pages }: { task: OpenTask; pages: readonly string[] }): null {
    panel = useSidePanel(undefined, task, undefined, [], pages);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const stand = (task: OpenTask, pages: readonly string[] = []) =>
    act(() => root.render(createElement(Probe, { task, pages })));

  stand({ id: LINKED, holds: {} }, [PAGE]);
  act(() => panel?.onOpen(pageTab(PAGE)));
  const width = panel?.width;
  stand({ id: BEFORE, holds: {} }, [PAGE]);

  assert.equal(panel?.open, false);
  act(() => panel?.onResize(OTHER_WIDTH));
  stand({ id: LINKED, holds: {} }, [PAGE]);

  assert.equal(panel?.open, true);
  assert.equal(panel?.width, width);
  act(() => root.unmount());
});

test("A panel opened on a narrow window's task stays open when the task left reports its tabs late", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task, room }: { task: OpenTask; room: ShellRoom }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE], undefined, room);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const stand = (task: OpenTask) =>
    act(() => root.render(createElement(Probe, { task, room: SHELL_ROOM.NARROW })));

  stand({ id: LINKED, holds: {} });
  act(() => panel?.onOpen(pageTab(PAGE)));
  const leftLate = panel?.onViewedAt;
  stand({ id: BEFORE, holds: {} });
  act(() => panel?.onOpen(pageTab(PAGE)));
  act(() => leftLate?.(LINKED, [], [], 1));

  assert.equal(panel?.open, true);
  act(() => root.unmount());
});

test("A page carried from a task the window just returned to follows it to the next task", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const stand = (task: OpenTask) => act(() => root.render(createElement(Probe, { task })));

  stand({ id: LINKED, holds: {} });
  act(() => panel?.onOpen(pageTab(PAGE)));
  stand({ id: BEFORE, holds: {} });
  act(() => panel?.onSetOpen(true));
  stand({ id: LINKED, holds: {} });
  act(() => panel?.onCarry());
  stand({ id: NEXT, holds: {} });

  assert.deepEqual(panel?.tab, pageTab(PAGE));
  act(() => root.unmount());
});

test("The side panel opens on a view with no task after the window leaves one", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE]);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const stand = (task: OpenTask) => act(() => root.render(createElement(Probe, { task })));

  stand({ id: LINKED, holds: {} });
  stand({ id: undefined, holds: {} });
  act(() => panel?.onOpen(pageTab(PAGE)));

  assert.equal(panel?.open, true);
  act(() => root.unmount());
});

test("A page carried as the window leaves a task it just returned to stays open on the next task", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE]);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const stand = (task: OpenTask) => act(() => root.render(createElement(Probe, { task })));

  stand({ id: BEFORE, holds: {} });
  stand({ id: LINKED, holds: {} });
  act(() => panel?.onOpen(pageTab(PAGE)));
  stand({ id: BEFORE, holds: {} });
  stand({ id: LINKED, holds: {} });
  const carry = panel?.onCarry;

  act(() => {
    carry?.();
    root.render(createElement(Probe, { task: { id: BEFORE, holds: {} } }));
  });

  assert.equal(panel?.open, true);
  act(() => root.unmount());
});

test("A task with no panel record of its own opens at the width the task before it was drawn at, after quick switches", () => {
  let panel: SidePanelControl | undefined;
  let frames: FrameRequestCallback[] = [];

  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frames.push(frame);

    return frames.length;
  });

  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => undefined);

  const paint = () => {
    for (let pass = 0; pass < 3; pass++) {
      const due = frames;
      frames = [];
      act(() => {
        for (const frame of due) frame(0);
      });
    }
  };

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE]);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const stand = (id: string) =>
    act(() => root.render(createElement(Probe, { task: { id, holds: {} } })));

  stand(LINKED);
  act(() => panel?.onOpen(pageTab(PAGE)));
  act(() => panel?.onResize(SIDE_WIDTH));
  paint();
  stand(BEFORE);
  act(() => panel?.onOpen(pageTab(PAGE)));
  act(() => panel?.onResize(OTHER_WIDTH));
  paint();
  stand(NEXT);
  stand(LINKED);
  paint();
  stand(UNRECORDED);
  paint();

  assert.equal(panel?.width, SIDE_WIDTH);
  vi.restoreAllMocks();
  act(() => root.unmount());
});
