import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import { PANEL_SPAN } from "@repo/panel/panel-spans";
import { queryClient } from "@repo/panel/query-client";
import { reportUnexpected } from "@repo/runtime/effect";
import { defineMetric, METRIC_KIND, SyncTelemetry } from "@repo/sync";
import { getClient, lastEventId, type Span, spanToJSON, startInactiveSpan } from "@sentry/browser";
import { Effect, Predicate } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { startWebSentry } from "../src/app/web-sentry";
import { initWebSentry } from "../src/app/web-sentry-sdk";

const UNREAD_TRANSCRIPT: ShownFailureReport = {
  surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_READ,
  kind: FAILURE_KIND.UNEXPECTED,
  cause: FAILURE_CONDITION.UNREAD,
  about: { agentId: "agent-fixture" },
  state: { online: true, account: "signed-in", updateNeeded: false },
};

const OPENED = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "test.opened",
  attributes: { outcome: ["early", "late"] },
});

const BUILD = { dsn: "https://key@sentry.test/1", environment: "test", release: "test" };

vi.stubGlobal("requestIdleCallback", (work: () => void) => {
  work();

  return 0;
});

type ReportFrame = (startTime: number) => void;

const frameObservers: ReportFrame[] = [];

vi.stubGlobal(
  "PerformanceObserver",
  class extends PerformanceObserver {
    readonly #callback: PerformanceObserverCallback;

    constructor(callback: PerformanceObserverCallback) {
      super(callback);
      this.#callback = callback;
    }

    override observe(options?: PerformanceObserverInit): void {
      if (options?.type !== "long-animation-frame") {
        super.observe(options);

        return;
      }

      frameObservers.push((startTime) => {
        const frame = {
          name: "long-animation-frame",
          entryType: "long-animation-frame",
          startTime,
          duration: 150,
          blockingDuration: 100,
          renderStart: 0,
          styleAndLayoutStart: 0,
          scripts: [
            {
              duration: 140,
              forcedStyleAndLayoutDuration: 0,
              invoker: "FrameRequestCallback",
              invokerType: "user-callback",
              sourceURL: `${location.origin}/assets/app.js?member=never-sent`,
              sourceFunctionName: "",
              sourceCharPosition: -1,
            },
          ],
          toJSON: () => ({}),
        };

        const entries = () => [frame];
        this.#callback(
          { getEntries: entries, getEntriesByName: entries, getEntriesByType: entries },
          this,
        );
      });
    }
  },
);

const { captureException, errorReporting, recordSpan, reportShownFailure } = startWebSentry(BUILD);

await vi.waitFor(() => expect(getClient()).toBeDefined());

vi.unstubAllGlobals();

afterEach(() => {
  vi.unstubAllGlobals();
});

test("an error thrown in a browser extension's script is not reported, and one in the page's is", async () => {
  const sent: (string | undefined)[] = [];

  const thrownIn = (message: string, script: string) => {
    const error = new Error(message);
    error.stack = `Error: ${message}\n    at b (${script}:1:761)\n    at T (${script}:1:1442)`;
    captureException(error, {
      mechanism: { type: "auto.browser.global_handlers.onunhandledrejection", handled: false },
      captureContext: { level: "error" },
    });
  };

  await vi.waitFor(() => expect(getClient()).toBeDefined());
  getClient()?.on("beforeSendEvent", (event) => {
    sent.push(event.exception?.values?.[0]?.value);
  });

  thrownIn("chrome", "chrome-extension://fixture/content.js");
  thrownIn("firefox", "moz-extension://fixture/content.js");
  thrownIn("safari", "safari-web-extension://fixture/content.js");
  thrownIn("page", `${location.origin}/assets/app.js`);

  await vi.waitFor(() => expect(sent).toContain("page"));
  expect(sent).toEqual(["page"]);
});

