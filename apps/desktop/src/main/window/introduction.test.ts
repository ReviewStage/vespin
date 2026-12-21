import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { runModeFor } from "@repo/host";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, test, vi } from "vitest";
import { takeFirstLaunch } from "./introduction";
import { PanelManager, type PanelSystem } from "./panel-manager";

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

test("a late first draw plays the introduction even after the window was shown", (t) => {
  vi.useFakeTimers();
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  const display = { id: 1, workArea: { x: 0, y: 0, width: 1440, height: 900 } };

  const visible = new Set<Window>();

  class Window extends EventEmitter {
    constructor(options: Electron.BrowserWindowConstructorOptions) {
      super();

      if (options.show) visible.add(this);
    }
    webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler(
        _handler: Parameters<Electron.WebContents["setWindowOpenHandler"]>[0],
      ) {},
    });
    isDestroyed() {
      return false;
    }
    isVisible() {
      return visible.has(this);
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

  const overlay = new system.BrowserWindow({});

  const panels = new PanelManager({
    system,
    runMode: runModeFor({ capture: false, fixture: false }),
    preloadPath: "preload.js",
    rendererHtmlPath: "index.html",
    rendererUrl: "file:///index.html",
    zoomFactor: () => 1,
    placementPath: undefined,
    closing: () => false,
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
