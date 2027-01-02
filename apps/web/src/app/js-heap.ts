import { metrics } from "@sentry/browser";
import { Predicate } from "effect";

const JS_HEAP_INTERVAL_MS = 5 * 60_000;

const BYTES_PER_MEGABYTE = 1e6;

function usedHeapBytes(): number | undefined {
  const memory: unknown = "memory" in performance ? performance.memory : undefined;

  return Predicate.hasProperty(memory, "usedJSHeapSize") &&
    Predicate.isNumber(memory.usedJSHeapSize)
    ? memory.usedJSHeapSize
    : undefined;
}

function windowState() {
  if (document.hasFocus()) return "focused";

  return document.visibilityState;
}

export function sampleJsHeap(): void {
  if (usedHeapBytes() === undefined) return;

  setInterval(() => {
    const bytes = usedHeapBytes();

    if (bytes === undefined) return;
    metrics.distribution("web.memory.heap_used_mb", bytes / BYTES_PER_MEGABYTE, {
      unit: "megabyte",
      attributes: { "window.state": windowState() },
    });
  }, JS_HEAP_INTERVAL_MS);
}
