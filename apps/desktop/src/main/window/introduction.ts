import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { MarkTarget } from "@repo/ui/daybreak";
import { BrowserWindow, nativeTheme, screen } from "electron";
import { INTRODUCTION } from "../../introduction";
import type { DesktopConfig } from "../services/desktop-config";
import { hardenedWebPreferences, refuseForeignNavigation } from "./hardened-window";

export const MAIN_WINDOW_FILE = "main-window.json";

export function takeFirstLaunch(
  config: Pick<DesktopConfig, "platform" | "stateRoot" | "runMode" | "report">,
  status: AccountSnapshot["status"],
  quiet: boolean,
): boolean {
  if (config.platform !== "darwin" || !config.runMode.requiresAccount) return false;

  const marker = path.join(config.stateRoot, "first-launch");

  if (fs.existsSync(marker) || fs.existsSync(path.join(config.stateRoot, MAIN_WINDOW_FILE)))
    return false;

  try {
    fs.writeFileSync(marker, "");
  } catch {
    config.report("Could not save the first launch.");

    return false;
  }

  return !quiet && status === ACCOUNT_STATUS.SIGNED_OUT;
}

export function introduce(panel: BrowserWindow, config: DesktopConfig): BrowserWindow {
  const bounds = panel.getContentBounds();
  const display = screen.getDisplayMatching(bounds).bounds;
  const solid = nativeTheme.prefersReducedTransparency;
  const file = path.join(config.resourceDirectory, "renderer", "introduction.html");

  const overlay = new BrowserWindow({
    ...display,
    show: false,
    type: "panel",
    frame: false,
    transparent: !solid,
    ...(solid ? { backgroundColor: "#060608" } : { vibrancy: "hud", visualEffectState: "active" }),
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: true,
    acceptFirstMouse: true,
    skipTaskbar: true,
    hiddenInMissionControl: true,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    webPreferences: hardenedWebPreferences({
      preloadPath: path.join(config.resourceDirectory, "introduction-preload.js"),
      runMode: config.runMode,
    }),
  });

  overlay.excludedFromShownWindowsMenu = true;
  overlay.setAlwaysOnTop(true, "screen-saver");
  refuseForeignNavigation(overlay, pathToFileURL(file).href);

  const close = () => {
    if (!overlay.isDestroyed()) overlay.destroy();
  };

  const page = panel.webContents;

  const ready = (_event: Electron.IpcMainEvent, target: MarkTarget | null) => {
    if (!target) return close();
    const zoom = page.getZoomFactor();
    const origin = overlay.getContentBounds();
    overlay.webContents.send(INTRODUCTION.TARGET, {
      x: bounds.x - origin.x + target.x * zoom,
      y: bounds.y - origin.y + target.y * zoom,
      size: target.size * zoom,
      ink: target.ink,
    } satisfies MarkTarget);
    overlay.show();
  };

  overlay.webContents.ipc.on(INTRODUCTION.FADE, (_event, opacity: number) => {
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1 || panel.isDestroyed()) return;

    if (!solid) {
      panel.setOpacity(1 - opacity);
      overlay.setOpacity(opacity);
    }

    if (!panel.isVisible()) panel.showInactive();
  });
  page.once("render-process-gone", close);
  page.once("did-start-loading", close);
  panel.once("closed", close);
  overlay.once("closed", () => {
    panel.off("closed", close);

    if (page.isDestroyed()) return;
    panel.setOpacity(1);
    page.off("render-process-gone", close);
    page.off("did-start-loading", close);
    page.ipc.off(INTRODUCTION.TARGET, ready);
    page.send(INTRODUCTION.PREPARE, false);
  });
  overlay.webContents.once("render-process-gone", close);
  overlay.webContents.once("preload-error", close);
  void overlay
    .loadFile(file)
    .then(() => {
      if (overlay.isDestroyed()) return;
      page.ipc.once(INTRODUCTION.TARGET, ready);
      page.send(INTRODUCTION.PREPARE, true);
    })
    .catch(close);

  return overlay;
}
