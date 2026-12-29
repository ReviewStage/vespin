import { FEED_BADGE } from "@repo/features/inbox-feed-model";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { AgentNoticeDoorsSurface } from "@repo/host/agent-notices";
import { PUSH } from "@repo/host/contract";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { app, type Event as ElectronEvent, Notification } from "electron";
import type { PanelManager } from "./panel-manager";

interface NoticePosted {
  readonly title: string;
  readonly body: string;
  readonly onClick: () => void;
  readonly onGone: () => void;
}

export interface MainNoticeDoors extends Pick<AgentNoticeDoorsSurface, "badge" | "chime"> {
  readonly post: (notice: NoticePosted) => void;
}

interface PostedNotification {
  on(event: "click" | "close" | "show", listener: () => void): void;
  on(event: "failed", listener: (event: ElectronEvent, error: string) => void): void;
  show(): void;
}

const DOCK_DOT = "•";

interface NoticeSystem {
  readonly app: {
    setBadgeCount(count: number): void;
    readonly dock?: { setBadge(text: string): void } | undefined;
  };
  readonly Notification: {
    isSupported(): boolean;
    new (options: { title: string; body: string; silent: boolean }): PostedNotification;
  };
}

export function electronNoticeDoors(dependencies: {
  onAnswered: (status: NotificationsStatus) => void;
  panels: Pick<PanelManager, "pushToOne">;
  report: (line: string) => void;
  system?: NoticeSystem;
}): MainNoticeDoors {
  const { onAnswered, panels, report, system = { app, Notification } } = dependencies;
  const standing = new Set<PostedNotification>();

  const post: MainNoticeDoors["post"] = (notice) => {
    if (!system.Notification.isSupported()) {
      notice.onGone();

      return;
    }

    const { title, body } = notice;
    const posted = new system.Notification({ title, body, silent: true });

    const gone = () => {
      if (standing.delete(posted)) notice.onGone();
    };

    standing.add(posted);
    posted.on("click", () => {
      if (standing.delete(posted)) notice.onClick();
    });
    posted.on("close", gone);
    posted.on("show", () => onAnswered(NOTIFICATIONS_STATUS.ON));
    posted.on("failed", (_event, error) => {
      gone();
      report(`macOS did not show ${PRODUCT_NAME}'s notification: ${error}`);
      onAnswered(NOTIFICATIONS_STATUS.OFF);
    });
    posted.show();
  };

  return {
    post,
    badge: (badge) => {
      switch (badge.kind) {
        case FEED_BADGE.COUNT:
          system.app.setBadgeCount(badge.count);

          return;
        case FEED_BADGE.DOT:
          system.app.setBadgeCount(0);
          system.app.dock?.setBadge(DOCK_DOT);

          return;
        default:
          system.app.setBadgeCount(0);
          system.app.dock?.setBadge("");
      }
    },
    chime: (sound) => panels.pushToOne(PUSH.CHIME, sound),
  };
}

export function askForNotifications(): void {
  Notification.isSupported();
}