test("a long frame in the tab is measured, and named by the panel span and the interaction it overlapped", async () => {
  await vi.waitFor(() => expect(getClient()).toBeDefined());
  const client = getClient();
  const measured: unknown[] = [];
  const ended = new Map<unknown, Span>();
  client?.on("processMetric", ({ name, unit, attributes }) => {
    measured.push({ name, unit, platform: attributes?.platform });
  });
  client?.on("spanEnd", (span) => {
    ended.set(spanToJSON(span).attributes["sentry.op"], span);
  });

  const endedAt = Date.now();
  const startedAt = endedAt - 150;

  for (const report of frameObservers) report(performance.now() - 150);

  recordSpan({ name: PANEL_SPAN.SURFACE_OPEN, startedAt, endedAt, attributes: () => ({}) });
  await vi.waitFor(() => expect(ended.has("ui.panel")).toBe(true));
  startInactiveSpan({
    name: "fixture",
    op: "ui.interaction.click",
    startTime: new Date(startedAt),
    parentSpan: null,
    forceTransaction: true,
  }).end(new Date(endedAt));

  for (const op of ["ui.panel", "ui.interaction.click"]) {
    const span = ended.get(op);
    expect(span && spanToJSON(span).attributes).toMatchObject({
      "long_frames.count": 1,
      "long_frames.script.invoker_type": "user-callback",
      "long_frames.script.url": `${location.origin}/assets/app.js`,
    });
  }

  for (const name of [
    "ui.long_animation_frame.duration_ms",
    "ui.long_animation_frame.blocking_ms",
  ]) {
    expect(measured).toContainEqual({ name, unit: "millisecond", platform: "web" });
  }
});

test("Sentry starts only once the tab is idle, and sends what was reported before", async () => {
  await vi.waitFor(() => expect(getClient()).toBeDefined());
  const earlierClient = getClient();
  const earlierEvent = lastEventId();
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (work: () => void) => idle.push(work));

  const sentry = startWebSentry(BUILD);
  const recorded = vi.fn(() => ({}));
  const now = Date.now();
  sentry.captureException(new Error("early"), {
    mechanism: { type: "generic", handled: true },
    captureContext: { level: "error" },
  });
  sentry.recordSpan({
    name: PANEL_SPAN.SURFACE_OPEN,
    startedAt: now,
    endedAt: now,
    attributes: recorded,
  });
  expect(sentry.reportShownFailure(UNREAD_TRANSCRIPT)).toBeUndefined();
  const early = () => sentry.traceSend(SENTRY_SEND_SPAN.AGENT_SEND, async (trace) => trace);
  const first = await early();
  expect(first).toEqual({ sentryTrace: expect.stringMatching(/^[0-9a-f]{32}-[0-9a-f]{16}-1$/) });
  expect(await early()).not.toEqual(first);

  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(getClient()).toBe(earlierClient);
  expect(recorded).not.toHaveBeenCalled();
  expect(idle).toHaveLength(1);

  idle[0]?.();
  await vi.waitFor(() => expect(getClient()).not.toBe(earlierClient));
  await vi.waitFor(() => expect(recorded).toHaveBeenCalledOnce());
  expect(lastEventId()).not.toBe(earlierEvent);
});

test.for([
  { memory: { usedJSHeapSize: 42e6 }, heaps: [42] },
  { memory: undefined, heaps: [] },
])(
  "a tab reports its JS heap every five minutes only where the browser tells it: $heaps",
  async ({ memory, heaps }, { onTestFinished }) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    Object.defineProperty(performance, "memory", { configurable: true, value: memory });
    onTestFinished(() => {
      Reflect.deleteProperty(performance, "memory");
      vi.useRealTimers();
    });
    initWebSentry(BUILD, queryClient);
    const reported: unknown[] = [];
    getClient()?.on("processMetric", (metric) => {
      if (metric.name === "web.memory.heap_used_mb") reported.push(metric);
    });

    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(reported).toEqual([]);
    vi.advanceTimersByTime(1);

    expect(reported).toEqual(
      heaps.map((value) =>
        expect.objectContaining({
          name: "web.memory.heap_used_mb",
          type: "distribution",
          unit: "megabyte",
          value,
          attributes: expect.objectContaining({
            "window.state": expect.stringMatching(/^(focused|visible|hidden)$/),
          }),
        }),
      ),
    );
  },
);

