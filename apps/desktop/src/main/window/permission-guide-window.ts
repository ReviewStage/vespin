import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RunMode } from "@repo/host";
import {
  GUIDED_PERMISSION_PANE,
  type GuidedPermission,
  MAC_PERMISSION,
  MAC_PERMISSION_SYMBOL,
  type MacPermission,
} from "@repo/settings/mac-permissions";
import { BrowserWindow, type NativeImage, screen, type WebContents } from "electron";
import type { PermissionGuideHelper, SettingsWindow } from "../native/permission-guide-helper";
import { hardenedWebPreferences, refuseForeignNavigation } from "./hardened-window";
import { guidePosition } from "./permission-guide-placement";

const PERMISSION_GUIDE_SIZE = { width: 400, height: 470 } as const;

const SETTINGS_GONE_MS = 1500;
const SETTINGS_AWAITED_MS = 10_000;
const SYMBOL_EDGE = 20;
const APP_ICON_EDGE = 128;
const DRAG_ICON_EDGE = 64;

export interface PermissionArt {
  readonly appIcon: string;
  readonly symbols: Record<MacPermission, string>;
}

export interface PermissionGuideOptions {
  runMode: RunMode;
  preloadPath: string;
  rendererHtmlPath: string;
  rendererUrl: string;
  helper: PermissionGuideHelper;
  bundlePath: string;
  appIcon: () => NativeImage;
  openExternal: (url: string) => Promise<void>;
}

export class PermissionGuideWindow {
  readonly #options: PermissionGuideOptions;
  #window: BrowserWindow | undefined;
  #ready = false;
  #seenSettings = false;
  #placed: SettingsWindow | undefined;
  #closing: ReturnType<typeof setTimeout> | undefined;
  #art: Promise<PermissionArt> | undefined;

  constructor(options: PermissionGuideOptions) {
    this.#options = options;
  }

  async open(permission: GuidedPermission): Promise<void> {
    await this.#options.openExternal(GUIDED_PERMISSION_PANE[permission]);

    if (this.current() !== undefined) return;
    this.#seenSettings = false;
    this.#placed = undefined;
    this.#open();
    this.#closeAfter(SETTINGS_AWAITED_MS);
    this.#options.helper.watch((window) => this.#settingsMoved(window));
  }

  art(): Promise<PermissionArt> {
    this.#art ??= this.#drawArt();

    return this.#art;
  }

  drag(sender: WebContents): boolean {
    if (!this.owns(sender)) return false;
    const icon = this.#options.appIcon().resize({ width: DRAG_ICON_EDGE, height: DRAG_ICON_EDGE });
    sender.startDrag({ file: this.#options.bundlePath, icon });

    return true;
  }

  current(): BrowserWindow | undefined {
    return this.#window !== undefined && !this.#window.isDestroyed() ? this.#window : undefined;
  }

  owns(webContents: WebContents): boolean {
    return this.current()?.webContents === webContents;
  }

  close(): void {
    clearTimeout(this.#closing);
    this.#closing = undefined;
    this.#options.helper.unwatch();
    const window = this.#window;
    this.#window = undefined;
    this.#ready = false;

    if (window && !window.isDestroyed()) window.destroy();
  }

  async #drawArt(): Promise<PermissionArt> {
    const permissions = Object.values(MAC_PERMISSION);
    const names = permissions.map((permission) => MAC_PERMISSION_SYMBOL[permission]);
    const drawn = await this.#options.helper.symbols(SYMBOL_EDGE, names);
    const appIcon = this.#options.appIcon().resize({ width: APP_ICON_EDGE, height: APP_ICON_EDGE });

    // SAFETY: the entries hold one key for every MAC_PERMISSION, which is the record's whole key set.
    const symbols = Object.fromEntries(
      permissions.map((permission) => {
        const png = drawn[MAC_PERMISSION_SYMBOL[permission]];

        return [permission, png === undefined ? "" : `data:image/png;base64,${png}`];
      }),
    ) as Record<MacPermission, string>;

    return { appIcon: appIcon.isEmpty() ? "" : appIcon.toDataURL(), symbols };
  }

  #closeAfter(ms: number): void {
    clearTimeout(this.#closing);
    this.#closing = setTimeout(() => this.close(), ms);
  }

  #settingsMoved(settings: SettingsWindow | null): void {
    const window = this.current();

    if (window === undefined) return;

    if (settings === null) {
      if (this.#seenSettings) this.#closeAfter(SETTINGS_GONE_MS);
      window.hide();

      return;
    }

    this.#seenSettings = true;
    clearTimeout(this.#closing);
    this.#closing = undefined;

    if (!settings.front) {
      window.hide();

      return;
    }

    this.#place(window, settings);
  }

  #place(window: BrowserWindow, settings: SettingsWindow): void {
    const workArea = screen.getDisplayMatching(settings).workArea;
    const { x, y } = guidePosition(settings, PERMISSION_GUIDE_SIZE, workArea);
    this.#placed = settings;
    window.setPosition(x, y, false);

    if (this.#ready && !window.isVisible()) window.showInactive();
  }

  #open(): BrowserWindow {
    const window = new BrowserWindow({
      title: `Allow ${PRODUCT_NAME}`,
      show: false,
      ...PERMISSION_GUIDE_SIZE,
      type: "panel",
      frame: false,
      transparent: true,
      vibrancy: "hud",
      visualEffectState: "active",
      roundedCorners: true,
      hasShadow: true,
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
    window.setAlwaysOnTop(true, "floating");
    window.excludedFromShownWindowsMenu = true;
    refuseForeignNavigation(window, this.#options.rendererUrl);
    window.once("ready-to-show", () => {
      if (window !== this.#window) return;
      this.#ready = true;

      if (this.#placed?.front === true) this.#place(window, this.#placed);
    });
    window.webContents.on("render-process-gone", () => {
      if (window === this.#window) this.close();
    });
    void window.loadFile(this.#options.rendererHtmlPath);

    return window;
  }
}
