import assert from "node:assert/strict";
import { pageTab } from "@repo/ui/tab-strip-model";
import { test } from "vitest";
import { keptPagesAfter } from "./kept-pages.js";

const [FUNNEL, RETENTION, PRICING, ONBOARDING] = [
  "funnel",
  "retention",
  "pricing",
  "onboarding",
].map((id) => pageTab(id));

test("a fourth page shown lets go of the page shown longest ago, and those kept stay in the order they were first kept", () => {
  assert.ok(FUNNEL && RETENTION && PRICING && ONBOARDING);
  const open = [FUNNEL, RETENTION, PRICING, ONBOARDING];

  const kept = [FUNNEL, RETENTION, PRICING, FUNNEL].reduce(
    (was, shown) => keptPagesAfter(was, open, shown),
    keptPagesAfter([], open, undefined),
  );

  const after = keptPagesAfter(kept, open, ONBOARDING);
  assert.deepEqual(
    after.map((each) => each.tab),
    [FUNNEL, PRICING, ONBOARDING],
  );
});
