// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { messageRow } from "../testing/manager-threads.js";
import { useChatMessage } from "./thread-from-message.js";

const top = messageRow("top", 1, null);

const reply = messageRow("reply", 2, "chat-top");

const AGENT = top.agentId ?? "";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
});

test("under device messages the message an agent was started from is found in the device's chat and thread rows, and the service is not followed", async () => {
  const followed = new Set<string>();

  const following = (name: string) => () => {
    followed.add(name);

    return heldUntilClosed(() => undefined);
  };

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: following("chat rows"),
    [ACT_KIND.POOL_THREAD_FOLLOW]: following("thread rows"),
    [ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW]: following("service chat"),
    [ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_FOLLOW]: following("service thread"),
  });
  writeAppState({
    ...signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" }),
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [AGENT]: { rows: [top] } } },
    },
    [LIVE_READ.POOL_THREAD]: { [AGENT]: { "chat-top": { rows: [reply, top] } } },
  });

  let found: readonly (string | undefined)[] = [];

  function Drawing(): null {
    const inChat = useChatMessage({ agentId: AGENT, chatId: "chat-top", how: "named" });

    const inThread = useChatMessage({
      agentId: AGENT,
      chatId: "chat-reply",
      threadRoot: "chat-top",
      how: "named",
    });

    found = [inChat?.message.id, inThread?.message.id];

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
    { found, followed: [...followed].toSorted() },
    { found: ["chat-top", "chat-reply"], followed: ["chat rows", "thread rows"] },
  );
});
