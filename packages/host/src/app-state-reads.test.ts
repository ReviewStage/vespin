import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppState } from "./app-state.js";
import { answerKeeper, selectInboxAttention } from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import { placedRow } from "./inbox-collections.js";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { runModeFor } from "./run-mode.js";
import { ITEM } from "./testing/agents-subject.js";

function listed(holder: string, id: string) {
  return { holder: { id: holder, labels: ["shared"] }, item: { id, words: ["shared"] } };
}

it("an answer kept after an entry is put first keeps every other entry the very one it was handed", () => {
  const keep = answerKeeper<readonly ReturnType<typeof listed>[]>();
  const first = listed("task", "first");
  const second = listed("task", "second");
  keep([first, second]);

  const moved = listed("task", "moved");
  const kept = keep([moved, first, second]);

  assert.equal(kept[1], first);
  assert.equal(kept[2], second);
});

function held(id: string, body: string) {
  return { rows: { task: { id, description: { body, assumptions: [] } } } };
}

it("an answer for another record keeps the very record it was handed, borrowing nothing from the one before", () => {
  const keep = answerKeeper<ReturnType<typeof held>>();
  keep(held("task-invites", "Send the invites"));

  const seats = held("task-seats", "Count the seats");

  assert.equal(keep(seats).rows.task, seats.rows.task);
});

const RUN = {
  launch: { captureOutput: undefined, profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

function signedInWithAttention(stored: boolean): AppState {
  const thread = (id: string, agentId: string, taskId: string | null) =>
    placedRow({ ...ITEM, id, key: id, agentId }, taskId);

  return {
    ...initialAppState(RUN, true, []),
    version: 1,
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      id: "user-a",
      email: "user-a@app.test",
      provider: ACCOUNT_PROVIDER.GITHUB,
    },
    [LIVE_READ.INBOX_ITEMS]: {
      rows: { [INBOX_SCOPE_KIND.TASK]: {} },
      ...(stored ? { stored: true } : undefined),
    },
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_THREAD]: {
        [POOL_INDEX.ATTENTION]: {
          "user-a": {
            rows: [
              thread("on-task", "agent-a", "task-1"),
              thread("on-agent", "agent-b", null),
              thread("also-on-task", "agent-c", "task-1"),
            ],
          },
          "user-b": { rows: [thread("elsewhere", "agent-d", null)] },
        },
      },
    },
  };
}

const attentionIds = (state: AppState) =>
  [...(selectInboxAttention(state) ?? [])].map(([holder, rows]) => [
    holder,
    rows.map((row) => row.id),
  ]);

it("the account's attention, kept on the device, counts each thread under its task or, with none, its agent, and is not read while the Inbox is kept whole", () => {
  const ids = attentionIds;

  assert.deepEqual(
    {
      lean: ids(signedInWithAttention(true)),
      whole: selectInboxAttention(signedInWithAttention(false)),
    },
    {
      lean: [
        ["task-1", ["on-task", "also-on-task"]],
        ["agent-b", ["on-agent"]],
      ],
      whole: undefined,
    },
  );
});

it("the account's attention goes on counting the threads it last answered while its read has failed", () => {
  const answered = signedInWithAttention(true);
  const counted = attentionIds(answered);
  const pool = answered[LIVE_READ.POOL_ROWS];

  const failed: AppState = {
    ...answered,
    [LIVE_READ.POOL_ROWS]: {
      ...pool,
      [POOL_KIND.INBOX_THREAD]: {
        ...pool[POOL_KIND.INBOX_THREAD],
        [POOL_INDEX.ATTENTION]: { "user-a": { failed: true } },
      },
    },
  };

  assert.deepEqual(attentionIds(failed), counted);
});
