import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { runModeFor } from "@repo/host";
import { temporaryDirectory } from "@repo/wire/testing";
import type * as Sentry from "@sentry/electron/main";
import { Effect } from "effect";
import { expect, type TestContext, test, vi } from "vitest";
import { takeFirstLaunch } from "./introduction";
import { PanelManager, type PanelManagerOptions, type PanelSystem } from "./panel-manager";
import { CHILD_PROCESS_REPORTING, rendererGoneReporter, SDK_RENDERER_GONE } from "./renderer-gone";
import { AppProcesses, sampleWindowMemory } from "./renderer-health";

function launch(stateRoot: string, fixture = false) {
  return {
    stateRoot,
    platform: "darwin",
    runMode: runModeFor({ capture: false, fixture }),
    report: () => undefined,
  } as const;
}

test("only the first live signed-out launch plays, even after a skip", async (t) => {
  const root = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(root, true), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(true);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});

test("signing out after an upgrade or a signed-in launch never plays the introduction", async (t) => {
  const existing = await temporaryDirectory(t);
  fs.writeFileSync(path.join(existing, "main-window.json"), "{}");
  expect(takeFirstLaunch(launch(existing), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);

  const restored = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(restored), ACCOUNT_STATUS.SIGNED_IN, false)).toBe(false);
  expect(takeFirstLaunch(launch(restored), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});

test("a quiet launch never brings the panel forward or defers the introduction to next time", async (t) => {
  const root = await temporaryDirectory(t);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, true)).toBe(false);
  expect(takeFirstLaunch(launch(root), ACCOUNT_STATUS.SIGNED_OUT, false)).toBe(false);
});

function electronWindows(t: TestContext) {
  vi.useFakeTimers();
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  const display = { id: 1, workArea: { x: 0, y: 0, width: 1440, height: 900 } };

  const visible = new Set<Window>();
  const fullScreen = new Set<Window>();
  const zooms: number[] = [];

  class Window extends EventEmitter {
    constructor(options: Electron.BrowserWindowConstructorOptions) {
      super();

      if (options.show) visible.add(this);
    }
    webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler(
        _handler: Parameters<Electron.WebContents["setWindowOpenHandler"]>[0],
      ) {},
      setZoomFactor(factor: number) {
        zooms.push(factor);
      },
    });
    isDestroyed() {
      return false;
    }
    isVisible() {
      return visible.has(this);
    }
    isFullScreen() {
      return fullScreen.has(this);
    }
    isMaximized() {
      return false;
    }
    getBounds() {
      return { x: 0, y: 0, width: 800, height: 600 };
    }
    getNormalBounds() {
      return this.getBounds();
    }
    setFullScreen(_flag: boolean) {
      fullScreen.add(this);
    }
    async loadFile(_path: string) {}
    focus() {}
    show() {
      visible.add(this);
      this.emit("show");
    }
    hide() {
      visible.delete(this);
      this.emit("hide");
    }
  }

  const BrowserWindow: new (options: Electron.BrowserWindowConstructorOptions) => Window = Window;

  // SAFETY: this launch uses only the window and display operations supplied here.
  const system = {
    BrowserWindow,
    dialog: {},
    app: { focus() {} },
    screen: { getPrimaryDisplay: () => display, getAllDisplays: () => [display] },
  } as PanelSystem;

  const panelsWith = (
    options: Pick<PanelManagerOptions, "introduce" | "placementPath"> &
      Partial<Pick<PanelManagerOptions, "zoomFactor" | "reportRendererGone">>,
  ) =>
    new PanelManager({
      system,
      runMode: runModeFor({ capture: false, fixture: false }),
      preloadPath: "preload.js",
      rendererHtmlPath: "index.html",
      rendererUrl: "file:///index.html",
      zoomFactor: () => 1,
      closing: () => false,
      ...options,
    });

  return { system, panelsWith, zooms };
}

test("a late first draw plays the introduction even after the window was shown", (t) => {
  const { system, panelsWith } = electronWindows(t);
  const overlay = new system.BrowserWindow({});

  const panels = panelsWith({
    placementPath: undefined,
    introduce: () => {
      overlay.show();

      return overlay;
    },
  });

  panels.reconcile();
  const panel = panels.primaryPanel();

  if (!panel) throw new Error("Missing panel");
  vi.advanceTimersByTime(4000);
  expect(panel.isVisible()).toBe(true);
  expect(overlay.isVisible()).toBe(false);
  panels.drawn(panel.webContents);
  expect(overlay.isVisible()).toBe(true);
  expect(panel.isVisible()).toBe(false);
  overlay.hide();
  overlay.emit("closed");
  expect(panel.isVisible()).toBe(true);
  panels.drawn(panel.webContents);
  expect(overlay.isVisible()).toBe(false);
});

