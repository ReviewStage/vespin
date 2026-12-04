import type { RunMode } from "@repo/host";
import { BrowserWindow, type Rectangle, type WebContents } from "electron";
import { hardenedWebPreferences, refuseForeignNavigation } from "./hardened-window";

const CRASHES_REVIVED = 3;
const REVIVE_AFTER_MS = 1000;

export interface PermissionCoachOptions {
  runMode: RunMode;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererUrl: string;
}

export class PermissionCoachWindow {
  readonly #options: PermissionCoachOptions;
  #window: BrowserWindow | undefined;
  #ready = false;
  #wanted: Rectangle | undefined;
  #crashes = 0;
  #reviving: ReturnType<typeof setTimeout> | undefined;

  constructor(options: PermissionCoachOptions) {
    this.#options = options;
  }

  showOver(bounds: Rectangle): void {
    this.#wanted = bounds;
    const window = this.current() ?? this.#open(bounds);
    window.setBounds(bounds, false);

    if (this.#ready && !window.isVisible()) window.showInactive();
  }

  hide(): void {
    this.#settle();
    this.current()?.hide();
  }

  current(): BrowserWindow | undefined {
    return this.#window !== undefined && !this.#window.isDestroyed() ? this.#window : undefined;
  }

  owns(webContents: WebContents): boolean {
    return this.current()?.webContents === webContents;
  }

  close(): void {
    this.#settle();
    this.#drop();
  }

  #settle(): void {
    clearTimeout(this.#reviving);
    this.#reviving = undefined;
    this.#wanted = undefined;
    this.#crashes = 0;
  }

  #drop(): void {
    const window = this.#window;
    this.#window = undefined;
    this.#ready = false;

    if (window && !window.isDestroyed()) window.destroy();
  }

  #revive(): void {
    this.#reviving = undefined;

    if (this.#wanted !== undefined) this.showOver(this.#wanted);
  }

  #open(bounds: Rectangle): BrowserWindow {
    const window = new BrowserWindow({
      title: "",
      show: false,
      ...bounds,
      type: "panel",
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      enableLargerThanScreen: true,
      alwaysOnTop: true,
      webPreferences: hardenedWebPreferences({
        preloadPath: this.#options.preloadPath,
        runMode: this.#options.runMode,
      }),
    });

    this.#window = window;
    window.setIgnoreMouseEvents(true);
    window.setAlwaysOnTop(true, "floating", 1);
    window.excludedFromShownWindowsMenu = true;
    refuseForeignNavigation(window, this.#options.rendererUrl);
    window.once("ready-to-show", () => {
      if (window !== this.#window) return;
      this.#ready = true;

      if (this.#wanted !== undefined) window.showInactive();
    });
    window.webContents.on("render-process-gone", () => {
      if (window !== this.#window) return;
      this.#drop();
      this.#crashes += 1;

      if (this.#wanted === undefined || this.#crashes > CRASHES_REVIVED) {
        this.#settle();

        return;
      }

      this.#reviving = setTimeout(() => this.#revive(), REVIVE_AFTER_MS);
    });
    void window.loadFile(this.#options.rendererHtmlPath);

    return window;
  }
}
