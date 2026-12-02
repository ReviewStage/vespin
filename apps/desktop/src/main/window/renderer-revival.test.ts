/** renderer-revival.test.ts -- a panel window is shown on its page's first frame, and a renderer that dies is stood back up after a pause, a bounded number of times before a load succeeds. */
import { EventEmitter } from "node:events";
import type { RunMode } from "@repo/host";
import type { BaseWindow, MessageBoxOptions, WebContents } from "electron";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PanelManager, type PanelSystem } from "./panel-manager";
import { STAND_IN_DISPLAY } from "./stand-in-display";

/**
 * What a window does once its renderer dies or its page fails to load: the
 * panel loads its page again after a pause, and past the bound with no load
 * finished between, it asks whether to reload once more.
 *
 * Note that Electron's doors are stood in for, because they are the
 * operating system's (its windows, its renderers, its sheets) and answer
 * nothing outside an Electron process, and that the pause is waited out on a
 * fake timer, since it is a plain `setTimeout`.
 */

const windows: FakeBrowserWindow[] = [];

type Sheets = { answers: number[]; shownOn: (BaseWindow | MessageBoxOptions)[] };

/** The answers the next sheets give, by button, and the windows each was shown on. */
const sheets: Sheets = { answers: [], shownOn: [] };

/** Whether a quit asked for tears the launch down, or a live call holds it; and whether it was asked. */
const quit = { goes: true, asked: false, tearingDown: false };

class FakeWebContents extends EventEmitter {
  setBackgroundThrottling(): void {}
  setWindowOpenHandler(): void {}
  send(): void {}
}

class FakeBrowserWindow extends EventEmitter {
  readonly webContents = new FakeWebContents();
  /** How many times a page was loaded into the window. */
  loads = 0;
  shown = false;
  destroyed = false;
  constructor() {
    super();
    windows.push(this);
  }
  isDestroyed = () => this.destroyed;
  loadFile = () => {
    this.loads += 1;

    return Promise.resolve();
  };
  show = () => {
    this.shown = true;
  };
  showInactive = () => {
    this.shown = true;
  };
  destroy = () => {
    this.destroyed = true;
  };
}

/**
 * Electron's window class, stood in for by the fake above. Note that it is
 * held as unknown, because the fake answers only the part of a
 * `BrowserWindow` the panel calls, which no type short of Electron's own names.
 */
const STAND_IN_WINDOW: unknown = FakeBrowserWindow;

/** Electron as the panel meets it: these windows, one display, a quit, and sheets answered from `sheets`. */
// SAFETY: the panel reaches only these members of Electron, each stood in for here.
const SYSTEM: PanelSystem = {
  BrowserWindow: STAND_IN_WINDOW as PanelSystem["BrowserWindow"],
  app: {
    focus: () => undefined,
    quit: () => {
      quit.asked = true;

      if (quit.goes) quit.tearingDown = true;
    },
  },
  dialog: {
    showMessageBox: (window: BaseWindow | MessageBoxOptions) => {
      sheets.shownOn.push(window);

      return Promise.resolve({ response: sheets.answers.shift() ?? 0, checkboxChecked: false });
    },
  },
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

/** Longer than the pause before a revival. */
const PAST_THE_PAUSE_MS = 5_000;

/** The panel's one window, its first page drawn, and every reason its renderer was reported gone. */
function drawnPanel() {
  const gone: string[] = [];

  const panels = new PanelManager({
    system: SYSTEM,
    runMode: RUN_MODE,
    preloadPath: "preload.js",
    rendererHtmlPath: "index.html",
    rendererUrl: "file:///index.html",
    zoomFactor: () => 1,
    placementPath: undefined,
    closing: () => quit.tearingDown,
    onRendererGone: (reason) => gone.push(reason),
  });

  panels.reconcile();
  const [window] = windows;

  if (window === undefined) throw new Error("The panel opened no window.");
  window.webContents.emit("did-finish-load");

  return { window, gone, panels };
}

/** The renderer behind `window` crashes. */
function crash(window: FakeBrowserWindow): void {
  window.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 1 });
}

beforeEach(() => {
  vi.useFakeTimers();
  windows.length = 0;
  sheets.answers.length = 0;
  sheets.shownOn.length = 0;
  Object.assign(quit, { goes: true, asked: false, tearingDown: false });
});

afterEach(() => {
  vi.useRealTimers();
});

