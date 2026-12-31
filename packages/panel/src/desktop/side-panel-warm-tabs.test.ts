// @vitest-environment jsdom

import "../testing/match-media.js";
import { CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  type ChangesStripTab,
  changesTab,
  inboxThreadTab,
  STRIP_TAB_KIND,
  type TranscriptStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { createStore } from "@tanstack/react-store";
import { Effect, Predicate } from "effect";
import { act, type ComponentProps, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DiffViewModule } from "../diff-view/contract.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { landedBundles, onSideBundles } from "../testing/side-bundles.js";
import { agentsControl, tasksControl } from "../testing/tasks-control.js";
import { SIDE_PANEL_HOST, SidePanel, useSidePanelDrawing } from "./side-panel.js";

const WORKSPACE_ID = "workspace-acme";
const REPOSITORY = "acme/web";
const MANAGER_ID = "manager-release";
const AGENTS = agentsControl();
const NOTHING = () => undefined;

const VIEWS: ComponentProps<typeof SidePanel>["views"] = {
  held: { agents: new Map(), workers: new Map() },
  standings: new Map(),
  onAgentHeld: NOTHING,
  onWorkerHeld: NOTHING,
  onWorkerStatus: NOTHING,
  draftTalk: createStore(undefined),
};

type Doors = Pick<ComponentProps<typeof SidePanel>, "host" | "transcript" | "inboxThread">;

const FILES_SHOWN = new Map([
  [
    REPOSITORY,
    new Map([1, 2, 3, 4].map((number) => [number, { view: PULL_REQUEST_VIEW.FILES }] as const)),
  ],
]);

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  fakeActPort({});
  handState({});
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function drawnPanel(doors: Doors, wrap = (panel: React.JSX.Element) => panel) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const { sidePanel } = tasksControl();

  function Panel({ strip, tab }: { strip: readonly SidePanelTab[]; tab: SidePanelTab }) {
    const changes = strip.filter(
      (each): each is ChangesStripTab =>
        !Predicate.isString(each) && each.kind === STRIP_TAB_KIND.CHANGES,
    );

    const panel = {
      ...sidePanel,
      open: true,
      strip,
      tab,
      changes,
      pullRequestViews: FILES_SHOWN,
    };

    return createElement(SidePanel, {
      ...useSidePanelDrawing(panel),
      panel,
      workspaceId: WORKSPACE_ID,
      agents: AGENTS,
      views: VIEWS,
      shown: true,
      focused: true,
      onOpenTarget: NOTHING,
      ...doors,
    });
  }

  return async (strip: readonly SidePanelTab[], tab: SidePanelTab) => {
    act(() => root?.render(withQueryClient(wrap(createElement(Panel, { strip, tab })))));
    await settle();
  };
}

function countedBodies() {
  const mounted: string[] = [];
  const unmounted: string[] = [];

  function Body({ id, shown }: { id: string; shown: boolean }): React.JSX.Element {
    useEffect(() => {
      mounted.push(id);

      return () => {
        unmounted.push(id);
      };
    }, [id]);

    return createElement("textarea", { "data-body": id, "data-shown": String(shown) });
  }

  return {
    mounted,
    unmounted,
    draw: (id: string, shown: boolean) => createElement(Body, { key: id, id, shown }),
    held: () =>
      [...document.querySelectorAll<HTMLElement>("[data-body]")].map((each) => each.dataset.body),
    reachable: () =>
      [...document.querySelectorAll<HTMLElement>("[data-body]")].flatMap((each) =>
        each.closest("[data-kept-hidden][aria-hidden='true']") === null
          ? [[each.dataset.body, each.dataset.shown]]
          : [],
      ),
  };
}

function transcriptTab(transcript: string): TranscriptStripTab {
  return { kind: STRIP_TAB_KIND.TRANSCRIPT, transcript };
}

const TASK_HOST = {
  kind: SIDE_PANEL_HOST.TASK,
  taskId: "task-invites",
  repository: REPOSITORY,
  unread: [],
  openAgents: [],
  shownAgent: undefined,
  banner: undefined,
  activity: undefined,
} as const;

type Draw = ReturnType<typeof countedBodies>["draw"];

