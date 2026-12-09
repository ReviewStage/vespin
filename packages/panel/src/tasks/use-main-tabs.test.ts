// @vitest-environment jsdom

import assert from "node:assert/strict";
import { agentTab, sameTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test } from "vitest";
import { type MainTabsControl, useMainTabs } from "./use-main-tabs.js";

const TASK = "task-digest";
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
