// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxItemOfRow, inboxRowOf } from "@repo/features/inbox-digest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppInboxRead } from "@repo/host/app-state";
import { type HeldRead, heldValue } from "@repo/host/held-read";
import type { PlacedInboxRow } from "@repo/host/inbox-rows";
import { POOL_INDEX, POOL_KIND, type PoolRowsKey } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { keptItemHome } from "../inbox-route.js";
import { inboxItemsQuery, LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { INBOX_ITEMS_REACH, useInboxItems, useKeptThread } from "./use-inbox-items.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const ON_TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

function asking(id: string, agentId: string): InboxItem {
  return {
    id,
    agentId,
    key: id.slice(-4),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Alert at 80%?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: `f${id.slice(1)}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "A failed email is retried as the agent sets it up.",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Retry once" }, { label: "Never retry" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 1_000,
      },
    ],
    postedAt: 1_000,
    updatedAt: 2_000,
  };
}

function placed(item: InboxItem, taskId: string | null): PlacedInboxRow {
  return { ...inboxRowOf(item), taskId };
}

const TASK_ITEM = asking("a1b2c3d4-0000-4000-8000-000000000001", "agent-a");

const AGENT_ITEM = asking("a1b2c3d4-0000-4000-8000-000000000002", "agent-b");

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("a session that keeps the Inbox on the device lists the account's kept threads by their task or agent, each keeping its digest", async () => {
  const asked: PoolRowsKey[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      asked.push(key);

      return heldUntilClosed(() => undefined);
    },
  });

  writeAppState({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_THREAD]: {
        [POOL_INDEX.WHOLE]: {
          [ACCOUNT.id]: { rows: [placed(TASK_ITEM, ON_TASK), placed(AGENT_ITEM, null)] },
        },
      },
    },
  });

  const drawn: HeldRead<AppInboxItems>[] = [];

  function Drawing(): null {
    drawn.push(useInboxItems(INBOX_ITEMS_REACH.WHOLE));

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

  const items = heldValue(drawn.at(-1) ?? { standing: "never" });
  const onTask = items?.[INBOX_SCOPE_KIND.TASK][ON_TASK] ?? [];
  const onAgent = items?.agents?.["agent-b"] ?? [];

  assert.deepEqual(asked.at(-1), {
    kind: POOL_KIND.INBOX_THREAD,
    index: POOL_INDEX.WHOLE,
    value: ACCOUNT.id,
  });
  assert.deepEqual(
    {
      onTask: onTask.map((item) => item.id),
      onAgent: onAgent.map((item) => item.id),
      openAsks: [...onTask, ...onAgent].map((item) => inboxRowOf(item).digest.openAsks.length),
    },
    { onTask: [TASK_ITEM.id], onAgent: [AGENT_ITEM.id], openAsks: [1, 1] },
  );
});

test("the account's whole feed is followed only while the Inbox is not kept on the device, and is read as it stands once it is again", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  const lay = (feed: AppInboxRead) =>
    writeAppState({
      ...signedInAs(ACCOUNT),
      [LIVE_READ.INBOX_ITEMS]: feed,
      [LIVE_READ.POOL_ROWS]: KEPT_ROWS,
    });

  const fedWith = (item: InboxItem): AppInboxRead => ({
    rows: { [INBOX_SCOPE_KIND.TASK]: { [ON_TASK]: [item] } },
  });

  const KEPT_ROWS = {
    [POOL_KIND.INBOX_THREAD]: {
      [POOL_INDEX.WHOLE]: { [ACCOUNT.id]: { rows: [placed(TASK_ITEM, ON_TASK)] } },
    },
  };

  const drawn: (readonly string[])[] = [];

  function Drawing(): null {
    const items = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE));
    drawn.push((items?.[INBOX_SCOPE_KIND.TASK][ON_TASK] ?? []).map((item) => item.id));

    return null;
  }

  const followers = () =>
    testQueryClientNow()
      .getQueryCache()
      .find({ queryKey: inboxItemsQuery().queryKey, exact: true })
      ?.getObserversCount() ?? 0;

  const nowDrawn = () => ({ followers: followers(), ids: drawn.at(-1) });

  lay(fedWith(TASK_ITEM));
  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Drawing)),
      ),
    );
  });
  await settleQueries();
  const fed = nowDrawn();

  await act(async () => lay({ rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true }));
  await settleQueries();
  const kept = nowDrawn();
  const drawsWhileKept = drawn.length;

  await act(async () => lay({ ...fedWith(AGENT_ITEM), stored: true }));
  await settleQueries();
  const redraws = drawn.length - drawsWhileKept;

  await act(async () => lay(fedWith(AGENT_ITEM)));
  const drawsOnceFedAgain = drawn.slice(drawsWhileKept + redraws);
  await settleQueries();

  assert.deepEqual(
    {
      fed,
      kept,
      redraws,
      fedAgain: nowDrawn(),
      drawsOnceFedAgain: new Set(drawsOnceFedAgain.map((ids) => ids.join())),
    },
    {
      fed: { followers: 1, ids: [TASK_ITEM.id] },
      kept: { followers: 0, ids: [TASK_ITEM.id] },
      redraws: 0,
      fedAgain: { followers: 1, ids: [AGENT_ITEM.id] },
      drawsOnceFedAgain: new Set([AGENT_ITEM.id]),
    },
  );
});

const ASKED = TASK_ITEM.thread?.[0] ?? assert.fail("the asking message");

const REPLY = {
  id: "f1b2c3d4-0000-4000-8000-000000000009",
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  member: { userId: ACCOUNT.id, name: ACCOUNT.name },
  text: "Retry once.",
  createdAt: 3_000,
};

test.each([
  {
    on: "its kept message rows, in thread order",
    rows: [REPLY, ASKED],
    digested: [ASKED],
  },
  {
    on: "its digest's newest messages while its kept rows have yet to hold them, once",
    rows: [ASKED],
    digested: [ASKED, REPLY],
  },
  {
    on: "its digest while its kept rows have yet to answer",
    rows: undefined,
    digested: [ASKED, REPLY],
  },
])("a kept thread's card draws its messages from $on", async ({ rows, digested }) => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  writeAppState({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
    ...(rows === undefined
      ? undefined
      : {
          [LIVE_READ.POOL_ROWS]: {
            [POOL_KIND.INBOX_MESSAGE]: {
              [POOL_INDEX.THREAD]: {
                [TASK_ITEM.id]: {
                  rows: rows.map((message) => ({ ...message, threadId: TASK_ITEM.id })),
                },
              },
            },
          },
        }),
  });

  const kept = inboxItemOfRow(inboxRowOf({ ...TASK_ITEM, thread: digested }));
  const drawn: (InboxItem | undefined)[] = [];

  function Card(): null {
    drawn.push(useKeptThread(kept));

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Card)),
      ),
    );
  });
  await settleQueries();

  assert.deepEqual(
    drawn.at(-1)?.thread?.map((message) => message.text),
    ["A failed email is retried as the agent sets it up.", "Retry once."],
  );
});

test("a link to a thread kept on the device finds its home among the keys still followed, never in a released key's rows", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  writeAppState({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_THREAD]: {
        [POOL_INDEX.ATTENTION]: { [ACCOUNT.id]: { rows: [placed(TASK_ITEM, ON_TASK)] } },
        [POOL_INDEX.WHOLE]: { [ACCOUNT.id]: { rows: [placed(AGENT_ITEM, null)] } },
      },
    },
  });

  const client = testQueryClientNow();
  const homes = () => [keptItemHome(client, TASK_ITEM.id), keptItemHome(client, AGENT_ITEM.id)];
  const released = homes();

  function Drawing(): null {
    useInboxItems(INBOX_ITEMS_REACH.WHOLE);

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
    { released, followed: homes() },
    {
      released: [{ agentId: "agent-a", taskId: ON_TASK }, undefined],
      followed: [
        { agentId: "agent-a", taskId: ON_TASK },
        { agentId: "agent-b", taskId: null },
      ],
    },
  );
});
