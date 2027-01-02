import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RunMode } from "@repo/host";
import { BrowserWindow, screen, type WebContents } from "electron";
import { CallWindowPlacement } from "./call-window-placement";
import {
  CALL_WINDOW_BOUNDS,
  type CallWindowSurface,
  callWindowPosition,
} from "./call-window-presence";
import { refuseForeignNavigation, sidePanelOptions } from "./hardened-window";
import { type ReportRendererGone, rendererGone, WINDOW_KIND } from "./renderer-gone";

export interface CallWindowOptions {
  reportRendererGone: ReportRendererGone;
  runMode: RunMode;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererUrl: string;
  placementPath: string;
}

export class CallWindow implements CallWindowSurface {
  readonly #options: CallWindowOptions;
  readonly #placement: CallWindowPlacement;
  #window: BrowserWindow | undefined;
  #ready = false;
  #wanted = false;
  #closedForGood = false;
  #protected = false;

  constructor(options: CallWindowOptions) {
    this.#options = options;
    this.#placement = new CallWindowPlacement(options.placementPath);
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
      saved: this.#placement.read(),
      workAreas: screen.getAllDisplays().map((display) => display.workArea),
      primary: screen.getPrimaryDisplay().workArea,
    });

    const window = new BrowserWindow({
      ...sidePanelOptions({
        preloadPath: this.#options.preloadPath,
        runMode: this.#options.runMode,
      }),
      title: `${PRODUCT_NAME} call`,
      x,
      y,
      width: CALL_WINDOW_BOUNDS.WIDTH,
      height: CALL_WINDOW_BOUNDS.HEIGHT,
      backgroundColor: "#00000000",
      focusable: true,
      acceptFirstMouse: true,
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
      const { x: left, y: top } = window.getBounds();
      this.#placement.keep({ x: left, y: top });
    });
    window.webContents.on("render-process-gone", (_event, details) => {
      if (window !== this.#window) return;
      this.#options.reportRendererGone(rendererGone(WINDOW_KIND.CALL, window.webContents, details));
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

  async closeForGood(): Promise<void> {
    this.#closedForGood = true;
    this.close();
    await this.#placement.saved();
  }
}
