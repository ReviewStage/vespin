import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_REACTION } from "@repo/features/manager-chat-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { AppStateSnapshot } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import type { PooledMessage } from "../messages-pool.js";
import { POOL_INDEX, POOL_KIND, UNSEQUENCED } from "../pool-rows.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import { messageRow } from "../testing/message-row.js";
import { HostDataProvider, type HostFollow, type ItemMarked, useItemMarked } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function itemRow(itemId: string, id: string, seq: number): PooledMessage {
  return {
    ...messageRow(id, seq, {
      itemId,
      agentId: null,
      chatId: null,
      reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
      reactionCounts: [1],
      reactionsReacted: [false],
      reactionEmoji: ["👍"],
      reactorKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
      reactorNames: ["Grace"],
      reactorUserIds: ["user-g"],
    }),
    pinnedById: null,
    files: [],
    topLevel: true,
  };
}

const snapshot = (applied: boolean): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  syncApplied: applied ? [SYNC_FAMILY.MESSAGES.switch] : [],
  [LIVE_READ.POOL_ROWS]: {
    [POOL_KIND.MESSAGE]: {
      [POOL_INDEX.ITEM]: {
        first: { rows: [itemRow("first", "said", 4), itemRow("first", "pending", UNSEQUENCED)] },
        second: { rows: [itemRow("second", "answered", 5)] },
        other: { rows: [itemRow("other", "elsewhere", 6)] },
      },
    },
  },
});

const keyOf = (value: string) => ({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.ITEM, value });

it("reads and follows each item's sequenced rows, only while the device keeps messages", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot(false));
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const stopped = vi.fn<() => void>();
  const acts: Partial<ActPortClient> = { [ACT_KIND.POOL_ROWS_FOLLOW]: opened };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let marked: ItemMarked = new Map();

  function Marks({ itemIds }: { readonly itemIds: readonly string[] }) {
    marked = useItemMarked(itemIds);

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: an item's marks open a pool key's rows alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (...itemIds: readonly string[]) =>
    createElement(HostDataProvider, props, createElement(Marks, { itemIds }));

  const page = await act(async () => create(drawn("first")));
  expect([...marked]).toEqual([]);
  expect(opened).not.toHaveBeenCalled();

  await act(async () => appState.write(snapshot(true)));
  expect([...marked.keys()]).toEqual(["said"]);
  expect(marked.get("said")?.reactions).toMatchObject([
    { kind: MANAGER_CHAT_REACTION.THUMBS_UP, count: 1 },
  ]);
  expect(opened.mock.calls).toEqual([[keyOf("first")]]);

  const held = marked;
  await act(async () => page.update(drawn("first")));
  expect(marked).toBe(held);

  await act(async () => page.update(drawn("first", "second")));
  expect([...marked.keys()]).toEqual(["said", "answered"]);
  expect(opened.mock.calls).toEqual([[keyOf("first")], [keyOf("second")]]);
  expect(stopped).not.toHaveBeenCalled();

  await act(async () => appState.write(snapshot(false)));
  expect([...marked]).toEqual([]);
  expect(stopped).toHaveBeenCalledTimes(2);

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
