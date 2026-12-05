import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RunMode } from "@repo/host";
import {
  GUIDED_PERMISSION_PANE,
  type GuidedPermission,
  MAC_PERMISSION,
  MAC_PERMISSION_SYMBOL,
  type MacPermission,
  type PermissionCoach,
} from "@repo/settings/mac-permissions";
import {
  guideIconRect,
  guidePosition,
  rectWithin,
  settingsListPane,
} from "@repo/settings/permission-guide-placement";
import {
  BrowserWindow,
  type NativeImage,
  type Rectangle,
  screen,
  type WebContents,
} from "electron";
import type { PermissionGuideHelper, SettingsWindow } from "../native/permission-guide-helper";
import { hardenedWebPreferences, refuseForeignNavigation } from "./hardened-window";

const GUIDE_WIDTH = 400;
const GUIDE_HEIGHTS = { first: 560, least: 320, most: 860 } as const;

const SETTINGS_GONE_MS = 1500;
const SETTINGS_AWAITED_MS = 10_000;
const SYMBOL_EDGE = 20;
const APP_ICON_EDGE = 128;
const DRAG_ICON_EDGE = 64;
const SETTLED_MS = 300;
const LIST_HINT_DEPTH = 0.25;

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
  onCoach: (coach: PermissionCoach | null, over: Rectangle | undefined) => void;
}

