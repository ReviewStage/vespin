import fs from "node:fs";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RunMode } from "@repo/host";
import { Option, Schema } from "effect";
import { BrowserWindow, screen, type WebContents } from "electron";
import {
  CALL_WINDOW_BOUNDS,
  type CallWindowPoint,
  type CallWindowSurface,
  callWindowPosition,
} from "./call-window-presence";
import { hardenedWebPreferences, refuseForeignNavigation } from "./hardened-window";

export interface CallWindowOptions {
  runMode: RunMode;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererUrl: string;
  placementPath: string;
}

const decodePlacement = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
);

function readPlacement(file: string): CallWindowPoint | undefined {
  let text: string;

  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }

  return Option.getOrUndefined(decodePlacement(text));
}

export class CallWindow implements CallWindowSurface {
  readonly #options: CallWindowOptions;
  #window: BrowserWindow | undefined;
  #ready = false;
  #wanted = false;
  #closedForGood = false;
  #protected = false;

  constructor(options: CallWindowOptions) {
    this.#options = options;
  }

  show(): void {
    if (this.#closedForGood) return;
    this.#wanted = true;
    const window = this.current() ?? this.#open();

    if (this.#ready) window.showInactive();
  }

  hide(): void {
    this.#wanted = false;
    this.current()?.hide();
  }

  protect(sharing: boolean): void {
    if (sharing === this.#protected) return;
    this.#protected = sharing;
    this.current()?.setContentProtection(sharing);
  }

  #open(): BrowserWindow {
    const { x, y } = callWindowPosition({
      saved: readPlacement(this.#options.placementPath),
      workAreas: screen.getAllDisplays().map((display) => display.workArea),
      primary: screen.getPrimaryDisplay().workArea,
    });

    const window = new BrowserWindow({
      title: `${PRODUCT_NAME} call`,
      show: false,
      x,
      y,
      width: CALL_WINDOW_BOUNDS.WIDTH,
      height: CALL_WINDOW_BOUNDS.HEIGHT,
      type: "panel",
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: true,
      acceptFirstMouse: true,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      alwaysOnTop: true,
      webPreferences: hardenedWebPreferences({
        preloadPath: this.#options.preloadPath,
        runMode: this.#options.runMode,
      }),
    });

    this.#window = window;
    this.#ready = false;
    window.setContentProtection(this.#protected);
    window.setAlwaysOnTop(true, "floating");
    window.excludedFromShownWindowsMenu = true;
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    refuseForeignNavigation(window, this.#options.rendererUrl);
    window.once("ready-to-show", () => {
      if (window !== this.#window) return;
      this.#ready = true;

      if (this.#wanted) window.showInactive();
    });
    window.on("moved", () => {
      const [left, top] = window.getPosition();

      try {
        fs.writeFileSync(this.#options.placementPath, JSON.stringify({ x: left, y: top }));
      } catch {}
    });
    window.webContents.on("render-process-gone", () => {
      if (window !== this.#window) return;
      const reopen = this.#wanted && this.#ready;
      this.close();

      if (reopen) this.show();
    });
    void window.loadFile(this.#options.rendererHtmlPath);

    return window;
  }

  current(): BrowserWindow | undefined {
    return this.#window !== undefined && !this.#window.isDestroyed() ? this.#window : undefined;
  }

  owns(webContents: WebContents): boolean {
    const window = this.current();

    return window !== undefined && window.webContents === webContents;
  }

  close(): void {
    const window = this.#window;
    this.#window = undefined;
    this.#ready = false;

    if (window && !window.isDestroyed()) window.destroy();
  }

  closeForGood(): void {
    this.#closedForGood = true;
    this.close();
  }
}
