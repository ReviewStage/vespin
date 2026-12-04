import { PRODUCT_NAME } from "@repo/features/product-name";
import type { PermissionCoach } from "@repo/settings/mac-permissions";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { Notification, type Rectangle, screen } from "electron";
import type { PermissionGuideHelper, ScreenRect } from "../native/permission-guide-helper";
import { rectWithin } from "./permission-guide-placement";

const ANSWER_AWAITED_MS = 60_000;
const BANNER_GONE_MS = 1500;
const BANNER_RING_GAP = 6;

const FIRST_NOTICE = {
  title: PRODUCT_NAME,
  body: `You'll hear from ${PRODUCT_NAME} here when an agent finishes or needs you.`,
} as const;

export interface NotificationPromptOptions {
  helper: PermissionGuideHelper;
  onCoach: (coach: PermissionCoach | null, over: Rectangle | undefined) => void;
  onAnswered: (status: NotificationsStatus) => void;
}

function ringed(banner: ScreenRect): ScreenRect {
  return {
    x: banner.x - BANNER_RING_GAP,
    y: banner.y - BANNER_RING_GAP,
    width: banner.width + 2 * BANNER_RING_GAP,
    height: banner.height + 2 * BANNER_RING_GAP,
  };
}

export class NotificationPrompt {
  readonly #options: NotificationPromptOptions;
  #unwatch: (() => void) | undefined;
  #ending: ReturnType<typeof setTimeout> | undefined;
  #bannerSeen = false;
  #notice: Notification | undefined;

  constructor(options: NotificationPromptOptions) {
    this.#options = options;
  }

  ask(): void {
    if (this.#unwatch !== undefined || !Notification.isSupported()) return;
    this.#bannerSeen = false;
    this.#options.onCoach({ dim: true }, screen.getPrimaryDisplay().bounds);
    this.#unwatch = this.#options.helper.watch((watched) => this.#bannerMoved(watched.banner));
    this.#endAfter(ANSWER_AWAITED_MS);

    const notice = new Notification({ ...FIRST_NOTICE, silent: true });
    this.#notice = notice;
    notice.on("show", () => this.#answered(NOTIFICATIONS_STATUS.ON));
    notice.on("failed", () => this.#answered(NOTIFICATIONS_STATUS.OFF));
    notice.show();
  }

  end(): void {
    clearTimeout(this.#ending);
    this.#ending = undefined;
    this.#unwatch?.();
    this.#unwatch = undefined;
    this.#notice = undefined;
    this.#options.onCoach(null, undefined);
  }

  #answered(status: NotificationsStatus): void {
    this.#options.onAnswered(status);
    this.end();
  }

  #endAfter(ms: number): void {
    clearTimeout(this.#ending);
    this.#ending = setTimeout(() => this.end(), ms);
  }

  #bannerMoved(banner: ScreenRect | null): void {
    if (banner === null) {
      if (this.#bannerSeen) this.#endAfter(BANNER_GONE_MS);

      return;
    }

    this.#bannerSeen = true;
    this.#endAfter(ANSWER_AWAITED_MS);
    const display = screen.getDisplayMatching(banner).bounds;
    this.#options.onCoach({ dim: true, spotlight: rectWithin(ringed(banner), display) }, display);
  }
}
