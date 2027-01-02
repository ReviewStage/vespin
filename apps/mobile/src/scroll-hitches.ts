import {
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  productFrameCount,
  productHitchRate,
  productLagMilliseconds,
  productLoadMilliseconds,
  productSlowFramePercent,
} from "@repo/features/analytics";
import type { EndedScroll } from "@repo/ui-native";
import type { HostCount } from "./host/host-provider.js";
import { placeShownAt } from "./shown-screen.js";

const SLOW_FROM_FRAMES = 0.75;

type ScrollBuild = Pick<
  ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.SCROLL_HITCH>,
  "app_build" | "ota_update_id" | "uptime_seconds"
>;

interface ScrollHitches {
  readonly hitchMsPerSecond: number;
  readonly slowPercent: number;
  readonly longestMs: number;
}

export function scrollHitches({ frames, durationMs, late }: EndedScroll): ScrollHitches {
  const slow = late.filter(({ lateMs, frameMs }) => lateMs >= frameMs * SLOW_FROM_FRAMES);
  const hitchMs = slow.reduce((total, { lateMs }) => total + lateMs, 0);

  return {
    hitchMsPerSecond: durationMs > 0 ? (hitchMs / durationMs) * 1000 : 0,
    slowPercent: frames > 0 ? (slow.length / frames) * 100 : 0,
    longestMs: Math.max(0, ...slow.map(({ lateMs }) => lateMs)),
  };
}

export function countScroll(
  scroll: EndedScroll,
  endedAt: number,
  count: HostCount,
  build: ScrollBuild,
): void {
  const { hitchMsPerSecond, slowPercent, longestMs } = scrollHitches(scroll);

  count(PRODUCT_SURFACE_EVENT.SCROLL_HITCH, {
    scroll_list: scroll.list,
    hitch_ms_per_second: productHitchRate(hitchMsPerSecond),
    slow_frame_percent: productSlowFramePercent(slowPercent),
    longest_hitch_ms: productLagMilliseconds(longestMs),
    frames: productFrameCount(scroll.frames),
    scroll_ms: productLoadMilliseconds(scroll.durationMs),
    ...placeShownAt(endedAt - scroll.durationMs),
    ...build,
  });
}
