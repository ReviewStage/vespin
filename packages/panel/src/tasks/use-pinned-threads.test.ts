// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, type PoolRowsKey } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { messageRow, THREADS_MANAGER, threadRow } from "../testing/manager-threads.js";
import { type PinnedThreads, usePinnedThreads } from "./use-pinned-threads.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

type Message = PoolKindRows[typeof POOL_KIND.MESSAGE];

type Listed = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

async function drawn(
  held: { rows: readonly Message[] } | { failed: true },
  listed: readonly Listed[] = [],
): Promise<PinnedThreads[]> {
  const draws: PinnedThreads[] = [];

  function Drawing(): null {
    draws.push(usePinnedThreads(THREADS_MANAGER));

    return null;
  }

  writeAppState({
    ...document,
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.PINNED]: { [THREADS_MANAGER]: held } },
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { "user-dana": { rows: listed } } },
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

test("under device messages the Pinned tab draws the threads the device's messages pin, newest pinned first, with their read marks and reminders, keeping a pinned reply older than the latest replies and one that settles an ask", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  const pinnedEarly = { ...messageRow("r2", 2, "chat-one"), pinnedAt: 40, pinnedByName: "Dana" };

  const pinnedAnswer = {
    ...messageRow("answer", 6, "chat-one"),
    settlesAsk: true,
    pinnedAt: 41,
    pinnedByName: "Dana",
  };

  const later = [3, 4, 5].map((seq) => messageRow(`r${seq}`, seq, "chat-one"));
  const unpinnedEarly = messageRow("r1", 1.5, "chat-one");

  const remindAt = 1_900_000_000_000;

  const draws = await drawn(
    {
      rows: [
        { ...messageRow("two", 1), pinnedAt: 30 },
        pinnedAnswer,
        ...later,
        pinnedEarly,
        unpinnedEarly,
        messageRow("one", 1),
      ],
    },
    [{ ...threadRow("one", []), remindAt }],
  );

  const held = draws.at(-1);

  assert.equal(held?.fromDevice, true);
  assert.deepEqual(
    held?.threads?.map((shown) => ({
      root: shown.root.id,
      replies: shown.replies.map((reply) => reply.id),
      earlier: shown.askedEarlier.map((reply) => reply.id),
      unread: shown.unread,
      remindAt: shown.remindAt,
    })),
    [
      {
        root: "chat-one",
        replies: ["chat-r2", "chat-r3", "chat-r4", "chat-r5", "chat-answer"],
        earlier: ["chat-r1"],
        unread: true,
        remindAt,
      },
      { root: "chat-two", replies: [], earlier: [], unread: false, remindAt: null },
    ],
  );
});

test("a Pinned tab whose device read failed asks the device to read that Manager's pins again", async () => {
  const reread: PoolRowsKey[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_RETRY]: (key) => {
      reread.push(key);

      return Promise.resolve();
    },
  });

  const draws = await drawn({ failed: true });

  assert.equal(draws.at(-1)?.failed, true);
  await act(async () => draws.at(-1)?.retry());
  await settleQueries();

  assert.deepEqual(reread, [
    { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.PINNED, value: THREADS_MANAGER },
  ]);
});