function sameFrame(one: SettingsWindow, other: SettingsWindow): boolean {
  return (
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}

function centerOf(rect: { x: number; y: number; width: number; height: number }) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export class PermissionGuideWindow {
  readonly #options: PermissionGuideOptions;
  #window: BrowserWindow | undefined;
  #ready = false;
  #seenSettings = false;
  #pinned = false;
  #permission: GuidedPermission | undefined;
  #placed: SettingsWindow | undefined;
  #closing: ReturnType<typeof setTimeout> | undefined;
  #art: Promise<PermissionArt> | undefined;
  #dragging = false;
  #hinted = false;
  #hinting = false;
  #hintedAt = "";
  #settling: ReturnType<typeof setTimeout> | undefined;
  #unwatch: (() => void) | undefined;
  #releases = 0;
  #releasesAtDrag = 0;
  #last: SettingsWindow | null = null;
  #onList = true;

  constructor(options: PermissionGuideOptions) {
    this.#options = options;
  }

  async open(permission: GuidedPermission): Promise<void> {
    await this.#options.openExternal(GUIDED_PERMISSION_PANE[permission]);
    this.#permission = permission;
    this.#onList = true;
    this.#pinned = false;

    if (this.current() !== undefined) {
      if (this.#last !== null) this.#settingsMoved(this.#last);

      return;
    }

    this.#seenSettings = false;
    this.#placed = undefined;
    this.#dragging = false;
    this.#hinted = false;
    this.#open();
    this.#closeAfter(SETTINGS_AWAITED_MS);
    this.#unwatch = this.#options.helper.watch((watched) => {
      this.#releases = watched.releases;
      this.#settingsMoved(watched.settings, watched.running);
    });
  }

  fit(sender: WebContents, height: number): boolean {
    const window = this.current();

    if (window === undefined || !this.owns(sender)) return false;
    const fitted = Math.round(Math.min(Math.max(height, GUIDE_HEIGHTS.least), GUIDE_HEIGHTS.most));
    const [width = GUIDE_WIDTH, now = 0] = window.getSize();

    if (now !== fitted) window.setSize(width, fitted, false);

    if (this.#last !== null && !this.#pinned) this.#place(window, this.#last);

    return true;
  }

  paneOpened(permission: GuidedPermission): void {
    this.#permission = permission;
    this.#onList = true;
    this.#settleThenCoach();
  }

  paneLeft(): void {
    this.#onList = false;
    this.#quiet();
  }

  art(): Promise<PermissionArt> {
    this.#art ??= this.#drawArt();

    return this.#art;
  }

  drag(sender: WebContents): boolean {
    if (!this.owns(sender)) return false;
    const icon = this.#options.appIcon().resize({ width: DRAG_ICON_EDGE, height: DRAG_ICON_EDGE });
    sender.startDrag({ file: this.#options.bundlePath, icon });
    this.#dragging = true;
    this.#hinted = true;
    this.#releasesAtDrag = this.#releases;

    if (this.#placed !== undefined) this.#coach(this.#placed);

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
    clearTimeout(this.#settling);
    this.#closing = undefined;
    this.#settling = undefined;
    this.#quiet();
    this.#unwatch?.();
    this.#unwatch = undefined;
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

  #quiet(): void {
    this.#options.onCoach(null, undefined);

    if (!this.#hinting) return;
    this.#hinting = false;
    this.#hintedAt = "";
    this.#options.helper.unhint();
  }

  #settingsMoved(settings: SettingsWindow | null, running = true): void {
    const window = this.current();
    this.#last = settings;

    if (window === undefined) return;

    if (this.#dragging && (this.#releases > this.#releasesAtDrag || settings?.pressed === false)) {
      this.#dragging = false;
    }

    if (settings === null) {
      if (this.#seenSettings && !running) this.#closeAfter(SETTINGS_GONE_MS);
      window.hide();
      this.#quiet();

      return;
    }

    this.#seenSettings = true;
    clearTimeout(this.#closing);
    this.#closing = undefined;
    const moved = this.#placed === undefined || !sameFrame(this.#placed, settings);
    this.#place(window, settings);

    if (!moved || this.#dragging) {
      this.#coach(settings);

      return;
    }

    this.#quiet();
    this.#settleThenCoach();
  }

  #settleThenCoach(): void {
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => {
      if (this.#last !== null) this.#coach(this.#last);
    }, SETTLED_MS);
  }

  #list(settings: SettingsWindow) {
    return settings.list ?? settingsListPane(settings, this.#permission);
  }

  #coach(settings: SettingsWindow): void {
    const window = this.current();

    if (window === undefined || !window.isVisible() || !this.#onList) return;
    const display = screen.getDisplayMatching(settings).bounds;
    const list = this.#list(settings);

    if (this.#dragging) {
      this.#options.onCoach({ dim: true, spotlight: rectWithin(list, display) }, display);
    } else {
      this.#options.onCoach(null, undefined);
    }

    this.#hint(window, list);
  }

  #hint(
    window: BrowserWindow,
    list: { x: number; y: number; width: number; height: number },
  ): void {
    if (this.#dragging || this.#hinted) {
      if (this.#hinting) this.#options.helper.unhint();
      this.#hinting = false;
      this.#hintedAt = "";

      return;
    }

    const [guideX = 0, guideY = 0] = window.getPosition();
    const from = centerOf(guideIconRect({ x: guideX, y: guideY }, GUIDE_WIDTH));
    const to = { x: list.x + list.width / 2, y: list.y + list.height * LIST_HINT_DEPTH };
    const at = [from.x, from.y, to.x, to.y].map((value) => Math.round(value)).join(" ");

    if (this.#hinting && at === this.#hintedAt) return;
    this.#hinting = true;
    this.#hintedAt = at;
    this.#options.helper.hint(from, to, this.#options.bundlePath);
  }

  #place(window: BrowserWindow, settings: SettingsWindow): void {
    this.#placed = settings;

    if (!this.#pinned) {
      const workArea = screen.getDisplayMatching(settings).workArea;
      const [width = GUIDE_WIDTH, height = GUIDE_HEIGHTS.first] = window.getSize();
      const { x, y } = guidePosition(settings, { width, height }, workArea);
      window.setPosition(x, y, false);
    }

    if (this.#ready && !window.isVisible()) window.showInactive();
  }

  #open(): BrowserWindow {
    const window = new BrowserWindow({
      title: `Allow ${PRODUCT_NAME}`,
      show: false,
      width: GUIDE_WIDTH,
      height: GUIDE_HEIGHTS.first,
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

      if (this.#last !== null) {
        this.#place(window, this.#last);
        this.#coach(this.#last);
      }
    });
    window.on("will-move", () => {
      this.#pinned = true;
      this.#quiet();
    });
    window.on("moved", () => {
      if (this.#placed !== undefined) this.#settleThenCoach();
    });
    window.webContents.on("render-process-gone", () => {
      if (window === this.#window) this.close();
    });
    void window.loadFile(this.#options.rendererHtmlPath);

    return window;
  }
}
