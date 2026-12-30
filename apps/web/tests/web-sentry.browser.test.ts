import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import { PANEL_SPAN } from "@repo/panel/panel-spans";
import { reportUnexpected } from "@repo/runtime/effect";
import { getClient, lastEventId } from "@sentry/browser";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { startWebSentry } from "../src/app/web-sentry";
import "../src/app/web-sentry-sdk";

const UNREAD_TRANSCRIPT: ShownFailureReport = {
  surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_READ,
  kind: FAILURE_KIND.UNEXPECTED,
  cause: FAILURE_CONDITION.UNREAD,
  about: { agentId: "agent-fixture" },
  state: { online: true, account: "signed-in", updateNeeded: false },
};

const BUILD = { dsn: "https://key@sentry.test/1", environment: "test", release: "test" };

const { captureException, errorReporting, reportShownFailure } = startWebSentry(BUILD);

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a read that fails as its page goes is not reported, and one on a page that is back is", async () => {
  const reported = () => reportShownFailure(UNREAD_TRANSCRIPT)?.eventId !== undefined;

  await vi.waitFor(() => expect(reported()).toBe(true));

  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  expect(reported()).toBe(false);

  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  expect(reported()).toBe(true);
});

test("an unexpected failure as the page goes is not reported, and one on a page that is back is", async () => {
  const sent: (string | undefined)[] = [];

  const fail = (reason: string) =>
    Effect.runSync(reportUnexpected(reason, {}).pipe(Effect.provide(errorReporting)));

  await vi.waitFor(() => expect(getClient()).toBeDefined());
  getClient()?.on("beforeSendEvent", (event) => {
    sent.push(event.exception?.values?.[0]?.value);
  });

  fail("open");
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  fail("gone");
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  fail("back");

  await vi.waitFor(() => expect(sent).toContain("back"));
  expect(sent).toEqual(["open", "back"]);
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
  expect(
    await sentry.traceSend(SENTRY_SEND_SPAN.AGENT_SEND, async (trace) => trace),
  ).toBeUndefined();

  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(getClient()).toBe(earlierClient);
  expect(recorded).not.toHaveBeenCalled();
  expect(idle).toHaveLength(1);

  idle[0]?.();
  await vi.waitFor(() => expect(getClient()).not.toBe(earlierClient));
  await vi.waitFor(() => expect(recorded).toHaveBeenCalledOnce());
  expect(lastEventId()).not.toBe(earlierEvent);
});
