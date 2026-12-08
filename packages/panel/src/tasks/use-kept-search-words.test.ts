// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxItemOfRow, inboxRowOf } from "@repo/features/inbox-digest";
import type { AgentInboxKeptWordsParams } from "@repo/features/inbox-service-search";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import {
  type KeptSearchWords,
  searchWordsOf,
  useKeptSearchWords,
} from "./use-kept-search-words.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

function thread(id: string, title: string, said: string): InboxItem {
  return {
    id,
    agentId: "agent-a",
    key: id.slice(-4),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: `f${id.slice(1)}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: said,
        createdAt: 1_000,
      },
    ],
    postedAt: 1_000,
    updatedAt: 1_000,
  };
}

const KEPT = thread(
  "a1b2c3d4-0000-4000-8000-000000000001",
  "Alerts wired",
  "The pager fires twice.",
);

const WHOLE = thread("a1b2c3d4-0000-4000-8000-000000000002", "Retries", "A pager retry waits.");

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

test("a search over the Inbox kept on the device scores a thread by the words its kept messages say, and a thread whose messages are at hand by those", async () => {
  const asked: AgentInboxKeptWordsParams[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_KEPT_WORDS]: (params) => {
      asked.push(params);

      return Promise.resolve({ threads: [{ threadId: KEPT.id, said: ["pager"] }] });
    },
  });

  writeAppState({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
  });

  const drawn: (KeptSearchWords | undefined)[] = [];

  function Searching(): null {
    drawn.push(useKeptSearchWords("Pager", true));

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Searching)));
  });
  await settleQueries();

  const keptItem = inboxItemOfRow(inboxRowOf(KEPT));
  const byId = new Map([keptItem, WHOLE].map((item) => [item.id, item]));
  const wordsOf = searchWordsOf(drawn.at(-1), (itemId) => byId.get(itemId));

  assert.deepEqual(
    {
      asked,
      kept: wordsOf(inboxRowOf(keptItem)),
      whole: wordsOf(inboxRowOf(WHOLE)).includes("A pager retry waits."),
    },
    { asked: [{ tokens: ["pager"] }], kept: ["Alerts wired", "pager"], whole: true },
  );
});

test("an open search over the Inbox kept on the device asks again when the kept threads it follows move, so a newly kept message's words count", async () => {
  const asked: AgentInboxKeptWordsParams[] = [];
  let saying: readonly { readonly threadId: string; readonly said: readonly string[] }[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_KEPT_WORDS]: (params) => {
      asked.push(params);

      return Promise.resolve({
        threads: saying.map((each) => ({ ...each, said: [...each.said] })),
      });
    },
  });

  const keptWith = (rows: readonly InboxItem[]): AppStateSnapshot => ({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_THREAD]: {
        [POOL_INDEX.WHOLE]: {
          [ACCOUNT.id]: { rows: rows.map((item) => ({ ...inboxRowOf(item), taskId: null })) },
        },
      },
    },
  });

  writeAppState(keptWith([]));
  const drawn: (KeptSearchWords | undefined)[] = [];

  function Searching(): null {
    drawn.push(useKeptSearchWords("pager", true));

    return null;
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Searching)));
  });
  await settleQueries();

  saying = [{ threadId: KEPT.id, said: ["pager"] }];
  await act(async () => {
    writeAppState(keptWith([KEPT]));
  });
  await settleQueries();

  assert.deepEqual(
    { asked: asked.length, kept: drawn.at(-1)?.get(KEPT.id) },
    { asked: 2, kept: ["pager"] },
  );
});
