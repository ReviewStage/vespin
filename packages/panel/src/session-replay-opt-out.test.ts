// @vitest-environment jsdom

import { PRODUCT_EVENT, PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import app, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { expect, test, vi } from "vitest";
import { enrollInFeature } from "./feature-flags.js";
import { sessionReplay } from "./session-replay.js";

const requests = vi.hoisted(() => {
  const made: string[] = [];
  globalThis.fetch = async (url) => {
    made.push(String(url));

    return Response.json({ flags: {} });
  };

  return made;
});

const PERSON = { accountId: "user-1", name: "Ada Lovelace", email: "ada@app.test" };

const NOT_SHARING = {
  ...PERSON,
  permitted: false,
  flags: true,
  appVersion: "0.0.0",
  packaged: true,
};

test("a member who shares no usage data gets flags and sends only their enrollments, until they share", async () => {
  const importRecorder = vi.fn(() => import("posthog-js/dist/posthog-recorder"));

  const replay = sessionReplay({
    platform: PRODUCT_PLATFORM.WEB,
    projectApiKey: () => "phc_test",
    host: { api: "/k7x2", ui: "https://us.posthog.com" },
    address: "https://vespin.dev/app",
    namesOwnAddress: () => false,
    importRecorder,
    consentName: "app_replay_consent",
  });

  const count = () =>
    replay.capture({ name: PRODUCT_EVENT.ACCOUNT_ACTION, at: Date.now(), properties: {} });

  const sent: CaptureResult[] = [];
  app.on("eventCaptured", (event) => sent.push(event));

  replay.apply(NOT_SHARING);
  await vi.waitFor(() => expect(requests.some((url) => url.startsWith("/k7x2/flags/"))).toBe(true));
  count();
  expect(app.get_distinct_id()).toBe(PERSON.accountId);
  expect(importRecorder).not.toHaveBeenCalled();
  expect(sent).toEqual([]);

  enrollInFeature(FEATURE_FLAG.INBOX_VIEWS, true);
  count();
  expect(app.isFeatureEnabled(FEATURE_FLAG.INBOX_VIEWS)).toBe(true);
  expect(app.has_opted_out_capturing()).toBe(true);
  expect(app.sessionRecordingStarted()).toBe(false);
  expect(sent.map((event) => event.event)).toEqual(["$feature_enrollment_update"]);
  expect(sent[0]?.properties).toMatchObject({
    distinct_id: PERSON.accountId,
    $feature_flag: FEATURE_FLAG.INBOX_VIEWS,
    $feature_enrollment: true,
    $set: { "$feature_enrollment/inbox-views": true },
  });
  expect(JSON.stringify([sent, { ...localStorage }, document.cookie])).not.toContain("Ada");

  replay.apply({ ...NOT_SHARING, permitted: true });
  count();
  await vi.waitFor(() => expect(app.sessionRecordingStarted()).toBe(true));
  expect(sent.filter((event) => event.event === PRODUCT_EVENT.ACCOUNT_ACTION)).toHaveLength(1);

  replay.apply(NOT_SHARING);
  const before = sent.length;
  count();
  expect(app.sessionRecordingStarted()).toBe(false);
  expect(app.has_opted_out_capturing()).toBe(true);
  expect(app.get_distinct_id()).toBe(PERSON.accountId);
  expect(sent).toHaveLength(before);
});
