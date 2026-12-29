import type { LinkPlatform } from "@repo/features/link-open";
import { TERMINAL_PORT_CHANNEL } from "@repo/features/live-port-channels";
import { BUILD_TOO_OLD_WORDS } from "@repo/features/words";
import type { HostPage, PageTells, StoredItem } from "@repo/host/web-host";
import { FILES_KEY } from "@repo/host/web-store";
import type { AppPlatform } from "@repo/panel/app-platform";
import type { RouterHistory } from "@tanstack/react-router";
import { Effect, type Scope } from "effect";
import { type ConnectTabs, connectTabs, tabBrowser } from "./connect-tab";
import { type PageLeave, tabLeave } from "./page-leave";
import { failedChunkAnswer, PART_DID_NOT_LOAD, PRELOAD_ERROR, staleBuildTab } from "./stale-build";
import {
  askTabNotifications,
  onTabShownChanged,
  tabNotificationsStatus,
  type WebNoticeDoors,
  webNoticeDoors,
} from "./web-notices";
import {
  captureWebEvent,
  copyPng,
  copyRichText,
  copyText,
  downloadText,
  openTab,
  webPlatform,
} from "./web-platform";

const SIGN_IN_LEFT_KEY = "app.host.signInLeft";

function keepSignInLeft(): void {
  try {
    window.sessionStorage.setItem(SIGN_IN_LEFT_KEY, "1");
  } catch {}
}

function takeSignInLeft(): boolean {
  try {
    const left = window.sessionStorage.getItem(SIGN_IN_LEFT_KEY) !== null;
    window.sessionStorage.removeItem(SIGN_IN_LEFT_KEY);

    return left;
  } catch {
    return false;
  }
}

export interface HostTold extends Omit<PageTells, "filesChanged"> {
  readonly storedElsewhere: (item: StoredItem) => void;
}

export interface TabPageOptions {
  readonly history: RouterHistory;
  readonly storage: Storage;
  readonly tells: HostTold;
  readonly linkPlatform?: LinkPlatform | undefined;
}

export interface TabPage {
  readonly page: HostPage;
  readonly platform: AppPlatform;
  readonly actPortClient: ConnectTabs["portClient"];
  readonly notifyReady: () => void;
}

const stopped = (listen: () => () => void): Effect.Effect<void, never, Scope.Scope> =>
  Effect.asVoid(Effect.acquireRelease(Effect.sync(listen), (stop) => Effect.sync(stop)));

function listening(
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  events: readonly string[],
  heard: (event: Event) => void,
) {
  return stopped(() => {
    for (const event of events) target.addEventListener(event, heard);

    return () => {
      for (const event of events) target.removeEventListener(event, heard);
    };
  });
}

const told = Effect.fnUntraced(function* (tells: HostTold, storage: Storage) {
  const online = () => tells.online(navigator.onLine);
  const fullScreen = () => tells.fullScreen(document.fullscreenElement !== null);

  online();
  fullScreen();
  yield* listening(window, ["online", "offline"], online);
  yield* listening(document, ["fullscreenchange"], fullScreen);
  yield* listening(window, ["focus"], () => tells.revisited());
  yield* listening(window, ["storage"], (event) => {
    if (!(event instanceof StorageEvent) || event.storageArea !== storage) return;

    if (event.key === FILES_KEY || event.key === null) {
      tells.storedElsewhere([FILES_KEY, storage.getItem(FILES_KEY)]);
    }
  });
  yield* stopped(() => {
    let first = true;

    return onTabShownChanged((shown) => {
      tells.shown(shown);

      if (shown) tells.notifications(tabNotificationsStatus());

      if (shown && !first) tells.revisited();
      first = false;
    });
  });
});

function tabHostPage(
  { history, tells }: TabPageOptions,
  leaves: PageLeave,
  tabs: ConnectTabs,
  doors: WebNoticeDoors,
): HostPage {
  const askUpdate = failedChunkAnswer(staleBuildTab(leaves, BUILD_TOO_OLD_WORDS));

  return {
    currentAddress: () => history.location.href,
    leaveFor: (url, signingIn) =>
      leaves.leave(() => {
        if (signingIn) keepSignInLeft();
        location.assign(url);
      }),
    takeSignInLeft,
    open: tabs.open,
    openMail: (url) => location.assign(url),
    reload: () => location.reload(),
    askUpdate: () => Effect.runSync(askUpdate()),
    focus: () => window.focus(),
    notice: ({ id, title, body }) =>
      doors.post({ title, body, onClick: () => tells.noticeClicked(id) }),
    badge: doors.badge,
    chime: doors.chime,
    count: captureWebEvent,
    attachTerminal: (ticket, port) =>
      window.postMessage({ channel: TERMINAL_PORT_CHANNEL, ticket }, location.origin, [port]),
    copyText,
    copyImage: (png) => copyPng(Promise.resolve(png)),
    copyRich: ({ html, text, png }) =>
      copyRichText({ html, text, png: png === undefined ? undefined : Promise.resolve(png) }),
    saveFile: downloadText,
  };
}

export const tabPage = Effect.fnUntraced(function* (
  options: TabPageOptions,
): Effect.fn.Return<TabPage, never, Scope.Scope> {
  const { history, tells, storage, linkPlatform } = options;
  const leaves = tabLeave();
  const tabs = connectTabs(tabBrowser(openTab, leaves.leave, history));

  const doors = yield* Effect.acquireRelease(Effect.sync(webNoticeDoors), (standing) =>
    Effect.sync(() => standing.close()),
  );

  const askForNotifications = () => {
    void askTabNotifications().then(tells.notifications, () =>
      tells.notifications(tabNotificationsStatus()),
    );
  };

  yield* stopped(tabs.listen);
  yield* told(tells, storage);

  const askReload = failedChunkAnswer(staleBuildTab(leaves, PART_DID_NOT_LOAD));
  yield* listening(window, [PRELOAD_ERROR], () => Effect.runSync(askReload()));

  return {
    page: tabHostPage(options, leaves, tabs, doors),
    platform: webPlatform(
      {
        recordSurfaceEvent: tells.surfaceEvent,
        unsavedWork: leaves.unsavedWork,
        unsavedDescriptionWords: leaves.unsavedDescriptionWords,
        askForNotifications,
      },
      linkPlatform,
    ),
    actPortClient: tabs.portClient,
    notifyReady: () => {
      requestAnimationFrame(() => {
        setTimeout(tells.drawn, 0);
      });
    },
  };
});
