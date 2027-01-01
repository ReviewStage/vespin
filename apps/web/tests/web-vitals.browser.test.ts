import { PANEL_SPAN } from "@repo/panel/panel-spans";
import { queryClient } from "@repo/panel/query-client";
import { getClient } from "@sentry/browser";
import posthog, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { initWebSentry } from "../src/app/web-sentry-sdk";
import { webSessionReplay } from "../src/app/web-session-replay";

const MEMBER_WORDS = "the-members-own-task";

const SLOW_RUNNER = { timeout: 10_000 };

const BUILD = { dsn: "https://key@sentry.test/1", environment: "test", release: "test" };

async function trustedPressThenHide(): Promise<void> {
  await userEvent.click(document.body);
  const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  hidden.mockRestore();
}

async function painted(): Promise<void> {
  const words = document.createElement("h1");
  words.id = MEMBER_WORDS;
  words.textContent = MEMBER_WORDS;
  document.body.append(words);
  await vi.waitFor(
    () => expect(performance.getEntriesByName("first-contentful-paint")).toHaveLength(1),
    SLOW_RUNNER,
  );
}

test("a tab's Web Vitals and first draw reach Sentry as numbers, named by the route it landed on alone", async () => {
  await painted();
  const landedAt = location.href;
  history.replaceState(null, "", "/acme/inbox");
  onTestFinished(() => history.replaceState(null, "", landedAt));
  const measured = new Map<string, unknown>();
  const sentry = initWebSentry(BUILD, queryClient);
  getClient()?.on("processMetric", ({ name, value, unit, attributes }) => {
    measured.set(name, { value, unit, attributes });
  });

  sentry.recordSpan({
    name: PANEL_SPAN.WINDOW_FIRST_PAINT,
    startedAt: 1_000,
    endedAt: 1_420,
    attributes: () => ({}),
  });
  expect(measured.get("web.hydration_ms")).toMatchObject({ value: 420, unit: "millisecond" });

  await vi.waitFor(async () => {
    await trustedPressThenHide();
    expect([...measured.keys()]).toEqual(
      expect.arrayContaining(["web_vital.lcp", "web_vital.cls", "web_vital.fcp", "web_vital.ttfb"]),
    );
  }, SLOW_RUNNER);

  for (const name of ["web_vital.lcp", "web_vital.fcp", "web_vital.ttfb"]) {
    expect(measured.get(name)).toMatchObject({
      value: expect.any(Number),
      unit: "millisecond",
      attributes: { landing_route: "/app" },
    });
  }

  expect(measured.get("web_vital.cls")).toMatchObject({ value: expect.any(Number) });
  const sent = JSON.stringify([...measured]);
  expect(sent).not.toContain(MEMBER_WORDS);
  expect(sent).not.toContain(location.origin);
});

test("PostHog counts a tab's Web Vitals only while usage data is shared, and never what they were measured on", async () => {
  vi.stubGlobal("WEB_DEPLOYMENT", "production");
  vi.stubGlobal("fetch", async () => Response.json({ flags: {} }));
  history.replaceState(null, "", `${location.pathname}?task=${MEMBER_WORDS}`);
  await painted();

  const sent: CaptureResult[] = [];
  posthog.on("eventCaptured", (event) => sent.push(event));
  const vitals = () => sent.filter(({ event }) => event === "$web_vitals");
  const member = { flags: true, appVersion: "0.0.0", packaged: true, accountId: "user-1" };
  const importRecorder = () => Promise.resolve();

  const share = (permitted: boolean) =>
    webSessionReplay.apply({ ...member, permitted }, importRecorder);

  share(true);
  await vi.waitFor(() => expect(posthog.get_distinct_id()).toBe("user-1"), SLOW_RUNNER);
  expect(posthog.config.capture_performance).toEqual({
    web_vitals: true,
    web_vitals_attribution: false,
    network_timing: false,
  });
  posthog.set_config({ opt_out_useragent_filter: true });
  await vi.waitFor(async () => {
    await trustedPressThenHide();
    expect(JSON.stringify(vitals())).toMatch(/"\$web_vitals_LCP_value":\d/u);
  }, SLOW_RUNNER);

  const words = JSON.stringify(vitals());
  expect(words).not.toContain(MEMBER_WORDS);
  expect(words).not.toContain("attribution");

  let slowestMs = 200;

  const pressSlowerEachTime = () => {
    const until = performance.now() + slowestMs;
    slowestMs += 100;

    while (performance.now() < until);
  };

  document.body.addEventListener("click", pressSlowerEachTime);
  onTestFinished(() => document.body.removeEventListener("click", pressSlowerEachTime));

  share(false);
  const shared = vitals().length;
  await trustedPressThenHide();
  await trustedPressThenHide();
  expect(vitals()).toHaveLength(shared);

  share(true);
  await vi.waitFor(async () => {
    await trustedPressThenHide();
    expect(vitals().length).toBeGreaterThan(shared);
  }, SLOW_RUNNER);
});
