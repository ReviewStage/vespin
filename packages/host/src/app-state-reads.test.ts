import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { rootOfThreadRead } from "@repo/features/manager-chat-thread-read";
import {
  APP_SETTING_DEFAULTS,
  NO_EXPERIMENTS,
  PULL_REQUEST_OPEN,
  type PullRequestOpen,
} from "@repo/settings";
import { expect, vi } from "vitest";
import type { AppHostRead, AppState, AppStateSnapshot } from "./app-state.js";
import {
  answerKeeper,
  inboxAttentionSelect,
  inboxItemAt,
  inboxItemsIn,
  openThreadAskIn,
  selectHeldChat,
  selectHeldChatThread,
  selectMessageSlice,
  selectPullRequestsOnGitHub,
  selectReaderThreads,
  selectThreadRoot,
  shareAppState,
} from "./app-state-reads.js";
import { initialAppState } from "./client/app-state-store.js";
import { placedRow } from "./inbox-collections.js";
import type { DrawnManagerThread } from "./manager-threads-pool.js";
import type { PooledMessage } from "./messages-pool.js";
import { POOL_INDEX, POOL_KIND, UNSEQUENCED } from "./pool-rows.js";
import { ITEM } from "./testing/agents-subject.js";
import { TEST_RUN } from "./testing/app-state.js";
import { messageRow } from "./testing/message-row.js";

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

it("shares an equal answer whole, its lists of rows with ids and without, copying no list", () => {
  const before = { rows: [listed("task", "first")], labels: [{ words: ["a"] }, { words: ["b"] }] };
  const next = structuredClone(before);
  const slice = vi.spyOn(Array.prototype, "slice");
  const push = vi.spyOn(Array.prototype, "push");
  const shared = shareAppState(before, next);
  const copies = slice.mock.calls.length + push.mock.calls.length;
  slice.mockRestore();
  push.mockRestore();

  assert.strictEqual(shared, before);
  assert.strictEqual(copies, 0);
});

it("shares the rows and fields that stand around one that moved, and answers what it was handed", () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => ({ id, said: [id] }));
  const before = { first: [a, b, c], count: 1, last: { said: ["z"] } };

  for (const first of [[c, a, b], [a, c], [a, b], [a, { id: "b", said: ["moved"] }, c], []]) {
    const next = { last: { said: ["z"] }, count: 2, first };
    const shared = shareAppState(before, structuredClone(next));

    assert.deepEqual(shared, next);
    assert.deepEqual(Object.keys(shared), ["last", "count", "first"]);
    assert.strictEqual(shared.last, before.last);

    for (const item of shared.first) {
      const same = before.first.find((was) => was?.id === item?.id);

      if (item?.said[0] !== "moved") assert.strictEqual(item, same);
    }
  }
});

it("drops a field that went, and tells an absent field from an undefined one", () => {
  const before = { said: ["a"], gone: undefined };
  const fewer = shareAppState<{ said: string[] }>(before, { said: ["a"] });
  assert.deepEqual(Object.keys(fewer), ["said"]);
  assert.strictEqual(fewer.said, before.said);

  const swapped = { said: before.said, other: undefined };
  assert.strictEqual(shareAppState<object>(before, swapped), swapped);
});

it("shares a list with holes by what it reads at each place", () => {
  const sparse: (string | undefined)[] = ["a"];
  sparse[2] = "c";

  assert.strictEqual(shareAppState(sparse, ["a", undefined, "c"]), sparse);
  assert.deepEqual(shareAppState(sparse, ["a", "b", "c"]), ["a", "b", "c"]);
  assert.deepEqual(shareAppState(["a"], sparse), sparse);
});

