import assert from "node:assert/strict";
import { agentGoneFacts } from "@repo/features/shown-agent-read";
import { FAILURE_SURFACE, type ShownFailureReport } from "@repo/features/shown-failure";
import { test } from "vitest";
import { failureShown, installShownFailureReporter } from "./failure-report.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";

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
