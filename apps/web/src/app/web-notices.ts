import { FEED_BADGE, type FeedBadge } from "@repo/features/inbox-feed-model";
import type { AgentNoticeDoorsSurface } from "@repo/host/agent-notices";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { playCompletionSound } from "@repo/ui/completion-sound";

const INSTALLED_DISPLAY = "(display-mode: standalone)";

const TITLE_MARKS = /^(?:● )?(?:\((?:\d+|•)\) )?/u;

const SHARING_MARK = "● ";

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

const titleMarks = { sharing: "", count: "" };

let titleWatch: MutationObserver | undefined;

function applyTitleMarks(): void {
  const next = `${titleMarks.sharing}${titleMarks.count}${document.title.replace(TITLE_MARKS, "")}`;

  if (document.title !== next) document.title = next;
}

function markTitle(): void {
  applyTitleMarks();
  const marked = titleMarks.sharing !== "" || titleMarks.count !== "";

  if (!marked) {
    titleWatch?.disconnect();
    titleWatch = undefined;

    return;
  }

  if (titleWatch !== undefined) return;
  titleWatch = new MutationObserver(applyTitleMarks);
  titleWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
}

export function markTabSharing(sharing: boolean): void {
  titleMarks.sharing = sharing ? SHARING_MARK : "";
  markTitle();
}

function titleBadge(): BadgeDoor {
  return {
    set: (badge) => {
      titleMarks.count = titleMark(badge);
      markTitle();
    },
    close: () => {
      titleMarks.count = "";
      markTitle();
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
    chime: playCompletionSound,
    close: badge.close,
  };
}