const KINDS: readonly {
  readonly kind: string;
  readonly tab: (id: string) => SidePanelTab;
  readonly doors: (draw: Draw) => Doors;
}[] = [
  {
    kind: STRIP_TAB_KIND.TRANSCRIPT,
    tab: transcriptTab,
    doors: (draw) => ({ host: TASK_HOST, transcript: draw }),
  },
  {
    kind: STRIP_TAB_KIND.THREAD,
    tab: (id) => threadTab(id, MANAGER_ID),
    doors: (draw) => ({
      host: {
        kind: SIDE_PANEL_HOST.AGENT,
        agentId: MANAGER_ID,
        repository: null,
        phone: undefined,
        thread: (tab, shown) => draw(tab.thread, shown),
      },
    }),
  },
  {
    kind: STRIP_TAB_KIND.INBOX_THREAD,
    tab: (id) => inboxThreadTab(id, MANAGER_ID),
    doors: (draw) => ({
      host: { kind: SIDE_PANEL_HOST.INBOX, phone: undefined },
      inboxThread: (tab, shown) => draw(tab.inboxThread, shown),
    }),
  },
];

test.each(KINDS)(
  "$kind tabs stay mounted and out of reach across switches, and the least recently shown is let go at the cap",
  async ({ tab, doors }) => {
    const bodies = countedBodies();
    const show = drawnPanel(doors(bodies.draw));
    const strip = ["one", "two", "three", "four"].map(tab);
    const [one, two, three, four] = strip;

    if (!one || !two || !three || !four) throw new Error("Four tabs are open.");

    await show(strip, one);
    const first = document.querySelector<HTMLTextAreaElement>("[data-body='one']");

    if (first !== null) first.value = "half a reply";

    await show(strip, two);
    expect(bodies.reachable()).toEqual([["two", "true"]]);
    expect(first?.dataset.shown).toBe("false");

    await show(strip, one);
    expect(document.querySelector("[data-body='one']")).toBe(first);
    expect(first?.value).toBe("half a reply");
    expect(bodies.reachable()).toEqual([["one", "true"]]);
    expect(bodies.mounted).toEqual(["one", "two"]);
    expect(bodies.unmounted).toEqual([]);

    await show(strip, three);
    await show(strip, four);
    expect(bodies.unmounted).toEqual(["two"]);
    expect(bodies.held()).toEqual(["one", "three", "four"]);

    await show([three, four], four);
    expect(bodies.unmounted).toEqual(["two", "one"]);
  },
);

function changesOf(number: number) {
  return {
    rows: {
      pullRequest: {
        repository: REPOSITORY,
        url: `https://github.com/${REPOSITORY}/pull/${number}`,
        headSha: "a".repeat(40),
        files: [
          {
            path: `src/seats-${number}.ts`,
            previousPath: null,
            status: CHANGED_FILE_STATUS.MODIFIED,
            additions: 1,
            deletions: 1,
            patch: "@@ -4 +4 @@\n-four\n+4",
            omitted: null,
          },
        ],
        truncated: false,
      },
    },
  };
}

test("pull request tabs keep their mounted diffs across switches, and unmount them at the cap", async () => {
  const mounted: string[] = [];
  const unmounted: string[] = [];

  const refuse = () => {
    throw new Error("The files list draws no single diff.");
  };

  const diffView: DiffViewModule = {
    mount: refuse,
    mountFile: refuse,
    mountList: (element, { files, renderHeader }) => {
      const path = files[0]?.path ?? "";
      mounted.push(path);
      element.append(...files.map((file) => renderHeader(file.path)));

      return {
        update: NOTHING,
        reveal: NOTHING,
        revealLine: NOTHING,
        revealLines: NOTHING,
        unmount: () => {
          unmounted.push(path);
          element.replaceChildren();
        },
      };
    },
  };

  const numbers = [1, 2, 3, 4];

  handState(
    {},
    {
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: {
        [WORKSPACE_ID]: {
          [REPOSITORY]: Object.fromEntries(
            numbers.map((number) => [String(number), changesOf(number)]),
          ),
        },
      },
    },
  );

  const bundles = await Effect.runPromise(
    landedBundles({ diffView: () => Promise.resolve(diffView) }),
  );

  const show = drawnPanel({ host: TASK_HOST }, (panel) => onSideBundles(bundles, panel));
  const strip = numbers.map((number) => changesTab({ repository: REPOSITORY, number }));
  const pathOf = (number: number) => `src/seats-${number}.ts`;

  const showing = async (number: number) => {
    const tab = strip[number - 1];

    if (tab === undefined) throw new Error("The pull request is open.");
    await show(strip, tab);
    await vi.waitFor(() => expect(mounted).toContain(pathOf(number)));
  };

  for (const number of [1, 2, 1, 2, 1]) await showing(number);
  expect(mounted).toEqual([1, 2].map(pathOf));
  expect(unmounted).toEqual([]);

  await showing(3);
  await showing(4);
  expect(mounted).toEqual(numbers.map(pathOf));
  expect(unmounted).toEqual([pathOf(2)]);
});
