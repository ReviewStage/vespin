// @vitest-environment jsdom

/**
 * use-side-panel.test.ts -- a tab shown on another task's stop, as a link
 * pressed beside the Inbox feed opens a page on its task, stands open there
 * once the window lands on it, though the window passes through the task
 * open before it on its way. Synthetic throughout.
 */

import assert from "node:assert/strict";
import { pageTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test } from "vitest";
import { type OpenTask, type SidePanelControl, useSidePanel } from "./use-side-panel.js";

const PAGE = "page-funnel";
const LINKED = "task-linked";
const BEFORE = "task-before";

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

  // The Inbox feed's panel, beside no task, where the link is pressed.
  stand({ id: undefined, holds: {}, bare: true, threads: true });
  act(() => panel?.onShow(LINKED, pageTab(PAGE)));
  // Note that the window stands the task open before it while the linked task opens.
  stand({ id: BEFORE, holds: {} });
  stand({ id: LINKED, holds: {} }, [PAGE]);

  assert.equal(panel?.open, true);
  assert.deepEqual(panel?.tab, pageTab(PAGE));
  act(() => root.unmount());
});