test("a panel window stands hidden over its loaded, empty page and is shown once its page draws its first frame", () => {
  const { window, panels } = drawnPanel();
  window.emit("ready-to-show");
  expect(window.shown).toBe(false);

  const page: unknown = window.webContents;
  // SAFETY: the panel reads only which window's page is asking, which the stand-in's identity answers.
  panels.drawn(page as WebContents);
  expect(window.shown).toBe(true);
});

test.each([
  { case: "says nothing of its first frame", fails: () => undefined, waited: 3_000 },
  { case: "loses its renderer before it draws", fails: crash, waited: 0 },
])("a panel window whose page $case is shown anyway, $waited ms on", ({ fails, waited }) => {
  const { window } = drawnPanel();
  fails(window);
  vi.advanceTimersByTime(Math.max(waited - 1, 0));
  expect(window.shown).toBe(waited === 0);

  vi.advanceTimersByTime(1);
  expect(window.shown).toBe(true);
});

test("a panel window the Dock showed and the person closed before its page drew stays closed as the page draws", () => {
  const { window, panels } = drawnPanel();
  window.show();
  window.emit("show");
  window.shown = false;
  window.emit("hide");

  const page: unknown = window.webContents;
  // SAFETY: the panel reads only which window's page is asking, which the stand-in's identity answers.
  panels.drawn(page as WebContents);
  vi.advanceTimersByTime(3_000);

  expect(window.shown).toBe(false);
});

test("a panel window whose launch is quit before its page draws stays unseen while the quit tears down", () => {
  const { window } = drawnPanel();
  quit.tearingDown = true;
  vi.advanceTimersByTime(3_000);

  expect(window.shown).toBe(false);
});

test("a panel whose renderer goes loads its page again after the pause, and says why", () => {
  const { window, gone } = drawnPanel();
  expect(window.loads).toBe(1);

  crash(window);
  expect(window.loads).toBe(1);
  vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
  expect(window.loads).toBe(2);
  expect(gone).toEqual(["The panel renderer went (crashed). It is being reloaded."]);
});

test("a panel whose page fails to load loads it again, though a subframe's failure or an aborted load does not", () => {
  const { window } = drawnPanel();
  window.webContents.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", "x", false);
  window.webContents.emit("did-fail-load", {}, -3, "ERR_ABORTED", "x", true);
  vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
  expect(window.loads).toBe(1);

  window.webContents.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", "x", true);
  vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
  expect(window.loads).toBe(2);
});

test("past the bound the panel stops reloading and asks, and Reload loads it once more", async () => {
  const { window, gone } = drawnPanel();

  for (let death = 0; death < 3; death += 1) {
    crash(window);
    vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
  }

  expect(window.loads).toBe(4);
  expect(sheets.shownOn).toEqual([]);

  crash(window);
  await vi.advanceTimersByTimeAsync(PAST_THE_PAUSE_MS);
  expect(sheets.shownOn).toEqual([window]);
  expect(window.shown).toBe(true);
  expect(gone.at(-1)).toBe(
    "The panel renderer went (crashed). It stopped reloading, so the developer was asked.",
  );
  // Reload was answered: the page loads at once, and the count starts over.
  expect(window.loads).toBe(5);

  for (let death = 0; death < 3; death += 1) {
    crash(window);
    vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
  }

  expect(window.loads).toBe(8);
});

/** Crashes the panel's renderer past the bound and lets the sheet answer `answer`. */
async function crashPastTheBound(window: FakeBrowserWindow, answer: number) {
  sheets.answers.push(answer);

  for (let death = 0; death < 4; death += 1) {
    crash(window);
    await vi.advanceTimersByTimeAsync(PAST_THE_PAUSE_MS);
  }
}

test("Quit Vespin quits, and loads nothing more", async () => {
  const { window } = drawnPanel();
  await crashPastTheBound(window, 1);
  expect(quit.asked).toBe(true);
  expect(window.loads).toBe(4);
});

test("Quit Vespin held by a live call that is kept loads the panel once more rather than leaving it blank", async () => {
  quit.goes = false;
  const { window } = drawnPanel();
  await crashPastTheBound(window, 1);
  expect(quit.asked).toBe(true);
  expect(window.loads).toBe(5);
});

test("a load that finishes between deaths starts the count over", () => {
  const { window } = drawnPanel();

  for (let death = 0; death < 5; death += 1) {
    crash(window);
    vi.advanceTimersByTime(PAST_THE_PAUSE_MS);
    window.webContents.emit("did-finish-load");
  }

  expect(window.loads).toBe(6);
  expect(sheets.shownOn).toEqual([]);
});
