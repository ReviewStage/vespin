import assert from "node:assert/strict";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { ROW_GONE } from "@repo/sync";
import { test } from "vitest";
import { keptRowsMerged, taskSummariesKeeper } from "./task-list-kept-rows.js";
import type { PlanRow } from "./task-list-rows.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

/**
 * task-list-kept-rows.test.ts -- a window read where the task list is kept
 * on disk shows a row a write stands over as the write draws it, and a task
 * read outside the list only where the kept kinds hold no row of its key;
 * and each task is drawn with its agents as the list draws it, the very
 * summary while nothing of it moves, and drawn again as an agent's starting
 * grace ends.
 */

const INVITES = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const BILLING = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const DIGEST = "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32";

test("a window shows a write's drawn row over the kept one, drops one a write takes away, and shows a task read outside the list only where nothing kept holds its key", () => {
  const invites = planListRow(INVITES, "Invites");
  const billing = planListRow(BILLING, "Billing");
  const renamed = { ...invites, name: "Invites, renamed" };
  const outside = planListRow(DIGEST, "Digest");
  const staleBilling = { ...billing, name: "Billing, as read outside the list" };

  const shown = keptRowsMerged(
    [invites, billing],
    [renamed],
    new Map<string, PlanRow | typeof ROW_GONE>([
      [INVITES, renamed],
      [BILLING, ROW_GONE],
    ]),
    [outside, staleBilling],
  );

  assert.deepEqual(
    shown.map((row) => row.name),
    ["Invites, renamed", "Digest"],
  );
});

test("a task is drawn with its agents as the list draws it, the very summary while nothing of it moves, and drawn again as its agent's starting grace ends", () => {
  const keep = taskSummariesKeeper();
  const invites = planListRow(INVITES, "Invites");
  const agent = agentListRow(INVITES, 1_000);
  const graceEnds = 1_000 + STARTING_GRACE_MILLIS + 1;

  const [starting] = keep([invites], [agent], graceEnds - 1);
  const [again] = keep([invites], [agent], graceEnds - 1);
  const [ended] = keep([invites], [agent], graceEnds);

  assert.deepEqual(
    {
      working: starting?.agents?.working,
      same: again === starting,
      workingAfter: ended?.agents?.working,
      failedAfter: ended?.agents?.failed,
    },
    { working: 1, same: true, workingAfter: 0, failedAfter: 1 },
  );
});
