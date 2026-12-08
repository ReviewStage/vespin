// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { bootReadTimes } from "../src/app/boot-read-times";

afterEach(() => {
  vi.restoreAllMocks();
});

function timing(path: string, initiatorType: string, startTime: number, responseEnd: number) {
  return {
    name: new URL(path, location.origin).href,
    entryType: "resource",
    initiatorType,
    startTime,
    responseEnd,
    duration: responseEnd - startTime,
    toJSON: () => ({}),
  };
}

test("a boot read done by the usable window reaches its span as its first read's times alone, never its address", () => {
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    timing("/assets/app-a1b2c3.js?dpl=deployment", "script", 40, 220),
    timing("/api/auth/get-session?token=never-sent", "fetch", 852.4, 885.6),
    timing("/api/account/access", "fetch", 1119, 1150),
    timing("/api/auth/get-session", "fetch", 1131, 1168),
    timing("/api/live/tasks", "fetch", 1234, 1381),
    timing("/api/live/sidebar", "fetch", 1236, 1450),
  ]);

  assert.deepEqual(bootReadTimes(1400), {
    "boot.session.start_ms": 852,
    "boot.session.end_ms": 886,
    "boot.access.start_ms": 1119,
    "boot.access.end_ms": 1150,
    "boot.tasks.start_ms": 1234,
    "boot.tasks.end_ms": 1381,
  });
});
