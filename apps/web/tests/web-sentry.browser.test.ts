import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import { reportUnexpected } from "@repo/runtime/effect";
import { getClient } from "@sentry/browser";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { startWebSentry } from "../src/app/web-sentry";
import "../src/app/web-sentry-sdk";

const UNREAD_TRANSCRIPT: ShownFailureReport = {
  surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_READ,
  kind: FAILURE_KIND.UNEXPECTED,
  cause: FAILURE_CONDITION.UNREAD,
  about: { agentId: "agent-fixture" },
  state: { online: true, account: "signed-in", updateNeeded: false },
};

const { errorReporting, reportShownFailure } = startWebSentry({
  dsn: "https://key@sentry.test/1",
  environment: "test",
  release: "test",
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
