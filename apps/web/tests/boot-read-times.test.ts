// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { bootReadTimes } from "../src/app/boot-read-times";

afterEach(() => {
  vi.restoreAllMocks();
  document.head.replaceChildren();
  document.body.replaceChildren();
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

const DOCUMENT = {
  name: new URL("/app?token=never-sent", location.origin).href,
  entryType: "navigation",
  startTime: 0,
  connectEnd: 120.6,
  requestStart: 121.1,
  responseStart: 212.3,
  responseEnd: 240.7,
  domInteractive: 611.2,
  duration: 1900,
  toJSON: () => ({}),
};

test("the document's timing, its parser-blocking scripts, entry chunk and stylesheet, and each boot read done by the usable window reach its span as times alone, never an address", () => {
  document.head.innerHTML = [
    '<script src="/app-theme.js"></script>',
    '<script type="module" src="/assets/app-a1b2c3.js"></script>',
    '<link rel="stylesheet" href="/assets/app-d4e5f6.css">',
  ].join("");
  document.head.prepend(
    Object.assign(document.createElement("script"), { src: "/k7x2/array/early.js" }),
  );
  document.body.innerHTML = [
    '<div id="root"></div>',
    '<script src="/k7x2/static/recorder.js"></script>',
    '<script src="/app/boot/boot-mark.js"></script>',
  ].join("");

  const resources = [
    timing("/app-theme.js", "script", 215.2, 480.6),
    timing("/assets/app-a1b2c3.js", "script", 216, 1390.4),
    timing("/assets/app-d4e5f6.css", "link", 217, 1520),
    timing("/k7x2/array/early.js", "script", 100, 150),
    timing("/k7x2/static/recorder.js", "script", 900, 960),
    timing("/app/boot/boot-mark.js", "script", 218.4, 590.5),
    timing("/api/auth/get-session?token=never-sent", "fetch", 852.4, 885.6),
    timing("/api/account/access", "fetch", 1119, 1150),
    timing("/api/auth/get-session", "fetch", 1131, 1168),
    timing("/api/live/tasks", "fetch", 1234, 1381),
    timing("/api/live/sidebar", "fetch", 1236, 1450),
  ];

  vi.spyOn(performance, "getEntriesByType").mockImplementation((type) =>
    type === "navigation" ? [DOCUMENT] : resources,
  );

  assert.deepEqual(bootReadTimes(1400), {
    "boot.document.connect_end_ms": 121,
    "boot.document.request_start_ms": 121,
    "boot.document.response_start_ms": 212,
    "boot.document.response_end_ms": 241,
    "boot.document.dom_interactive_ms": 611,
    "boot.theme.start_ms": 215,
    "boot.theme.end_ms": 481,
    "boot.entry.start_ms": 216,
    "boot.entry.end_ms": 1390,
    "boot.mark.start_ms": 218,
    "boot.mark.end_ms": 591,
    "boot.session.start_ms": 852,
    "boot.session.end_ms": 886,
    "boot.access.start_ms": 1119,
    "boot.access.end_ms": 1150,
    "boot.tasks.start_ms": 1234,
    "boot.tasks.end_ms": 1381,
  });
});
