import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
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

test("a read that fails as its page goes is not reported, and one on a page that is back is", async () => {
  const { reportShownFailure } = startWebSentry({
    dsn: "https://key@sentry.test/1",
    environment: "test",
    release: "test",
  });

  const reported = () => reportShownFailure(UNREAD_TRANSCRIPT)?.eventId !== undefined;

  await vi.waitFor(() => expect(reported()).toBe(true));

  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  expect(reported()).toBe(false);

  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  expect(reported()).toBe(true);
});
