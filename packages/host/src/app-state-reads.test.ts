import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_REACTION } from "@repo/features/manager-chat-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { expect } from "vitest";
import { type AppState, NO_MESSAGE_SENDS, QUEUED_MESSAGE_SEND_KIND } from "./app-state.js";
import {
  answerKeeper,
  inboxAttentionSelect,
  LIVE_MARK_WORDS,
  selectItemMarks,
  selectLiveMark,
  selectMessageSends,
  selectQueuedMessageSends,
  selectRefusedMessageSends,
} from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import { placedRow } from "./inbox-collections.js";
import type { PooledMessage } from "./messages-pool.js";
import { POOL_INDEX, POOL_KIND, UNSEQUENCED } from "./pool-rows.js";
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

const attentionIds = (select: ReturnType<typeof inboxAttentionSelect>, state: AppState) =>
  [...(select(state) ?? [])].map(([holder, rows]) => [holder, rows.map((row) => row.id)]);

const FAILED_READ = { failed: true } as const;

function withAttention(
  state: AppState,
  readerId: string,
  read: typeof FAILED_READ | undefined,
): AppState {
  const pool = state[LIVE_READ.POOL_ROWS];

  return {
    ...state,
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      id: readerId,
      email: `${readerId}@app.test`,
      provider: ACCOUNT_PROVIDER.GITHUB,
    },
    [LIVE_READ.POOL_ROWS]: {
      ...pool,
      [POOL_KIND.INBOX_THREAD]: {
        ...pool[POOL_KIND.INBOX_THREAD],
        [POOL_INDEX.ATTENTION]: read === undefined ? {} : { [readerId]: read },
      },
    },
  };
}

it("the account's attention, kept on the device, counts each thread under its task or, with none, its agent, and is not read while the Inbox is kept whole", () => {
  const select = inboxAttentionSelect();
  const ids = (state: AppState) => attentionIds(select, state);

  assert.deepEqual(
    {
      lean: ids(signedInWithAttention(true)),
      whole: select(signedInWithAttention(false)),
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

it("the account's attention goes on counting the threads it last answered while its read has failed, and counts none once the reader changed or its read is gone", () => {
  const answered = signedInWithAttention(true);
  const select = inboxAttentionSelect();
  const counted = attentionIds(select, answered);
  const whileFailed = attentionIds(select, withAttention(answered, "user-a", FAILED_READ));
  attentionIds(select, withAttention(answered, "user-b", FAILED_READ));
  const afterAnother = attentionIds(select, withAttention(answered, "user-a", FAILED_READ));
  attentionIds(select, answered);
  const afterGone = attentionIds(select, withAttention(answered, "user-a", undefined));

  assert.deepEqual(
    { whileFailed, afterAnother, afterGone },
    { whileFailed: counted, afterAnother: [], afterGone: [] },
  );
});

function itemRow(id: string, seq: number, clientKey: string | null): PooledMessage {
  return {
    id,
    itemId: ITEM.id,
    agentId: null,
    chatId: null,
    seq,
    clientKey,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-a",
    name: "Ada",
    text: "Ship it.",
    ask: null,
    answers: null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: seq,
    editedAt: null,
    reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
    reactionCounts: [1],
    reactionsReacted: [false],
    reactionEmoji: ["👍"],
    reactorKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
    reactorNames: ["Grace"],
    reactorUserIds: ["user-g"],
    pinnedAt: null,
    pinnedByName: null,
    pinnedById: null,
    thread: null,
    slackMirrored: false,
    files: [],
    topLevel: true,
  };
}

function withItemRows(applied: boolean): AppState {
  const state = initialAppState(RUN, true, []);

  return {
    ...state,
    version: 1,
    syncApplied: applied ? [SYNC_FAMILY.MESSAGES.switch] : [],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: {
        [POOL_INDEX.ITEM]: {
          [ITEM.id]: {
            rows: [
              itemRow("5b1c2d3e-0000-4000-8000-000000000001", 4, null),
              itemRow("pending-reply-key", UNSEQUENCED, "pending-reply-key"),
            ],
          },
        },
      },
    },
  };
}

it("an Inbox item's marks are read only from its sequenced rows, and only once the device keeps messages", () => {
  const select = selectItemMarks([ITEM.id]);

  const marked = (applied: boolean) =>
    [...select(withItemRows(applied))].map(([id, message]) => [
      id,
      message.reactions?.map((reaction) => [reaction.kind, reaction.count]),
    ]);

  assert.deepEqual(
    { kept: marked(true), notKept: marked(false) },
    {
      kept: [["5b1c2d3e-0000-4000-8000-000000000001", [[MANAGER_CHAT_REACTION.THUMBS_UP, 1]]]],
      notKept: [],
    },
  );
});

it("selectMessageSends returns empty defaults when unset and exposes queued and refused sends when present", () => {
  const empty = { ...initialAppState(RUN, true, []), version: 1, window: { fullScreen: false } };

  expect(selectMessageSends(empty)).toBe(NO_MESSAGE_SENDS);
  expect(selectQueuedMessageSends(empty)).toEqual([]);
  expect(selectRefusedMessageSends(empty)).toEqual([]);

  const queued = [
    {
      kind: QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE,
      key: "k-1",
      itemId: ITEM.id,
      taskId: null,
      text: "On the subway",
      at: 1_000,
    },
  ] as const;

  const refused = [
    {
      kind: QUEUED_MESSAGE_SEND_KIND.CHAT_SEND,
      key: "k-2",
      agentId: "agent-1",
      text: "Blocked",
      at: 2_000,
      failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
    },
  ] as const;

  const populated = { ...empty, messageSends: { queued, refused } };

  expect(selectQueuedMessageSends(populated)).toEqual(queued);
  expect(selectRefusedMessageSends(populated)).toEqual(refused);
});

it("a machine with no internet and a service that can't be reached are told apart", () => {
  const wordWhen = (network: Pick<AppState["network"], "online" | "reachable">) => {
    const mark = selectLiveMark({
      ...initialAppState(RUN, true, []),
      version: 1,
      window: { fullScreen: false },
      network: { ...initialAppState(RUN, true, []).network, ...network },
    });

    return mark === undefined ? undefined : LIVE_MARK_WORDS[mark].word;
  };

  expect(wordWhen({ online: false, reachable: true })).toBe("You're offline");
  expect(wordWhen({ online: false, reachable: false })).toBe("You're offline");
  expect(wordWhen({ online: true, reachable: false })).toBe("Reconnecting to Vespin");
  expect(wordWhen({ online: true, reachable: true })).toBe(undefined);
});