test("the host's layer sends its sync metrics to Sentry, those from before it started included", async () => {
  await vi.waitFor(() => expect(getClient()).toBeDefined());
  const earlierClient = getClient();
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (work: () => void) => idle.push(work));
  const started = startWebSentry(BUILD);
  const sent: unknown[] = [];

  const count = (outcome: "early" | "late") =>
    Effect.runSync(
      Effect.map(SyncTelemetry, (telemetry) => telemetry.count(OPENED, 1, { outcome })).pipe(
        Effect.provide(started.errorReporting),
      ),
    );

  const heard = vi.spyOn(Object.getPrototypeOf(earlierClient), "emit");
  count("early");
  idle[0]?.();
  await vi.waitFor(() => expect(getClient()).not.toBe(earlierClient));
  await vi.waitFor(() =>
    expect(heard).toHaveBeenCalledWith(
      "afterCaptureMetric",
      expect.objectContaining({ name: OPENED.name }),
    ),
  );
  count("late");

  for (const [hook, metric] of heard.mock.calls) {
    if (hook !== "afterCaptureMetric" || !Predicate.hasProperty(metric, "name")) continue;

    if (metric.name === OPENED.name) sent.push(metric);
  }

  heard.mockRestore();
  expect(sent).toEqual([
    expect.objectContaining({
      name: "test.opened",
      value: 1,
      attributes: expect.objectContaining({ outcome: "early" }),
    }),
    expect.objectContaining({
      name: "test.opened",
      value: 1,
      attributes: expect.objectContaining({ outcome: "late" }),
    }),
  ]);
});

test("nothing that fails as the page goes is reported, nor once a restored page is loading again", async () => {
  const sent: (string | undefined)[] = [];
  const shown = () => reportShownFailure(UNREAD_TRANSCRIPT)?.eventId !== undefined;

  const fail = (reason: string) =>
    Effect.runSync(reportUnexpected(reason, {}).pipe(Effect.provide(errorReporting)));

  await vi.waitFor(() => expect(shown()).toBe(true));
  getClient()?.on("beforeSendEvent", (event) => {
    sent.push(event.exception?.values?.[0]?.value);
  });

  fail("open");
  await vi.waitFor(() => expect(sent).toEqual(["open"]));

  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  fail("gone");
  expect(shown()).toBe(false);

  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  fail("restored");
  expect(shown()).toBe(false);

  await getClient()?.flush();
  expect(sent).toEqual(["open"]);
});

test("a tab with no Sentry project sends no trace", async () => {
  const sentry = startWebSentry({ ...BUILD, dsn: "" });

  expect(
    await sentry.traceSend(SENTRY_SEND_SPAN.AGENT_SEND, async (trace) => trace),
  ).toBeUndefined();
});

test("only Vespin's API is sent trace headers", async () => {
  await vi.waitFor(() => expect(getClient()).toBeDefined());
  const sent = new Map<string, boolean>();
  const asked = new WeakMap<XMLHttpRequest, string>();

  const headerSet = vi
    .spyOn(XMLHttpRequest.prototype, "setRequestHeader")
    .mockImplementation(function (this: XMLHttpRequest, name) {
      if (name === "sentry-trace") sent.set(asked.get(this) ?? "", true);
    });

  const asks = (url: string) => {
    const request = new XMLHttpRequest();
    asked.set(request, url);
    sent.set(url, false);
    request.open("GET", url);
    request.send();
    request.abort();
  };

  const api = `${location.origin}/api/tasks`;
  const relative = "/api/tasks";
  const proxied = "/k7x2/e";
  const thirdParty = `https://third-party.test/?from=${location.origin}/api/`;

  for (const url of [api, relative, proxied, thirdParty]) asks(url);
  headerSet.mockRestore();

  expect(Object.fromEntries(sent)).toEqual({
    [api]: true,
    [relative]: true,
    [proxied]: false,
    [thirdParty]: false,
  });
});
