import { pageFrameUrl } from "@repo/features/page-frame";
import { ACT_KIND } from "@repo/host/acts";
import { DROPPED_FILES_GLOBAL, type DroppedFiles } from "@repo/host/dropped-files";
import { askAct, pressAct, tellAct } from "@repo/panel/act";
import { appBridge } from "@repo/panel/app-bridge";
import type { AppPlatform } from "@repo/panel/app-platform";
import { openBrowserLiveOverPort } from "@repo/panel/browser-live-port";
import type { FirstLaunchAsk } from "@repo/panel/first-launch-gate";
import { isFirstLaunchLook, PROFILE } from "@repo/ui";
import { applySessionReplay } from "./session-replay";

declare const FIRST_LAUNCH_REPLAY: string | undefined;

function replayWord(): string {
  try {
    return FIRST_LAUNCH_REPLAY ?? "";
  } catch {
    return "";
  }
}

function firstLaunch(): FirstLaunchAsk {
  const word = replayWord();

  return {
    profile: PROFILE.DESKTOP,
    replay: word !== "",
    look: isFirstLaunchLook(word) ? word : undefined,
  };
}

const unsaved = { page: false, descriptionWords: false };

const tellUnsavedWork = (): void =>
  tellAct(ACT_KIND.WINDOW_UNSAVED_WORK, { holding: unsaved.page || unsaved.descriptionWords });

function droppedFiles(): DroppedFiles | undefined {
  const preloadWindow: Window & { readonly [DROPPED_FILES_GLOBAL]?: DroppedFiles } = window;

  return preloadWindow[DROPPED_FILES_GLOBAL];
}

async function readDroppedFile(file: File): Promise<File | undefined> {
  const bytes = await droppedFiles()?.read(file);

  if (bytes === undefined) return undefined;

  return new File([new Uint8Array(bytes)], file.name, {
    type: file.type,
    lastModified: file.lastModified,
  });
}

export const DESKTOP_PLATFORM: AppPlatform = {
  copyText: (words) => askAct(ACT_KIND.WINDOW_COPY_TEXT, { words }),
  copyImage: (png) => png.then((drawn) => askAct(ACT_KIND.WINDOW_COPY_IMAGE, { png: drawn })),
  copyRich: ({ html, text, png }) =>
    png === undefined
      ? askAct(ACT_KIND.WINDOW_COPY_RICH, { html, text })
      : png.then((drawn) => askAct(ACT_KIND.WINDOW_COPY_RICH, { html, text, png: drawn })),
  saveFile: ({ name, text }) => askAct(ACT_KIND.WINDOW_SAVE_FILE, { name, text }),
  focusPanel: () => tellAct(ACT_KIND.WINDOW_FOCUS_PANEL),
  menuOffers: (commands) => tellAct(ACT_KIND.WINDOW_MENU_OFFERS, { commands }),
  handoff: (activity) => tellAct(ACT_KIND.WINDOW_HANDOFF, { activity }),
  voiceCall: (call) => tellAct(ACT_KIND.WINDOW_VOICE_CALL, { call }),
  pageFrameUrl,
  assetBase: () => new URL(".", document.baseURI).href,
  onMenuCommand: (listener) => appBridge().onMenuCommand(listener),
  onSwipeCommand: (listener) => appBridge().onSwipeCommand(listener),
  recordSurfaceEvent: (name, properties) => appBridge().recordSurfaceEvent(name, properties),
  openGitHub: (url) => pressAct(ACT_KIND.GITHUB_OPEN, { url }),
  openWeb: (url) => pressAct(ACT_KIND.WEB_OPEN, { url }),
  adminDashboard: () => ({ open: () => pressAct(ACT_KIND.ADMIN_OPEN) }),
  openBrowserLive: openBrowserLiveOverPort,
  applySessionReplay,
  readDroppedFile,
  firstLaunch,
  unsavedWork: (ask) => {
    unsaved.page = ask !== undefined;
    tellUnsavedWork();
  },
  unsavedDescriptionWords: (descriptionWords) => {
    unsaved.descriptionWords = descriptionWords;
    tellUnsavedWork();
  },
};
