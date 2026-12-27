import { FEED_BADGE, type FeedBadge } from "@repo/features/inbox-feed-model";
import type { AgentNoticeDoorsSurface } from "@repo/host/agent-notices";
import { linkClientNotices } from "@repo/host/client";
import { playCompletionSound } from "@repo/panel/completion-sound";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";

const INSTALLED_DISPLAY = "(display-mode: standalone)";

const TITLE_COUNT = /^\((?:\d+|•)\) /u;

const NO_BADGE: FeedBadge = { kind: FEED_BADGE.NONE };

function titleMark(badge: FeedBadge): string {
  switch (badge.kind) {
    case FEED_BADGE.COUNT:
      return `(${badge.count}) `;
    case FEED_BADGE.DOT:
      return "(•) ";
    default:
      return "";
  }
}

interface BadgeDoor {
  readonly set: (badge: FeedBadge) => void;
  readonly close: () => void;
}

export interface WebNoticeDoors extends AgentNoticeDoorsSurface {
  close: () => void;
}

function titleBadge(): BadgeDoor {
  let mark = "";
  let watch: MutationObserver | undefined;

  const apply = () => {
    const next = `${mark}${document.title.replace(TITLE_COUNT, "")}`;

    if (document.title !== next) document.title = next;
  };

  return {
    set: (badge) => {
      mark = titleMark(badge);
      apply();

      if (watch !== undefined || mark === "") return;
      watch = new MutationObserver(apply);
      watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    },
    close: () => {
      watch?.disconnect();
      watch = undefined;
      mark = "";
      apply();
    },
  };
}

function appBadge(badge: FeedBadge): Promise<void> {
  switch (badge.kind) {
    case FEED_BADGE.COUNT:
      return navigator.setAppBadge(badge.count);
    case FEED_BADGE.DOT:
      return navigator.setAppBadge();
    default:
      return navigator.clearAppBadge();
  }
}

function runsInstalled(): boolean {
  return "matchMedia" in window && window.matchMedia(INSTALLED_DISPLAY).matches;
}

function badgeDoor(): BadgeDoor {
  if ("setAppBadge" in navigator && runsInstalled()) {
    const set = (badge: FeedBadge) => {
      appBadge(badge).catch(() => undefined);
    };

    return { set, close: () => set(NO_BADGE) };
  }

  return titleBadge();
}

export function onTabShownChanged(listener: (shown: boolean) => void): () => void {
  const said = () => listener(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", said);
  said();

  return () => document.removeEventListener("visibilitychange", said);
}

function offersNotifications(): boolean {
  return "Notification" in window;
}

export function tabNotificationsStatus(): NotificationsStatus {
  if (!offersNotifications()) return NOTIFICATIONS_STATUS.OFF;

  switch (Notification.permission) {
    case "granted":
      return NOTIFICATIONS_STATUS.ON;
    case "denied":
      return NOTIFICATIONS_STATUS.OFF;
    default:
      return NOTIFICATIONS_STATUS.UNKNOWN;
  }
}

export async function askTabNotifications(): Promise<NotificationsStatus> {
  if (!offersNotifications() || Notification.permission !== "default") {
    return tabNotificationsStatus();
  }

  await Notification.requestPermission();

  return tabNotificationsStatus();
}

const postNotice: AgentNoticeDoorsSurface["post"] = (notice) => {
  if (tabNotificationsStatus() !== NOTIFICATIONS_STATUS.ON) return;
  const posted = new Notification(notice.title, { body: notice.body, silent: true });
  posted.addEventListener("click", () => {
    posted.close();
    window.focus();
    notice.onClick();
  });
};

export function webNoticeDoors(): WebNoticeDoors {
  const badge = badgeDoor();

  return {
    post: postNotice,
    badge: badge.set,
    waitingCount: () => undefined,
    chime: playCompletionSound,
    close: badge.close,
  };
}

type TabNoticesDependencies = Omit<
  Parameters<typeof linkClientNotices>[0],
  "onPanelFocusChanged" | "remindsLater"
>;

export function linkTabNotices(dependencies: TabNoticesDependencies) {
  return linkClientNotices({
    ...dependencies,
    onPanelFocusChanged: onTabShownChanged,
    remindsLater: true,
  });
}