function signedInWithAttention(stored: boolean): AppState {
  const thread = (id: string, agentId: string, taskId: string | null) =>
    placedRow({ ...ITEM, id, key: id, agentId }, taskId);

  return {
    ...initialAppState(TEST_RUN, true, []),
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

it("an inbox item is found where its place says, then anywhere the feed holds it", () => {
  const onTask = { ...ITEM, id: "on-task", agentId: "agent-1" };
  const onAgent = { ...ITEM, id: "on-agent", agentId: "agent-2" };
  const moved = { ...onTask, title: "Moved" };

  const items = {
    [INBOX_SCOPE_KIND.TASK]: { "task-1": [onTask], "task-2": [moved] },
    agents: { "agent-2": [onAgent] },
  };

  expect(inboxItemsIn(items)).toEqual([onTask, moved, onAgent]);
  expect(inboxItemsIn(undefined)).toEqual([]);

  expect(inboxItemAt(items, { itemId: "on-task", taskId: "task-2" })).toBe(moved);
  expect(inboxItemAt(items, { itemId: "on-task", taskId: "task-gone" })).toBe(onTask);
  expect(inboxItemAt(items, { itemId: "on-agent", agentId: "agent-2", taskId: null })).toBe(
    onAgent,
  );
  expect(inboxItemAt(items, { itemId: "on-agent", taskId: null })).toBe(onAgent);
  expect(inboxItemAt(items, { itemId: "gone", taskId: null })).toBeUndefined();
  expect(inboxItemAt(undefined, { itemId: "on-task", taskId: "task-1" })).toBeUndefined();
});

it("a chat thread's ask is found only while it is open, on its own agent", () => {
  const closed = {
    ...ITEM,
    id: "closed",
    agentId: "agent-1",
    chatThread: "root",
    status: INBOX_STATUS.CLOSED,
  };

  const open = { ...closed, id: "open", status: INBOX_STATUS.OPEN };
  const items = { [INBOX_SCOPE_KIND.TASK]: { "task-1": [closed] }, agents: { "agent-1": [open] } };

  expect(openThreadAskIn(items, "agent-1", "root")).toBe(open);
  expect(openThreadAskIn(items, "agent-2", "root")).toBeUndefined();
  expect(openThreadAskIn(items, "agent-1", "other")).toBeUndefined();
});

const MANAGER = "manager-a";

function pooledRow(id: string, seq: number, fields: Partial<PooledMessage> = {}): PooledMessage {
  const row = { ...messageRow(id, seq), ...fields };

  return { ...row, files: [], topLevel: row.threadRoot === null };
}

function withThread(rows: readonly PooledMessage[], kept: boolean): AppState {
  return {
    ...initialAppState(TEST_RUN, true, []),
    version: 1,
    [LIVE_READ.POOL_THREAD]: {
      [MANAGER]: { "chat-root": kept ? { rows, kept: true } : { rows } },
    },
  };
}

it("a thread's slice is its newest replies over its root, with its asks and its standing apart, and keeps its items while only its standing moves", () => {
  const thread = { count: 3, lastAt: 4, repliers: [], asked: [] };
  const replies = [4, 3, 2].map((seq) => pooledRow(`m-${seq}`, seq, { threadRoot: "chat-root" }));
  const ask = pooledRow("ask", 9, { agentId: null, chatId: null, itemId: "item-a" });
  const rows = [...replies, pooledRow("root", 1, { thread }), ask];
  const select = selectMessageSlice({ agentId: MANAGER, root: "chat-root" }, 2);
  const kept = withThread(rows, true);
  const first = select(kept);

  assert.deepEqual(
    first.items.map(({ id }) => id),
    ["m-4", "m-3", "root"],
  );
  assert.deepEqual(first.asks, [ask]);
  assert.equal(first.before, 3);
  assert.deepEqual([first.hasOlder, first.backfilling, first.synced], [true, true, false]);
  assert.equal(select({ ...kept }), first);

  const live = select(withThread(rows, false));
  assert.equal(live.items, first.items);
  assert.deepEqual([live.backfilling, live.synced], [false, true]);

  const whole = selectMessageSlice({ agentId: MANAGER, root: "chat-root" })(kept);
  assert.deepEqual([whole.items.length, whole.hasOlder, whole.before], [4, false, undefined]);
});

it("a chat's slice has older messages past one page, and an unread chat's is empty and backfilling", () => {
  const select = selectMessageSlice({ agentId: MANAGER });
  const unread = select({ ...initialAppState(TEST_RUN, true, []), version: 1 });
  assert.deepEqual([unread.items, unread.hasOlder, unread.backfilling], [[], false, true]);

  const rows = Array.from({ length: 51 }, (_, at) => pooledRow(`m-${51 - at}`, 51 - at));

  const paged = select({
    ...initialAppState(TEST_RUN, true, []),
    version: 1,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows } } },
    },
  });

  assert.deepEqual(
    [paged.items.length, paged.hasOlder, paged.before, paged.synced],
    [50, true, 2, true],
  );
});

