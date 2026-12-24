// @vitest-environment jsdom

import assert from "node:assert/strict";
import { agentTab, sameTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { type MainTabsControl, useMainTabs } from "./use-main-tabs.js";

const STORAGE_KEY = "app.mainTabs";
const TASK = "task-digest";
const OTHER_TASK = "task-other";
const UNREADABLE_TASK = "task-unreadable";
const UNKNOWN_KIND = "from-a-newer-build";
const WRITER = "agent-writer";
const READER = "agent-reader";
const AGENTS = [WRITER, READER];
const NOBODY: readonly string[] = [];
const WRITER_WORKING: readonly string[] = [WRITER];

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
});

test("An agent's tab closed while idle opens when it works again, and stays open once it rests", () => {
  let tabs: MainTabsControl | undefined;

  function Probe({ awake }: { awake: readonly string[] }): null {
    tabs = useMainTabs(undefined, TASK, AGENTS, undefined, undefined, awake);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const stand = (awake: readonly string[]) =>
    act(() => root.render(createElement(Probe, { awake })));

  const writerOpen = () => tabs?.tabs.some((tab) => sameTab(tab, agentTab(WRITER))) ?? false;

  stand(NOBODY);
  act(() => tabs?.onDoze(agentTab(WRITER)));

  assert.equal(writerOpen(), false);
  stand(WRITER_WORKING);

  assert.equal(writerOpen(), true);
  stand(NOBODY);

  assert.equal(writerOpen(), true);
  act(() => root.unmount());
});

test("Stored tabs naming a tab kind this build does not know, and a task it cannot read, keep everything else", () => {
  const writer = { agent: WRITER };
  const reader = { agent: READER };

  window.localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      closedAgents: [READER],
      dozing: [READER],
      openArchived: ["agent-archived"],
      tasks: {
        [TASK]: {
          recent: [UNKNOWN_KIND, writer],
          order: [writer, UNKNOWN_KIND, "overview"],
          viewedAt: [
            { tab: UNKNOWN_KIND, at: 1 },
            { tab: writer, at: 2 },
          ],
        },
        [UNREADABLE_TASK]: UNKNOWN_KIND,
        [OTHER_TASK]: { recent: [reader] },
      },
    }),
  );

  function Probe(): null {
    useMainTabs(undefined, TASK, AGENTS, undefined, undefined, NOBODY);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Probe)));

  expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toEqual({
    closedAgents: [READER],
    dozing: [READER],
    openArchived: ["agent-archived"],
    tasks: {
      [TASK]: {
        recent: [writer],
        order: [writer, "overview"],
        viewedAt: [{ tab: writer, at: 2 }],
      },
      [OTHER_TASK]: { recent: [reader] },
    },
  });
  act(() => root.unmount());
});
