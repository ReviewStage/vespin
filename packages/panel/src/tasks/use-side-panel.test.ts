// @vitest-environment jsdom

import assert from "node:assert/strict";
import { fileTab, pageTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import {
  FILE_HISTORY_STEP,
  type OpenTask,
  type SidePanelControl,
  useSidePanel,
} from "./use-side-panel.js";

const PAGE = "page-funnel";
const LINKED = "task-linked";
const BEFORE = "task-before";
const MANAGER = "agent-manager";
const MISSING = ".sandbox/agent.env";
const SHARED_KEY = "app.sidePanel";
const OTHER_WIDTH = 612;
const NEXT = "task-next";
const UNKNOWN_KIND = "from-a-newer-build";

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

test("A task with no panel of its own stands closed when a press lands there while a stamp from the task left is still queued", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task, undefined, [], [PAGE]);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const draw = (id: string) => createElement(Probe, { task: { id, holds: {} } });

  act(() => root.render(draw(LINKED)));
  act(() => panel?.onOpen(pageTab(PAGE)));
  act(() => root.render(draw(LINKED)));
  act(() => panel?.onViewedAt(LINKED, [], [], 1));
  act(() => flushSync(() => root.render(draw(NEXT))));

  assert.equal(panel?.open, false);
  act(() => root.unmount());
});

test("A skill's file opened where another skill's of the same name stands shows the skill just opened", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const skillFile = { path: "changelog/SKILL.md" };

  const personal = {
    place: { workspaceId: "workspace", skillId: "skill-personal" },
    repository: null,
  };

  const shared = {
    place: { workspaceId: "workspace", skillId: "skill-workspace" },
    repository: null,
  };

  act(() => root.render(createElement(Probe, { task: { id: LINKED, holds: {} } })));
  act(() => panel?.onOpenFile(skillFile, undefined, personal));
  act(() => panel?.onOpenFile(skillFile, undefined, shared));

  expect(panel?.tab).toEqual(fileTab(skillFile.path));
  expect(panel?.files.map((file) => file.reads)).toEqual([shared]);
  act(() => root.unmount());
});

test("Back to a repository file open in another tab keeps its repository read after a skill took the tab", () => {
  let panel: SidePanelControl | undefined;

  function Probe({ task }: { task: OpenTask }): null {
    panel = useSidePanel(undefined, task);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const notes = "notes.md";
  const skillFile = "changelog/SKILL.md";

  const repository = {
    place: { workspaceId: "workspace", repository: "acme/skills" },
    repository: "acme/skills",
  };

  const skill = {
    place: { workspaceId: "workspace", skillId: "skill-changelog" },
    repository: null,
  };

  act(() => root.render(createElement(Probe, { task: { id: LINKED, holds: {} } })));
  act(() => panel?.onOpenFile({ path: notes }, undefined, repository));
  act(() => panel?.onBrowseFile(notes, skillFile, false));
  act(() => panel?.onOpenFile({ path: notes }, undefined, repository));
  act(() => panel?.onOpenFile({ path: skillFile }, undefined, skill));
  act(() => panel?.onFileHistory(skillFile, FILE_HISTORY_STEP.BACK));

  expect(panel?.tab).toEqual(fileTab(notes));
  expect(panel?.files.find((file) => file.path === notes)?.reads).toEqual(repository);
  act(() => root.unmount());
});

test("A stored panel naming a tab kind this build does not know, and a task it cannot read, keeps everything else", () => {
  const pin = { task: LINKED, tab: "plan", label: "Plan", at: 1 };
  const panelKept = { open: true, width: OTHER_WIDTH };

  window.localStorage.setItem(
    SHARED_KEY,
    JSON.stringify({
      open: true,
      tabs: ["plan", UNKNOWN_KIND, "comments", "inbox"],
      width: OTHER_WIDTH,
      tasks: {
        [LINKED]: {
          opened: ["comments", UNKNOWN_KIND],
          closed: [UNKNOWN_KIND, "inbox"],
          panel: panelKept,
        },
        [BEFORE]: UNKNOWN_KIND,
        [NEXT]: { opened: [], closed: ["plan"] },
      },
      pins: [pin],
    }),
  );

  function Probe(): null {
    useSidePanel(undefined, { id: LINKED, holds: {} });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Probe)));

  const written = JSON.parse(window.localStorage.getItem(SHARED_KEY) ?? "{}");

  expect(written).toMatchObject({
    tabs: ["plan", "comments", "inbox"],
    width: OTHER_WIDTH,
    tasks: {
      [LINKED]: { opened: ["comments"], closed: ["inbox"], panel: panelKept },
      [NEXT]: { opened: [], closed: ["plan"] },
    },
    pins: [pin],
  });
  expect(written.tasks).not.toHaveProperty(BEFORE);
  act(() => root.unmount());
});
