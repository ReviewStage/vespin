// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, type PoolRowsOlder, UNSEQUENCED } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import {
  type DrawnThreadRow,
  messageRow as message,
  threadRow as thread,
} from "../testing/manager-threads.js";
import { useReaderThreadsPage } from "./reader-threads.js";
import { type FeedThreads, useFeedThreads } from "./use-feed-threads.js";

type Thread = DrawnThreadRow;

const READER = "user-dana";

const document = signedInAs({ id: READER, email: "dana@example.com", name: "Dana" });

const replies = [2, 3, 4, 5].map((seq) => message(`r${seq}`, seq, "chat-one"));

const TYPED_ANSWER = { ...message("typed-answer", 7, "chat-one"), settlesAsk: true };

const ANSWER = {
  ...message("answer", 6, "chat-one"),
  itemId: "item-cut",
  answers: { ask: "00000000-0000-4000-8000-000000000001", reply: INBOX_REPLY.APPROVED },
};

const QUEUED = {
  ...message("local-queued", UNSEQUENCED, "chat-one"),
  createdAt: 1_900_000_000_000,
};

const REFUSED = {
  ...message("local-refused", UNSEQUENCED, "chat-two"),
  createdAt: 1_900_000_000_001,
  refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

async function drawn(rows: readonly Thread[], painted = false): Promise<FeedThreads[]> {
  const draws: FeedThreads[] = [];

  function Drawing(): null {
    draws.push(useFeedThreads(READER, undefined));

    return null;
  }

  writeAppState({
    ...document,
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MANAGER_THREAD]: {
        [POOL_INDEX.WHOLE]: { [READER]: painted ? { rows, kept: true } : { rows } },
      },
    },
  });
  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Drawing)),
      ),
    );
  });
  await settleQueries();

  return draws;
}

test("under device messages the threads list draws the device's thread rows with their latest replies, a pending reply lifts its thread's activity while a refused one does not, and older pages stop once the device says it holds the end", async () => {
  const asked: PoolRowsOlder[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_OLDER]: (key) => {
      asked.push(key);

      return Promise.resolve({ more: false });
    },
  });

  const draws = await drawn([
    thread("one", [...replies, ANSWER, TYPED_ANSWER, QUEUED]),
    thread("two", [REFUSED]),
  ]);

  const held = draws.at(-1);

  assert.equal(held?.pending, false);
  assert.deepEqual(
    held?.threads.map((shown) => ({
      root: shown.root.id,
      replies: shown.replies.map((reply) => reply.id),
      earlier: shown.askedEarlier.map((reply) => reply.id),
      activityAt: shown.lastActivityAt,
    })),
    [
      {
        root: "chat-one",
        replies: ["chat-r3", "chat-r4", "chat-r5"],
        earlier: ["chat-r2"],
        activityAt: 1_900_000_000_000,
      },
      { root: "chat-two", replies: [], earlier: [], activityAt: 1 },
    ],
  );

  await act(async () => held?.older?.());
  await settleQueries();

  assert.deepEqual(asked, [
    { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: READER },
  ]);
  assert.equal(draws.at(-1)?.older, undefined);
});

test("under device messages a threads list the device has only painted its first screen of draws those threads, reads as pending, and asks no older page", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  const last = (await drawn([thread("one", replies)], true)).at(-1);

  assert.deepEqual(
    {
      threads: last?.threads.map((shown) => shown.root.id),
      pending: last?.pending,
      older: last?.older,
    },
    { threads: ["chat-one"], pending: true, older: undefined },
  );
});

test("under device messages the reader's threads come from the device's rows alone, and only those rows are followed", async () => {
  const followed = new Set<string>();

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: ({ kind }) => {
      followed.add(kind);

      return heldUntilClosed(() => undefined);
    },
    [ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW]: () => {
      followed.add("service");

      return heldUntilClosed(() => undefined);
    },
  });
  writeAppState({
    ...document,
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.MANAGER_THREADS]: { [READER]: { rows: { threads: [] } } },
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MANAGER_THREAD]: {
        [POOL_INDEX.WHOLE]: { [READER]: { rows: [thread("one", replies)] } },
      },
    },
  });

  let roots: readonly string[] | undefined;

  function Drawing(): null {
    roots = useReaderThreadsPage(READER)?.threads.map((shown) => shown.root.id);

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Drawing)),
      ),
    );
  });
  await settleQueries();

  assert.deepEqual(
    { roots, followed: [...followed] },
    { roots: ["chat-one"], followed: [POOL_KIND.MANAGER_THREAD] },
  );
});
