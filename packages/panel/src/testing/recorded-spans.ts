import { SURFACE_OPEN_ATTRIBUTE, type SurfacePlatform } from "@repo/features/surface-open";
import { onTestFinished, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";

export function recordedSpans(platform: SurfacePlatform): PanelSpan[] {
  const recorded: PanelSpan[] = [];
  onTestFinished(installSurfaceOpenRecorder((span) => recorded.push(span), platform));
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });

  return recorded;
}

export function recordedInWindow(platform: SurfacePlatform): PanelSpan[] {
  const recorded = recordedSpans(platform);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });

  return recorded;
}

export function openedSpans(recorded: readonly PanelSpan[]) {
  return recorded.map((span) => {
    const each = span.attributes();

    return {
      kind: each?.[SURFACE_OPEN_ATTRIBUTE.KIND],
      source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
      switched: each?.[SURFACE_OPEN_ATTRIBUTE.SWITCH],
      rows: each?.[SURFACE_OPEN_ATTRIBUTE.ROWS],
    };
  });
}