test("a window opened before the host stands stays hidden until its settings are known", async (t) => {
  const root = await temporaryDirectory(t);
  const placementPath = path.join(root, "main-window.json");
  const bounds = { x: 0, y: 0, width: 800, height: 600 };
  fs.writeFileSync(placementPath, JSON.stringify({ bounds, zoomed: false, fullScreen: true }));
  const { panelsWith } = electronWindows(t);
  const panels = panelsWith({ placementPath });
  panels.open();
  const panel = panels.primaryPanel();

  if (!panel) throw new Error("Missing panel");
  vi.advanceTimersByTime(4000);
  panel.webContents.emit("render-process-gone", {}, { reason: "crashed" });
  panels.focusExpanded();
  expect(panel.isVisible()).toBe(false);
  expect(panel.isFullScreen()).toBe(false);
  panel.emit("close", { preventDefault() {} });
  expect(JSON.parse(fs.readFileSync(placementPath, "utf8")).fullScreen).toBe(true);
  panels.reconcile();
  expect(panels.windows()).toEqual([panel]);
  expect(panel.isFullScreen()).toBe(true);
  expect(panel.isVisible()).toBe(false);
  panels.drawn(panel.webContents);
  expect(panel.isVisible()).toBe(true);
});

test("a page that commits after the settings are known takes their zoom", (t) => {
  const { panelsWith, zooms } = electronWindows(t);
  let zoom = 1;
  const panels = panelsWith({ placementPath: undefined, zoomFactor: () => zoom });
  panels.open();
  zoom = 1.5;
  panels.reconcile();
  panels.primaryPanel()?.webContents.emit("did-navigate");
  expect(zooms).toEqual([1.5]);
});

test("a page drawn before the settings are known plays the introduction once they are", (t) => {
  const { system, panelsWith } = electronWindows(t);
  const overlay = new system.BrowserWindow({});

  const panels = panelsWith({
    placementPath: undefined,
    introduce: () => {
      overlay.show();

      return overlay;
    },
  });

  panels.open();
  const panel = panels.primaryPanel();

  if (!panel) throw new Error("Missing panel");
  panels.drawn(panel.webContents);
  expect(overlay.isVisible()).toBe(false);
  panels.reconcile();
  expect(overlay.isVisible()).toBe(true);
  overlay.emit("closed");
  expect(panel.isVisible()).toBe(true);
});

test("a renderer's death is reported once, with its last memory and its revivals", (t) => {
  const { panelsWith } = electronWindows(t);
  const events: Sentry.Event[] = [];

  const panels = panelsWith({
    placementPath: undefined,
    reportRendererGone: rendererGoneReporter((event) => events.push(event)),
  });

  panels.open();
  const panel = panels.primaryPanel();

  if (!panel) throw new Error("Missing panel");

  const page = Object.assign(panel.webContents, {
    getOSProcessId: () => 7,
    getURL: () => "file:///index.html",
  });

  const sampling = Effect.runFork(
    sampleWindowMemory(() => undefined).pipe(
      Effect.provideService(AppProcesses, {
        metrics: () => [{ pid: 7, type: "Tab", memory: { workingSetSize: 2 }, cpu: {} }],
        windows: () => [
          {
            isDestroyed: () => false,
            isFocused: () => false,
            isVisible: () => false,
            isMinimized: () => false,
            webContents: page,
          },
        ],
        heapUsedBytes: () => 0,
      }),
    ),
  );

  t.onTestFinished(() => sampling.interruptUnsafe());

  const die = (reason: string, exitCode: number) => {
    page.emit("render-process-gone", {}, { reason, exitCode });
    vi.advanceTimersByTime(1_000);
  };

  die("oom", 5);
  die("killed", 9);
  die("clean-exit", 0);

  const died = (reason: string, renderer_gone: Record<string, number | null>) => ({
    level: "error",
    message: `The panel window's renderer went (${reason})`,
    fingerprint: ["renderer-gone", "panel", reason],
    tags: { "window.kind": "panel", "exit.reason": reason },
    contexts: { renderer_gone },
  });

  expect(events).toEqual([
    died("oom", { exit_code: 5, working_set_bytes: 2048, revival_count: 0 }),
    died("killed", { exit_code: 9, working_set_bytes: null, revival_count: 1 }),
  ]);
  expect("'renderer' process exited with 'oom'").toMatch(SDK_RENDERER_GONE);
  expect("'Utility' process exited with 'oom'").not.toMatch(SDK_RENDERER_GONE);
});

test("a utility process out of memory is an event, and one we stopped is only a log", () => {
  expect(CHILD_PROCESS_REPORTING.events).toContain("oom");
  expect(CHILD_PROCESS_REPORTING.events).not.toContain("killed");
  expect(CHILD_PROCESS_REPORTING.logs).toBe(true);
});
