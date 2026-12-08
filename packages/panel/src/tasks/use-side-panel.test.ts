// @vitest-environment jsdom

import assert from "node:assert/strict";
import { fileTab, pageTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test } from "vitest";
import { type OpenTask, type SidePanelControl, useSidePanel } from "./use-side-panel.js";

const PAGE = "page-funnel";
const LINKED = "task-linked";
const BEFORE = "task-before";
const MANAGER = "agent-manager";
const MISSING = ".sandbox/agent.env";

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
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

test("A page chosen on a Manager's page keeps the Manager as its place", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE]);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root.render(
      createElement(Probe, { task: { id: undefined, holds: {}, bare: true, stop: MANAGER } }),
    ),
  );
  act(() => panel?.onChoose(pageTab(PAGE), { agentId: MANAGER }));

  assert.deepEqual(panel?.tab, pageTab(PAGE));
  assert.deepEqual(
    panel?.pages.map((page) => page.place),
    [{ agentId: MANAGER }],
  );
  act(() => root.unmount());
});
