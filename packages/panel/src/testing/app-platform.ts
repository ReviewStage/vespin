import { pageFrameUrl } from "@repo/features/page-frame";
import { ACT_KIND } from "@repo/host/acts";
import { pressAct } from "../act.js";
import type { AppPlatform } from "../app-platform.js";
import { installAppPlatform } from "../app-platform.js";

export const QUIET_PANEL: Pick<
  AppPlatform,
  | "onMenuCommand"
  | "onSwipeCommand"
  | "recordSurfaceEvent"
  | "assetBase"
  | "adminDashboard"
  | "pageFrameUrl"
> = {
  onMenuCommand: () => () => undefined,
  onSwipeCommand: () => () => undefined,
  recordSurfaceEvent: () => undefined,
  assetBase: () => new URL(".", document.baseURI).href,
  adminDashboard: () => ({ open: () => undefined }),
  pageFrameUrl,
};

export const DESKTOP_LINKS: Pick<AppPlatform, "openGitHub" | "openWeb"> = {
  openGitHub: (url) => pressAct(ACT_KIND.GITHUB_OPEN, { url }),
  openWeb: (url) => pressAct(ACT_KIND.WEB_OPEN, { url }),
};

export function copyingInto(copied: string[]): Pick<AppPlatform, "copyText" | "copyRich"> {
  return {
    copyText: (words) => {
      copied.push(words);

      return Promise.resolve();
    },
    copyRich: ({ text }) => {
      copied.push(text);

      return Promise.resolve();
    },
  };
}

export function fakeAppPlatform(calls: Partial<AppPlatform>): () => void {
  // SAFETY: a test's window makes only the calls its test answers, and any other is undefined and throws where it is made.
  return installAppPlatform(calls as AppPlatform);
}
