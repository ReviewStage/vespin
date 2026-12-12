import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_STATUS, INBOX_WIRE_VERSION, type InboxItem } from "@repo/features/inbox-wire";
import { closedNote, NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { agentGoneFacts } from "@repo/features/shown-agent-read";
import {
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import { expect, test } from "vitest";
import { failureShown, installShownFailureReporter } from "./failure-report.js";
import { refusedSettles } from "./tasks/inbox-close.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";

const INBOX_ITEM: InboxItem = {
  id: "11111111-1111-4111-8111-111111111111",
  agentId: "22222222-2222-4222-8222-222222222222",
  key: "already-answered",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Ship release",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1,
  updatedAt: 2,
};

test("a read the service refused as not found, its agent deleted, is reported as a refusal", () => {
  const kinds: ShownFailureReport["kind"][] = [];

  const uninstall = installShownFailureReporter((report) => {
    kinds.push(report.kind);

    return undefined;
  }, testQueryClientNow());

  failureShown({
    surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_READ,
    cause: agentGoneFacts(undefined),
    about: { agentId: "agent-fixture" },
  }).shown();
  uninstall();

  assert.deepEqual(kinds, ["refused"]);
});

test("closing an inbox item the server already settled is reported as a refusal, not an unexpected error", () => {
  const reports: ShownFailureReport[] = [];

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  const settled: InboxItem = { ...INBOX_ITEM, status: INBOX_STATUS.ANSWERED };

  const refusal = refusedSettles(
    { items: [INBOX_ITEM], keys: ["key-1"] },
    [{ item: settled, taken: false }],
    (answer) =>
      "failure" in answer ? undefined : answer.taken ? undefined : NOT_RESOLVED[answer.item.status],
    closedNote,
    FAILURE_SURFACE.INBOX_CLOSE,
  );

  expect(refusal).toBeDefined();

  if (refusal !== undefined) failureShown(refusal.failure).shown();
  uninstall();

  expect(reports.map((report) => report.kind)).toEqual([FAILURE_KIND.REFUSED]);
  expect(reports[0]?.cause).toEqual({ code: INBOX_STATUS.ANSWERED });
});

test("closing an inbox item that failed to reach the service stays an unexpected error", () => {
  const reports: ShownFailureReport[] = [];

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  const refusal = refusedSettles(
    { items: [INBOX_ITEM], keys: ["key-2"] },
    [{ failure: AGENT_CALL_FAILURE.UNANSWERED }],
    (answer) => ("failure" in answer ? "Could not reach the service." : undefined),
    closedNote,
    FAILURE_SURFACE.INBOX_CLOSE,
  );

  expect(refusal).toBeDefined();

  if (refusal !== undefined) failureShown(refusal.failure).shown();
  uninstall();

  expect(reports.map((report) => report.kind)).toEqual([FAILURE_KIND.UNEXPECTED]);
});
