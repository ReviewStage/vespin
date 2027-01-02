import type { PRODUCT_PLATFORM, ProductClientPlatform } from "@repo/features/analytics";

export const SCROLL_SURFACE = {
  TRANSCRIPT: "transcript",
  MANAGER_CHAT: "manager_chat",
  MANAGER_THREAD: "manager_thread",
  INBOX: "inbox",
  TASKS_LIST: "tasks_list",
  TASKS_BOARD: "tasks_board",
  SIDEBAR: "sidebar",
} as const;

type ScrollSurface = (typeof SCROLL_SURFACE)[keyof typeof SCROLL_SURFACE];

const SCROLL_SURFACES: ReadonlyMap<string, ScrollSurface> = new Map(
  Object.values(SCROLL_SURFACE).map((surface) => [surface, surface]),
);

const SCROLL_JANK_METRIC = "ui.scroll.jank_ratio";

const FRAME_BUDGET_MS = 1_000 / 60;

const BURST_OVER_MS = 150;

const BURST_FRAMES_MIN = 10;

interface ScrollJankOptions {
  readonly unit: "ratio";
  readonly attributes: {
    readonly "scroll.surface": ScrollSurface;
    readonly platform: ProductClientPlatform;
  };
}

interface ScrollJankMetrics {
  readonly platform: typeof PRODUCT_PLATFORM.DESKTOP | typeof PRODUCT_PLATFORM.WEB;
  readonly distribution: (name: string, value: number, options: ScrollJankOptions) => void;
}

interface Burst {
  scrolled: boolean;
  lastFrameAt: number | undefined;
  lastScrollAt: number;
  elapsedMs: number;
  dropped: number;
  elapsedMsSinceScroll: number;
  droppedSinceScroll: number;
}

function droppedIn(gapMs: number): number {
  return Math.max(0, Math.round(gapMs / FRAME_BUDGET_MS) - 1);
}

function surfaceOf(target: EventTarget | null): ScrollSurface | undefined {
  return target instanceof HTMLElement
    ? SCROLL_SURFACES.get(target.dataset.scrollSurface ?? "")
    : undefined;
}

function takeFrame(burst: Burst, at: number): void {
  if (burst.lastFrameAt !== undefined) {
    const gapMs = at - burst.lastFrameAt;
    burst.elapsedMsSinceScroll += gapMs;
    burst.droppedSinceScroll += droppedIn(gapMs);
  }

  burst.lastFrameAt = at;

  if (!burst.scrolled) return;
  burst.scrolled = false;
  burst.lastScrollAt = at;
  burst.elapsedMs += burst.elapsedMsSinceScroll;
  burst.dropped += burst.droppedSinceScroll;
  burst.elapsedMsSinceScroll = 0;
  burst.droppedSinceScroll = 0;
}

export function observeScrollJank({ platform, distribution }: ScrollJankMetrics): () => void {
  const bursts = new Map<ScrollSurface, Burst>();
  let frame: number | undefined;

  const report = (surface: ScrollSurface, { elapsedMs, dropped }: Burst) => {
    const due = elapsedMs / FRAME_BUDGET_MS;

    if (Math.round(due) < BURST_FRAMES_MIN) return;
    const ratio = Math.round((dropped / due) * 1_000) / 1_000;
    distribution(SCROLL_JANK_METRIC, ratio, {
      unit: "ratio",
      attributes: { "scroll.surface": surface, platform },
    });
  };

  const drawn = (at: number) => {
    for (const [surface, burst] of bursts) {
      takeFrame(burst, at);

      if (at - burst.lastScrollAt < BURST_OVER_MS) continue;
      bursts.delete(surface);
      report(surface, burst);
    }

    frame = bursts.size === 0 ? undefined : requestAnimationFrame(drawn);
  };

  const scrolled = (event: Event) => {
    const surface = surfaceOf(event.target);

    if (surface === undefined || document.visibilityState === "hidden") return;
    const burst = bursts.get(surface);

    if (burst === undefined) {
      bursts.set(surface, {
        scrolled: true,
        lastFrameAt: undefined,
        lastScrollAt: 0,
        elapsedMs: 0,
        dropped: 0,
        elapsedMsSinceScroll: 0,
        droppedSinceScroll: 0,
      });
    } else {
      burst.scrolled = true;
    }

    frame ??= requestAnimationFrame(drawn);
  };

  const abandon = () => {
    bursts.clear();

    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };

  document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  document.addEventListener("visibilitychange", abandon);

  return () => {
    abandon();
    document.removeEventListener("scroll", scrolled, { capture: true });
    document.removeEventListener("visibilitychange", abandon);
  };
}
