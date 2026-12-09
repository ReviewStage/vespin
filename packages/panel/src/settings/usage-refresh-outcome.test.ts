import assert from "node:assert/strict";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import type { ShownFailureReport } from "@repo/features/shown-failure";
import { test } from "vitest";
import { failureShown, installShownFailureReporter } from "../failure-report.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { usageRefreshAnswered } from "./usage-refresh-outcome.js";

const PLAN: SubscriptionKeySummary = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  id: "plan-fixture",
  hint: "fixture",
  addedAt: 1_000,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  statusAt: 1_000,
  position: 0,
  usageHeardAt: 2_000,
};

test("a refresh the service answered without new usage is reported as a refusal", () => {
  const kinds: ShownFailureReport["kind"][] = [];

  const uninstall = installShownFailureReporter((report) => {
    kinds.push(report.kind);

    return undefined;
  }, testQueryClientNow());

  const notice = usageRefreshAnswered({ keys: [], subscriptions: [PLAN] }, PLAN);
  assert.ok("failure" in notice && notice.failure !== undefined);
  failureShown(notice.failure).shown();
  uninstall();

  assert.deepEqual(kinds, ["refused"]);
});
