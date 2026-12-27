import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { cappedOut, MESSAGE_HOME } from "./message-caps.js";

interface Kept {
  readonly id: string;
  readonly seq: number;
  readonly chatId: string | null;
  readonly threadRoot: string | null;
  readonly broadcast: boolean;
  readonly pinnedAt: number | null;
  readonly itemId: string | null;
}

function kept(id: string, seq: number, fields: Partial<Kept> = {}): Kept {
  return {
    id,
    seq,
    chatId: `chat-${id}`,
    threadRoot: null,
    broadcast: false,
    pinnedAt: null,
    itemId: null,
    ...fields,
  };
}

const NONE_SPARED: ReadonlySet<string> = new Set();

function counted(prefix: string, from: number, count: number, fields: Partial<Kept> = {}) {
  return Array.from({ length: count }, (_, at) =>
    kept(`${prefix}-${from + at}`, from + at, fields),
  );
}

describe("cappedOut", () => {
  it("keeps an Inbox item's newest 50, its first message, and what is pinned", () => {
    const item = { itemId: "item-a" };
    const rows = [...counted("m", 1, 60, item), kept("pinned", 5.5, { ...item, pinnedAt: 1 })];

    const out = cappedOut({ kind: MESSAGE_HOME.ITEM, itemId: "item-a" }, rows, NONE_SPARED);

    assert.deepEqual(
      out.gone.toSorted(),
      ["m-2", "m-3", "m-4", "m-5", "m-6", "m-7", "m-8", "m-9", "m-10"].toSorted(),
    );
    assert.equal(out.cut, 11);
  });

  it("keeps a Manager's newest 500 top-level messages, broadcasts among them, and what is pinned, and a root that leaves takes its replies", () => {
    const top = counted("top", 1, 505);
    const pinned = kept("pinned", 0, { pinnedAt: 1 });
    const left = counted("left", 1000, 3, { threadRoot: "chat-top-1" });
    const broadcast = kept("broadcast", 2000, { threadRoot: "chat-top-1", broadcast: true });

    const out = cappedOut(
      { kind: MESSAGE_HOME.AGENT, agentId: "manager-a" },
      [...top, pinned, ...left, broadcast],
      NONE_SPARED,
    );

    assert.deepEqual(
      out.gone.toSorted(),
      [
        "top-1",
        "top-2",
        "top-3",
        "top-4",
        "top-5",
        "top-6",
        "left-1000",
        "left-1001",
        "left-1002",
      ].toSorted(),
    );
    assert.equal(out.cut, 7);
    assert.deepEqual(out.goneRoots.toSorted(), [
      "chat-top-1",
      "chat-top-2",
      "chat-top-3",
      "chat-top-4",
      "chat-top-5",
      "chat-top-6",
    ]);
  });

  it("keeps a kept root's newest 100 replies", () => {
    const root = kept("root", 1);
    const replies = counted("reply", 2, 103, { threadRoot: "chat-root" });

    const out = cappedOut(
      { kind: MESSAGE_HOME.AGENT, agentId: "manager-a" },
      [root, ...replies],
      NONE_SPARED,
    );

    assert.deepEqual(out.gone.toSorted(), ["reply-2", "reply-3", "reply-4"]);
    assert.deepEqual([...out.rootCuts], [["chat-root", 5]]);
  });

  it("keeps the root of a pinned reply, and its replies, past the newest 500", () => {
    const top = counted("top", 1, 502);
    const pinned = kept("reply", 1000, { threadRoot: "chat-top-1", pinnedAt: 1 });

    const out = cappedOut(
      { kind: MESSAGE_HOME.AGENT, agentId: "manager-a" },
      [...top, pinned],
      NONE_SPARED,
    );

    assert.deepEqual(out.gone, ["top-2"]);
  });

  it("keeps a root the threads list keeps, and its replies, past the newest 500", () => {
    const top = counted("top", 1, 502);
    const replies = counted("reply", 1000, 2, { threadRoot: "chat-top-1" });

    const out = cappedOut(
      { kind: MESSAGE_HOME.AGENT, agentId: "manager-a" },
      [...top, ...replies],
      new Set(["chat-top-1"]),
    );

    assert.deepEqual(out.gone.toSorted(), ["top-2"]);
    assert.deepEqual(out.goneRoots, ["chat-top-2"]);
  });
});
