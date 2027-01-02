// @vitest-environment jsdom

import assert from "node:assert/strict";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, type PoolRowsKey } from "@repo/host/pool-rows";
import { poolRowsQuery, useReadHold } from "@repo/host/react";
import { type ReadWindow, WINDOW_READ } from "@repo/host/read-window";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { usePoolRows, usePoolRowsRead, usePoolThreadRows, usePoolTurnsRows } from "./pool-rows.js";
import { fakeActPort, heldUntilClosed } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "./testing/copy-feedback.js";
import { messageRow, THREADS_MANAGER } from "./testing/manager-threads.js";

type Message = PoolKindRows[typeof POOL_KIND.INBOX_MESSAGE];

const THREAD_ID = "6f1d2a10-2c1d-4c7a-9a55-5e3b7b0f5f3e";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

function message(id: string, text: string): Message {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    createdAt: 1_800_000_000_000,
    threadId: THREAD_ID,
  };
}

const ASKED = message("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "Push to the release branch?");

const ANSWERED = message("1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", "Pushed.");

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

function withMessages(rows: readonly Message[]) {
  return {
    ...document,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_MESSAGE]: { [POOL_INDEX.THREAD]: { [THREAD_ID]: { rows } } },
    },
  };
}

test("a thread's messages draw from the pool's rows at the thread's index, reading until the host lays them", async () => {
  const asked: PoolRowsKey[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      asked.push(key);

      return heldUntilClosed(() => undefined);
    },
  });
  writeAppState(document);

  const drawn: ReadWindow<Message>[] = [];

  function Drawing(): null {
    drawn.push(usePoolRows(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, THREAD_ID));

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Drawing)));
  });

  await settleQueries();
  const before = drawn.at(-1)?.status;
  await act(async () => writeAppState(withMessages([ASKED, ANSWERED])));
  await settleQueries();

  assert.deepEqual(asked.at(-1), {
    kind: POOL_KIND.INBOX_MESSAGE,
    index: POOL_INDEX.THREAD,
    value: THREAD_ID,
  });
  assert.equal(before, WINDOW_READ.READING);
  assert.deepEqual(drawn.at(-1), {
    status: WINDOW_READ.ROWS,
    rows: [ASKED, ANSWERED],
    settled: true,
  });
});

test("a viewport's rows outside what a draw opens with still open the read, rounded up and held to the most, or left to the host's own", async () => {
  const asked: PoolRowsKey[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      asked.push(key);

      return heldUntilClosed(() => undefined);
    },
  });
  writeAppState(document);

  function Drawing(): null {
    usePoolRows(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, "manager-none", 0);
    usePoolRows(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, "manager-fraction", 12.5);
    usePoolRows(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, "manager-tall", 900);

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Drawing)));
  });
  await settleQueries();

  assert.deepEqual(
    [...new Map(asked.map((key) => [key.value, "shows" in key ? key.shows : undefined]))].sort(),
    [
      ["manager-fraction", 13],
      ["manager-none", undefined],
      ["manager-tall", 500],
    ],
  );
});

test("rows drawn for one account are never drawn for the next, while the same account's stand until its read lays them again", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });
  const dana = withMessages([ASKED]);
  writeAppState(dana);

  const drawn: ReadWindow<Message>[] = [];

  function Drawing(): null {
    drawn.push(usePoolRows(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, THREAD_ID));

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Drawing))));

  const drawnAfter = async (state: typeof document) => {
    drawn.length = 0;
    await act(async () => writeAppState(state));
    await settleQueries();

    return drawn.map((window) => (window.status === WINDOW_READ.ROWS ? window.rows : undefined));
  };

  const sam = signedInAs({ id: "user-sam", email: "sam@example.com", name: "Sam" });
  const reread = await drawnAfter(document);
  const switched = await drawnAfter({ ...dana, account: sam.account });
  const emptied = await drawnAfter(sam);

  assert.deepEqual(reread.at(-1), [ASKED]);
  assert.ok(switched.length > 0, "the switch draws again");
  assert.deepEqual([...new Set(emptied)], [undefined]);
});

