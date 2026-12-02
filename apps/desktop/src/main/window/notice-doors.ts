import { FEED_BADGE } from "@repo/features/inbox-feed-model";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type AgentNoticeDoorsSurface, NOTICE_KIND } from "@repo/host/agent-notices";
import { PUSH } from "@repo/host/contract";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { app, type Event as ElectronEvent, Notification } from "electron";
import type { PanelManager } from "./panel-manager";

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
}): AgentNoticeDoorsSurface {
  const { onAnswered, panels, report, system = { app, Notification } } = dependencies;
  const standing = new Set<PostedNotification>();

  const post: AgentNoticeDoorsSurface["post"] = (notice) => {
    if (!system.Notification.isSupported()) return;
    const silent = notice.subject.kind !== NOTICE_KIND.MACHINE_COMMAND_ASK;
    const posted = new system.Notification({ title: notice.title, body: notice.body, silent });
    const release = () => standing.delete(posted);
    standing.add(posted);
    posted.on("click", () => {
      release();
      notice.onClick();
    });
    posted.on("close", release);
    posted.on("show", () => onAnswered(NOTIFICATIONS_STATUS.ON));
    posted.on("failed", (_event, error) => {
      release();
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
