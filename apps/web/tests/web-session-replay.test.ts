// @vitest-environment jsdom

import { PRODUCT_EVENT } from "@repo/features/analytics";
import posthog, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { afterEach, expect, test, vi } from "vitest";
import { startSiteAnalytics } from "../src/analytics";
import { webSessionReplay } from "../src/app/web-session-replay";

const requests = vi.hoisted(() => {
  const made: string[] = [];
  globalThis.fetch = async (url) => {
    made.push(String(url));

    return Response.json({ flags: {} });
  };

  return made;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("a Preview reads flags for the signed-in member and sends no event, recording, or site visit", async () => {
  vi.stubGlobal("WEB_DEPLOYMENT", "preview");
  vi.stubEnv("VITE_POSTHOG_PROJECT_API_KEY", "phc_test");
  const importRecorder = vi.fn(() => import("posthog-js/dist/posthog-recorder"));
  const sent: CaptureResult[] = [];
  posthog.on("eventCaptured", (event) => sent.push(event));

  startSiteAnalytics();
  webSessionReplay.apply(
    { permitted: true, flags: true, appVersion: "0.0.0", packaged: true, accountId: "user-1" },
    importRecorder,
  );
  await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), 10_000);
  webSessionReplay.capture({
    name: PRODUCT_EVENT.ACCOUNT_ACTION,
    at: Date.now(),
    properties: {},
  });

  expect(posthog.get_distinct_id()).toBe("user-1");
  expect(posthog.config).toMatchObject({
    persistence: "memory",
    opt_out_capturing_by_default: true,
    disable_session_recording: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_exceptions: false,
  });
  expect(posthog.has_opted_out_capturing()).toBe(true);
  expect(posthog.sessionRecordingStarted()).toBe(false);
  expect(importRecorder).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
  expect(requests.every((url) => url.startsWith("/k7x2/flags/"))).toBe(true);
});
