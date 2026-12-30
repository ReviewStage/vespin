import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { ACT_KIND } from "@repo/host/acts";
import { expect, it, vi } from "vitest";
import { refusedWords } from "./refused-words.js";
import { resolveWrite } from "./resolve-write.js";

const item: InboxItem = {
  id: "item",
  agentId: "agent",
  key: "deploy",
  revision: 3,
  version: 1,
  title: "Deploy now?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1,
  updatedAt: 1,
};

const thread = { item, key: "press" };

function resolving(offered: boolean) {
  const close = vi.fn(async () => ({ item, taken: true }));
  const withdraw = vi.fn();
  const settled = vi.fn(() => withdraw);
  const acts = { [ACT_KIND.AGENTS_INBOX_CLOSE]: close };

  return { close, withdraw, settled, write: resolveWrite(acts, thread, { offered, settled }) };
}

it("closes the thread at its drawn revision, under one key however often it is sent", async () => {
  const { close, write } = resolving(true);
  await write.request();
  await write.request();

  const asked = { itemId: "item", revision: 3, clientKey: "press" };
  expect(close.mock.calls).toEqual([[asked], [asked]]);
});

it("says why a resolve did not go, and nothing of one that did", () => {
  const { refused, unanswered } = resolving(true).write.saying;
  const answered = { ...item, status: INBOX_STATUS.ANSWERED };

  expect(refused({ item, taken: true })).toBeUndefined();
  expect(refused({ item: answered, taken: false })).toBe(NOT_RESOLVED[INBOX_STATUS.ANSWERED]);
  expect(refused({ failure: AGENT_CALL_FAILURE.NOT_FOUND })).toBe(
    refusedWords(AGENT_CALL_FAILURE.NOT_FOUND),
  );
  expect(unanswered).toBe(refusedWords(AGENT_CALL_FAILURE.UNANSWERED));
});

it("registers its undo only where the caller offers one", () => {
  const offered = resolving(true);
  offered.write.offerUndo()();
  expect(offered.settled).toHaveBeenCalledExactlyOnceWith([thread]);
  expect(offered.withdraw).toHaveBeenCalledOnce();

  const unoffered = resolving(false);
  unoffered.write.offerUndo()();
  expect(unoffered.settled).not.toHaveBeenCalled();
});
