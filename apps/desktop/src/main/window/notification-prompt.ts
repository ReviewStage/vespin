import { PRODUCT_NAME } from "@repo/features/product-name";
import type { PermissionCoach } from "@repo/settings/mac-permissions";
import { rectWithin } from "@repo/settings/permission-guide-placement";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { Notification, type Rectangle, screen } from "electron";
import type { PermissionGuideHelper, ScreenRect } from "../native/permission-guide-helper";

const ANSWER_AWAITED_MS = 60_000;
const BANNER_GONE_MS = 1500;
const BANNER_RING_GAP = 6;
const SHOWN_RING_MS = 3000;
const BASELINE_AWAITED_MS = 400;

const FIRST_NOTICE = {
  title: PRODUCT_NAME,
  body: `You'll hear from ${PRODUCT_NAME} here when an agent finishes or needs you.`,
} as const;

export interface NotificationPromptOptions {
  helper: PermissionGuideHelper;
  onCoach: (coach: PermissionCoach | null, over: Rectangle | undefined) => void;
  onAnswered: (status: NotificationsStatus) => void;
  report: (line: string) => void;
  openSettings: () => void;
}

function ringed(banner: ScreenRect): ScreenRect {
  return {
    x: banner.x - BANNER_RING_GAP,
    y: banner.y - BANNER_RING_GAP,
    width: banner.width + 2 * BANNER_RING_GAP,
    height: banner.height + 2 * BANNER_RING_GAP,
  };
}

function sameRect(one: ScreenRect | undefined, other: ScreenRect): boolean {
  return (
    one !== undefined &&
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}

export class NotificationPrompt {
  readonly #options: NotificationPromptOptions;
  #unwatch: (() => void) | undefined;
  #ending: ReturnType<typeof setTimeout> | undefined;
  #posting: ReturnType<typeof setTimeout> | undefined;
  #baselined = false;
  #baseline: ScreenRect | undefined;
  #bannerSeen = false;
  #bannerUp = false;
  #notice: Notification | undefined;

  constructor(options: NotificationPromptOptions) {
    this.#options = options;
  }

  ask(): void {
    if (this.#unwatch !== undefined || !Notification.isSupported()) return;
    this.#baselined = false;
    this.#baseline = undefined;
    this.#bannerSeen = false;
    this.#bannerUp = false;
    this.#options.onCoach({ dim: true }, screen.getPrimaryDisplay().bounds);
    this.#unwatch = this.#options.helper.watch((watched) => this.#bannerMoved(watched.banner));
    this.#endAfter(ANSWER_AWAITED_MS);
    this.#posting = setTimeout(() => this.#post(), BASELINE_AWAITED_MS);
  }

  end(): void {
    if (this.#unwatch === undefined) return;
    clearTimeout(this.#ending);
    clearTimeout(this.#posting);
    this.#ending = undefined;
    this.#posting = undefined;
    this.#unwatch();
    this.#unwatch = undefined;
    this.#notice = undefined;
    this.#options.onCoach(null, undefined);
  }

  #post(): void {
    clearTimeout(this.#posting);
    this.#posting = undefined;

    if (this.#unwatch === undefined || this.#notice !== undefined) return;
    const notice = new Notification({ ...FIRST_NOTICE, silent: true });
    this.#notice = notice;
    notice.on("show", () => this.#shown(notice));
    notice.on("failed", (_event, error) => this.#failed(notice, error));
    notice.show();
  }

  #shown(notice: Notification): void {
    if (notice !== this.#notice) return;
    this.#options.onAnswered(NOTIFICATIONS_STATUS.ON);

    if (!this.#bannerSeen) this.#endAfter(SHOWN_RING_MS);
  }

  #failed(notice: Notification, error: string): void {
    if (notice !== this.#notice) return;
    this.#options.report(`macOS did not show ${PRODUCT_NAME}'s first notice: ${error}`);
    this.#options.onAnswered(NOTIFICATIONS_STATUS.OFF);
    this.end();
    this.#options.openSettings();
  }

  #endAfter(ms: number): void {
    clearTimeout(this.#ending);
    this.#ending = setTimeout(() => this.end(), ms);
  }

  #bannerMoved(banner: ScreenRect | null): void {
    if (!this.#baselined) {
      this.#baselined = true;
      this.#baseline = banner ?? undefined;
      this.#post();

      return;
    }

    if (banner === null) {
      this.#baseline = undefined;

      if (this.#bannerUp) {
        this.#bannerUp = false;
        this.#endAfter(BANNER_GONE_MS);
      }

      return;
    }

    if (sameRect(this.#baseline, banner)) return;
    this.#baseline = undefined;
    this.#bannerSeen = true;
    this.#bannerUp = true;
    this.#endAfter(ANSWER_AWAITED_MS);
    const display = screen.getDisplayMatching(banner).bounds;
    this.#options.onCoach({ dim: true, spotlight: rectWithin(ringed(banner), display) }, display);
  }
}
