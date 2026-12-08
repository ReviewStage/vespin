// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxRowOf } from "@repo/features/inbox-digest";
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
import type { AppInboxItems } from "@repo/host/app-state";
import { type HeldRead, heldValue } from "@repo/host/held-read";
import type { PlacedInboxRow } from "@repo/host/inbox-rows";
import { POOL_INDEX, POOL_KIND, type PoolRowsKey } from "@repo/host/pool-rows";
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
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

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

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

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
