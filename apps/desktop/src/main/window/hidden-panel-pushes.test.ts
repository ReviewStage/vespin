import { EventEmitter } from "node:events";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { RunMode } from "@repo/host";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { initialAppState } from "@repo/host/client";
import { PUSH, type PushEvent } from "@repo/host/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { PanelManager, type PanelSystem } from "./panel-manager";
import { STAND_IN_DISPLAY } from "./stand-in-display";
import { windowPushes } from "./window-pushes";

const LINK = { workspace: "workspace-1", place: { kind: LINK_DESTINATION.TASK, taskId: "task-1" } };

const windows: FakeBrowserWindow[] = [];

class FakeWebContents extends EventEmitter {
  setBackgroundThrottling(): void {}
  setWindowOpenHandler(): void {}
  send(): void {}
}

class FakeBrowserWindow extends EventEmitter {
  readonly webContents = new FakeWebContents();
  constructor() {
    super();
    windows.push(this);
  }
  isDestroyed = () => false;
  loadFile = () => Promise.resolve();
}

const STAND_IN_WINDOW: unknown = FakeBrowserWindow;

// SAFETY: the panel reaches only these members of Electron, each stood in for here.
const SYSTEM: PanelSystem = {
  BrowserWindow: STAND_IN_WINDOW as PanelSystem["BrowserWindow"],
  app: {
    focus: () => expect.unreachable("no pushed document focuses the app"),
    quit: () => expect.unreachable("no pushed document quits the app"),
  },
  dialog: { showMessageBox: () => expect.unreachable("no pushed document asks a sheet") },
  screen: {
    getPrimaryDisplay: () => STAND_IN_DISPLAY,
    getAllDisplays: () => [STAND_IN_DISPLAY],
  },
};

const RUN_MODE: RunMode = {
  requiresAccount: false,
  observesProviders: false,
  animates: false,
  takesFocus: false,
  sendsNetwork: false,
};

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: RUN_MODE,
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

const stops: AbortController[] = [];

function documentAt(version: number): AppStateSnapshot {
  return {
    ...initialAppState(RUN, true, []),
    version,
    agents: { unseen: [`agent-${version}`] },
    window: { fullScreen: false },
  };
}

function shownPanel() {
  const panels = new PanelManager({
    system: SYSTEM,
    runMode: RUN_MODE,
    preloadPath: "preload.js",
    rendererHtmlPath: "index.html",
    rendererUrl: "file:///index.html",
    zoomFactor: () => 1,
    placementPath: undefined,
    closing: () => false,
  });

  panels.reconcile();
  const [window] = windows;
  expect(window).toBeDefined();
  const [page] = panels.senders();

  if (page === undefined) throw new Error("the panel's window has no page");

  window?.emit("show");
  const stop = new AbortController();
  stops.push(stop);

  return { panels, window, stream: windowPushes.stream(page, stop.signal), page };
}

async function nextHeard(stream: AsyncIteratorObject<PushEvent>) {
  let heard: number | string | undefined;

  const read = stream.next().then(
    (result) => {
      if (result.done) return;
      heard =
        result.value.push === PUSH.APP_STATE ? result.value.payload.version : result.value.push;
    },
    () => undefined,
  );

  await new Promise((resolve) => setImmediate(resolve));

  return { heard: () => heard, read };
}

beforeEach(() => {
  windows.length = 0;
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop.abort();
});

test("three documents pushed while the panel is hidden are one delivery, the third, as it shows", async () => {
  const { window, stream, page } = shownPanel();
  window?.emit("hide");

  for (const version of [1, 2, 3]) windowPushes.pushState(page, documentAt(version), { tasks: [] });

  const pending = await nextHeard(stream);
  expect(pending.heard()).toBeUndefined();

  window?.emit("show");
  await pending.read;
  expect(pending.heard()).toBe(3);
  windowPushes.push(page, PUSH.SHOW_LINK, LINK);
  expect((await nextHeard(stream)).heard()).toBe(PUSH.SHOW_LINK);
});

test("a minimized panel is held until it is restored", async () => {
  const { window, stream, page } = shownPanel();
  window?.emit("minimize");
  windowPushes.pushState(page, documentAt(1), { tasks: [] });
  const pending = await nextHeard(stream);
  expect(pending.heard()).toBeUndefined();

  window?.emit("restore");
  await pending.read;
  expect(pending.heard()).toBe(1);
});

test("a document pushed while the panel is in view is delivered as before", async () => {
  const { window, stream, page } = shownPanel();
  window?.emit("hide");
  window?.emit("show");
  windowPushes.pushState(page, documentAt(1), { tasks: [] });

  expect((await nextHeard(stream)).heard()).toBe(1);
});

test("an event reaches a hidden panel, behind the document held before it", async () => {
  const { window, stream, page } = shownPanel();
  window?.emit("hide");
  windowPushes.pushState(page, documentAt(1), { tasks: [] });
  windowPushes.push(page, PUSH.SHOW_LINK, LINK);

  expect((await nextHeard(stream)).heard()).toBe(1);
  expect((await nextHeard(stream)).heard()).toBe(PUSH.SHOW_LINK);
});
