import type { HandoffActivity } from "@repo/features/ios-system-activity";
import { app, BrowserWindow, type WebContents } from "electron";

const BROWSING_WEB = "NSUserActivityTypeBrowsingWeb";

export interface Handoff {
  tell: (sender: WebContents, activity: HandoffActivity | null) => void;
  focusMoved: () => void;
}

function focusedPage(): WebContents | undefined {
  return BrowserWindow.getFocusedWindow()?.webContents;
}

function sameActivity(one: HandoffActivity | null, other: HandoffActivity | null): boolean {
  return one?.webpageUrl === other?.webpageUrl;
}

export function advertiseHandoff(activity: HandoffActivity | null): void {
  if (activity === null) {
    app.invalidateCurrentActivity();

    return;
  }

  app.setUserActivity(BROWSING_WEB, {}, activity.webpageUrl);
}

export function handoff(advertise: (activity: HandoffActivity | null) => void): Handoff {
  const held = new Map<WebContents, HandoffActivity | null>();
  let advertised: { readonly from: WebContents; readonly activity: HandoffActivity } | undefined;

  const show = (from: WebContents, activity: HandoffActivity | null) => {
    const same = sameActivity(activity, advertised?.activity ?? null);

    advertised = activity === null ? undefined : { from, activity };

    if (!same) advertise(activity);
  };

  const gone = (sender: WebContents) => {
    held.delete(sender);

    if (advertised?.from === sender) show(sender, null);
  };

  return {
    tell: (sender, activity) => {
      if (!held.has(sender)) sender.once("destroyed", () => gone(sender));
      held.set(sender, activity);

      if (focusedPage() === sender) show(sender, activity);
    },
    focusMoved: () => {
      const focused = focusedPage();

      if (focused !== undefined) show(focused, held.get(focused) ?? null);
    },
  };
}
