import type { AppCommand } from "@repo/settings/shortcuts";
import { app, BrowserWindow, type WebContents } from "electron";
import type { MenuBarChange } from "../app-menu";

/**
 * menu-offers.ts -- which commands each panel offers the menu bar, as it tells them, and the focused panel's drawn.
 *
 * A panel tells the commands its controls offer whenever they change
 * (`ACT_KIND.WINDOW_MENU_OFFERS`). The menu bar answers the focused window,
 * so it is drawn from the focused panel's, and again whenever the focus moves
 * between windows; while no panel is focused, or the focused one has told
 * nothing yet, it dims nothing, so no item stands dimmed that a click would
 * still run.
 *
 * Note that a focus lost is settled a turn later rather than drawn at once,
 * because a focus moving between two windows blurs the one before it focuses
 * the other, and a focus lost to another app leaves a menu bar no one sees
 * or presses: drawing the blur would build the whole menu twice for every
 * such move, on the thread the host's writes run on. Settled, it is drawn
 * only while the app stays active with no panel focused, and the app coming
 * forward settles it again, for an app that comes forward with no window.
 */

/** The panels' offers, and the menu bar drawn from the focused one's. */
export interface MenuOffers {
  /** Keeps what `sender` offers now, drawing it where `sender` is the focused panel. */
  tell: (sender: WebContents, commands: readonly AppCommand[]) => void;
  /** Draws the menu bar from the panel focused now where a panel took the focus, or settles it a turn later where one lost it or the app came forward. */
  focusMoved: (focused: boolean) => void;
}

/** The focused window's page, if a window is focused. */
function focusedPage(): WebContents | undefined {
  return BrowserWindow.getFocusedWindow()?.webContents;
}

/** Whether the app is the one in front, whose menu bar stands; on a platform with no app-wide menu bar, always. */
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
