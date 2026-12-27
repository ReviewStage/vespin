// @vitest-environment jsdom

import { PRODUCT_EVENT, PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import site from "posthog-js";
import app, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { expect, test, vi } from "vitest";
import { sessionReplay } from "./session-replay.js";

const PROJECT_KEY = "phc_test";

const FLAG = FEATURE_FLAG.DESKTOP_RENDERER_CLIENT;

const requests = vi.hoisted(() => {
  const made: string[] = [];
  globalThis.fetch = async (url) => {
    made.push(String(url));

    return Response.json({
      flags: {
        "desktop-renderer-client": { key: "desktop-renderer-client", enabled: true, reason: {} },
      },
    });
  };

  return made;
});

test("the web app continues the visit the marketing site began, counts nothing from an earlier member, and its opt-out leaves the site counting", async () => {
  site.init(PROJECT_KEY, {
    api_host: "/k7x2",
    autocapture: false,
    capture_pageview: false,
    disable_session_recording: true,
  });
  site.capture("$pageview");
  const visitor = site.get_distinct_id();
  const visit = site.get_session_id();

  const replay = sessionReplay({
    platform: PRODUCT_PLATFORM.WEB,
    projectApiKey: () => PROJECT_KEY,
    host: { api: "/k7x2", ui: "https://us.posthog.com" },
    address: "https://vespin.dev/app",
    namesOwnAddress: () => false,
    importRecorder: () => import("posthog-js/dist/posthog-recorder"),
    consentName: "app_replay_consent",
  });

  const sent: CaptureResult[] = [];
  app.on("eventCaptured", (event) => sent.push(event));
  const signedIn = { appVersion: "0.0.0", packaged: true, accountId: "user-1" };
  replay.apply({ ...signedIn, accountId: "user-0", permitted: true, flags: true });
  replay.capture({ name: PRODUCT_EVENT.ACCOUNT_ACTION, at: Date.now(), properties: {} });
  replay.apply({ appVersion: "0.0.0", packaged: true, permitted: true, flags: true });
  replay.capture({ name: PRODUCT_EVENT.ACCOUNT_SIGN_IN, at: Date.now(), properties: {} });
  replay.apply({ ...signedIn, permitted: true, flags: true });
  await vi.waitFor(() => expect(app.sessionRecordingStarted()).toBe(true));

  const identify = sent.find((event) => event.event === "$identify");
  const counted = sent.find((event) => event.event === PRODUCT_EVENT.ACCOUNT_SIGN_IN);
  expect(identify?.properties.$anon_distinct_id).toBe(visitor);
  expect(counted?.properties).toMatchObject({ distinct_id: "user-1", $session_id: visit });

  await vi.waitFor(() => expect(app.isFeatureEnabled(FLAG)).toBe(true));
  expect(sent.some((event) => event.event === "$feature_flag_called")).toBe(true);
  expect(requests.some((url) => url.startsWith("/k7x2/flags/"))).toBe(true);

  const unheard = vi.spyOn(window, "removeEventListener");
  expect(sent.some((event) => event.event === PRODUCT_EVENT.ACCOUNT_ACTION)).toBe(false);

  replay.apply({ ...signedIn, permitted: false, flags: false });
  expect(app.has_opted_out_capturing()).toBe(true);
  expect(site.has_opted_out_capturing()).toBe(false);
  await vi.waitFor(() =>
    expect(unheard).toHaveBeenCalledWith("beforeunload", expect.any(Function)),
  );
});