interface Pooled {
  readonly chat?: AppHostRead<readonly PooledMessage[]>;
  readonly threads?: Readonly<Record<string, AppHostRead<readonly PooledMessage[]>>>;
}

function pooledState({ chat, threads = {} }: Pooled): AppStateSnapshot {
  return {
    window: { fullScreen: false },
    ...initialAppState(TEST_RUN, true, []),
    version: 1,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: {
        [POOL_INDEX.CHAT]: chat === undefined ? {} : { [MANAGER]: chat },
      },
    },
    [LIVE_READ.POOL_THREAD]: { [MANAGER]: threads },
  };
}

function chatRows(count: number): readonly PooledMessage[] {
  return Array.from({ length: count }, (_, at) => pooledRow(`m-${count - at}`, count - at));
}

function unsent(clientKey: string, createdAt: number, threadRoot: string | null = null) {
  return pooledRow(clientKey, UNSEQUENCED, { clientKey, createdAt, threadRoot, chatId: null });
}

it("a chat draws from the device's rows, and is still reading while it holds none", () => {
  const select = selectHeldChat(MANAGER);
  assert.equal(select(pooledState({})), undefined);
  assert.equal(select(pooledState({ chat: { rows: [], kept: true } })), undefined);

  const kept = select(pooledState({ chat: { rows: chatRows(2), kept: true } }));
  assert.deepEqual(
    [kept?.kept, kept?.rows?.messages.map(({ id }) => id), kept?.rows?.before],
    [true, ["chat-m-2", "chat-m-1"], undefined],
  );
});

it("a chat's first page off the device has older messages until its live read says otherwise, and keeps its messages as it lands", () => {
  const select = selectHeldChat(MANAGER);
  const rows = chatRows(50);
  assert.equal(select(pooledState({ chat: { rows, kept: true } }))?.rows?.before, 1);
  assert.equal(select(pooledState({ chat: { rows } }))?.rows?.before, undefined);

  const longer = chatRows(51);
  const painted = select(pooledState({ chat: { rows: longer, kept: true } }));
  const live = select(pooledState({ chat: { rows: longer } }));
  assert.equal(live?.rows, painted?.rows);
  assert.deepEqual([live?.kept, live?.rows?.messages.length], [undefined, 51]);
});

it("a chat's unsent messages stand apart from its messages, a thread's unsent replies among them, each once", () => {
  const reply = unsent("reply", 1, "chat-root");
  const shared = unsent("shared", 3, "chat-root");

  const chat = selectHeldChat(MANAGER)(
    pooledState({
      chat: { rows: [unsent("top", 2), shared, ...chatRows(1)] },
      threads: { "chat-root": { rows: [reply, shared], kept: true } },
    }),
  )?.rows;

  assert.deepEqual(
    [chat?.messages.map(({ id }) => id), chat?.sending?.map(({ clientKey }) => clientKey)],
    [["chat-m-1"], ["reply", "top", "shared"]],
  );
});