test("one thread's rows are never drawn for the next while the next is read", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });
  writeAppState(withMessages([ASKED]));

  const drawn: ReadWindow<Message>[] = [];

  function Drawing({ threadId }: { readonly threadId: string }): null {
    drawn.push(usePoolRows(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, threadId));

    return null;
  }

  const draw = (threadId: string) =>
    act(async () => root?.render(withQueryClient(createElement(Drawing, { threadId }))));

  root = createRoot(globalThis.document.createElement("div"));
  await draw(THREAD_ID);
  const first = drawn.at(-1)?.status;
  drawn.length = 0;
  await draw("7a2e3b21-3d2e-4d8b-8b66-6f4c8c1a6a4f");

  assert.equal(first, WINDOW_READ.ROWS);
  assert.deepEqual([...new Set(drawn.map(({ status }) => status))], [WINDOW_READ.READING]);
});

test("a chat thread's and a transcript's rows stand through their own reread, and are never drawn for the next while it is read", async () => {
  fakeActPort({
    [ACT_KIND.POOL_THREAD_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_TURNS_FOLLOW]: () => heldUntilClosed(() => undefined),
  });

  const reply = messageRow("reply", 2, "root-a");

  const turn: PoolKindRows[typeof POOL_KIND.TURN] = {
    id: "turn-a",
    seq: 1,
    role: "assistant",
    parts: [{ type: "text", text: "Pushed." }],
    agentId: THREADS_MANAGER,
    call: OWN_TRANSCRIPT,
  };

  writeAppState({
    ...document,
    [LIVE_READ.POOL_THREAD]: { [THREADS_MANAGER]: { "root-a": { rows: [reply] } } },
    [LIVE_READ.POOL_TURNS]: { [THREADS_MANAGER]: { [OWN_TRANSCRIPT]: { rows: [turn] } } },
  });

  const drawn: (readonly string[] | undefined)[] = [];

  const idsOf = (window: ReadWindow<{ readonly id: string }>) =>
    window.status === WINDOW_READ.ROWS ? window.rows.map(({ id }) => id) : undefined;

  function Drawing(props: { readonly root: string; readonly callId?: string }): null {
    const thread = usePoolThreadRows(THREADS_MANAGER, props.root);

    const turns = usePoolTurnsRows({
      kind: TRANSCRIPT_KIND.AGENT,
      agentId: THREADS_MANAGER,
      ...(props.callId !== undefined && { callId: props.callId }),
    });

    drawn.push(idsOf(thread.window), idsOf(turns.window));

    return null;
  }

  const draw = (props: { readonly root: string; readonly callId?: string }) =>
    act(async () => root?.render(withQueryClient(createElement(Drawing, props))));

  root = createRoot(globalThis.document.createElement("div"));
  await draw({ root: "root-a" });
  await act(async () => writeAppState(document));
  await settleQueries();
  const reread = drawn.slice(-2);
  drawn.length = 0;
  await draw({ root: "root-b", callId: "call-b" });

  assert.deepEqual(reread, [["reply"], ["turn-a"]]);
  assert.ok(drawn.length > 0, "the switch draws again");
  assert.deepEqual([...new Set(drawn)], [undefined]);
});

test("every reader of one pool key shares one follow", async () => {
  const asked: PoolRowsKey[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      asked.push(key);

      return heldUntilClosed(() => undefined);
    },
  });
  writeAppState(document);

  function Drawing(): null {
    useReadHold(poolRowsQuery(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana"));
    usePoolRows(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana");
    usePoolRowsRead(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana");

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Drawing))));
  await settleQueries();

  assert.deepEqual(asked, [
    { kind: POOL_KIND.INBOX_THREAD, index: POOL_INDEX.WHOLE, value: "user-dana" },
  ]);
});
