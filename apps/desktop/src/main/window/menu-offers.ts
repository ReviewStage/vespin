import type { AppCommand } from "@repo/settings/shortcuts";
import { app, BrowserWindow, type WebContents } from "electron";
import type { MenuBarChange } from "../app-menu";

export interface MenuOffers {
  tell: (sender: WebContents, commands: readonly AppCommand[]) => void;
  focusMoved: (focused: boolean) => void;
}

function focusedPage(): WebContents | undefined {
  return BrowserWindow.getFocusedWindow()?.webContents;
}

function appActive(): boolean {
  return process.platform !== "darwin" || app.isActive();
}

export function menuOffers(show: (change: MenuBarChange) => void): MenuOffers {
  const held = new Map<WebContents, readonly AppCommand[]>();
  let settling = false;

  const draw = () => {
    for (const sender of held.keys()) if (sender.isDestroyed()) held.delete(sender);
    const focused = focusedPage();
    show({ offered: focused === undefined ? undefined : held.get(focused) });
  };

  return {
    tell: (sender, commands) => {
      held.set(sender, commands);

      if (focusedPage() === sender) show({ offered: commands });
    },
    focusMoved: (focused) => {
      if (focused) return draw();

      if (settling) return;
      settling = true;

      setImmediate(() => {
        settling = false;

        if (appActive()) draw();
      });
    },
  };
}