it("a thread draws its root and replies from the device, with older replies while it holds fewer than its count", () => {
  const thread = { count: 3, lastAt: 4, repliers: [], asked: [] };
  const replies = [4, 3].map((seq) => pooledRow(`m-${seq}`, seq, { threadRoot: "chat-root" }));

  const state = pooledState({
    threads: {
      "chat-root": {
        rows: [unsent("going", 9, "chat-root"), ...replies, pooledRow("root", 1, { thread })],
        kept: true,
      },
    },
  });

  const read = selectHeldChatThread(MANAGER, "chat-root")(state)?.rows;
  assert.deepEqual(
    [read?.root?.id, read?.messages.map(({ id }) => id), read?.before],
    ["chat-root", ["chat-m-4", "chat-m-3"], 3],
  );
});

it("a thread opened by one of its replies is read by its root from the device once the reply's row lands", () => {
  const reply = pooledRow("m-2", 2, { threadRoot: "chat-root" });
  const root = selectThreadRoot(MANAGER, "chat-m-2");
  const reading = pooledState({ threads: {} });

  const answered = pooledState({
    threads: {
      "chat-m-2": { rows: [reply] },
      "chat-root": { rows: [reply, pooledRow("root", 1)] },
    },
  });

  const read = selectHeldChatThread(MANAGER, "chat-root")(answered)?.rows;

  assert.deepEqual([root(reading), root(answered)], [undefined, "chat-root"]);
  assert.deepEqual(
    [read?.root?.id, read?.messages.map(({ id }) => id)],
    ["chat-root", ["chat-m-2"]],
  );
});

it("a reader's threads are still reading until the device's own rows land, and say where that read failed", () => {
  const reading = (device: AppHostRead<readonly DrawnManagerThread[]> | undefined) =>
    selectReaderThreads("user-dana")({
      ...pooledState({}),
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MANAGER_THREAD]: {
          [POOL_INDEX.WHOLE]: device === undefined ? {} : { "user-dana": device },
        },
      },
    });

  assert.deepEqual(
    [reading(undefined), reading({ rows: [] }), reading({ failed: true })],
    [undefined, { rows: { threads: [] } }, { failed: true }],
  );
});

it("a message sought in a chat names its thread's root from the device's row alone, and a deleted one names none", () => {
  const sought = selectHeldChatThread(MANAGER, "chat-m-2");

  const answered = (rows: readonly PooledMessage[]) =>
    sought(pooledState({ threads: { "chat-m-2": { rows } } }))?.rows;

  const reply = answered([pooledRow("m-2", 2, { threadRoot: "chat-root" })]);
  const top = answered([pooledRow("m-2", 2)]);
  const deleted = answered([]);

  assert.equal(sought(pooledState({ threads: {} })), undefined);
  assert.deepEqual([reply, top, deleted].map(rootOfThreadRead), [
    "chat-root",
    "chat-m-2",
    undefined,
  ]);
  assert.deepEqual(deleted?.messages, []);
});

it("pull requests open on GitHub only for a signed-in account that chose it", () => {
  const signedIn = signedInWithAttention(false);

  const choosing = (state: AppState, pullRequestOpen?: PullRequestOpen): AppStateSnapshot => ({
    ...state,
    window: { fullScreen: false },
    settings: {
      stored: { ...APP_SETTING_DEFAULTS, ...(pullRequestOpen && { pullRequestOpen }) },
      experiments: NO_EXPERIMENTS,
      accountRead: true,
    },
  });

  expect({
    chosen: selectPullRequestsOnGitHub(choosing(signedIn, PULL_REQUEST_OPEN.GITHUB)),
    untouched: selectPullRequestsOnGitHub(choosing(signedIn)),
    signedOut: selectPullRequestsOnGitHub(
      choosing({ ...initialAppState(TEST_RUN, true, []), version: 1 }, PULL_REQUEST_OPEN.GITHUB),
    ),
  }).toEqual({ chosen: true, untouched: false, signedOut: false });
});
