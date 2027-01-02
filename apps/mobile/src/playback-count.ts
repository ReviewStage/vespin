import {
  PRODUCT_SURFACE_EVENT,
  productLoadCount,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import { PLAYBACK_TOLD, type PlaybackTold } from "@repo/features/playback-health";
import type { HostCount } from "./host/host-provider.js";
import type { APP_BUILD } from "./installed-build.js";

export function countPlayback(count: HostCount, told: PlaybackTold, build: typeof APP_BUILD): void {
  if (told.told === PLAYBACK_TOLD.READY) {
    count(PRODUCT_SURFACE_EVENT.PLAYBACK_READY, {
      playback_kind: told.kind,
      buffer_ms: productLoadMilliseconds(told.bufferMs),
      ...build,
    });
  } else if (told.told === PLAYBACK_TOLD.END) {
    count(PRODUCT_SURFACE_EVENT.PLAYBACK_END, {
      playback_kind: told.kind,
      stalls: productLoadCount(told.stalls),
      stall_ms: productLoadMilliseconds(told.stallMs),
      ...build,
    });
  } else {
    count(PRODUCT_SURFACE_EVENT.PLAYBACK_FAIL, {
      playback_kind: told.kind,
      playback_phase: told.phase,
      playback_failure: told.failure,
      ...build,
    });
  }
}
