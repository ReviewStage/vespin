import { expect, test } from "vitest";
import {
  eventWords,
  messageHeadHeard,
  THREAD_ITEM,
  type ThreadItem,
  threadItems,
} from "./thread-items-model.js";

const MINUTE = 60_000;

const ada = { name: "Ada", agent: false, id: "ada" };

const fable = { name: "Relay agent", agent: true, id: "relay" };

const resolved = { key: "resolved" };

const said = (id: string, writer = ada, at = 0, after?: readonly { readonly key: string }[]) => ({
  id,
  writer,
  at: at * MINUTE,
  after,
});

const BASE = {
  root: undefined,
  leads: [],
  askingId: undefined,
  asksAtEnd: false,
  repliesUnder: undefined,
  older: false,
  newFrom: undefined,
} as const;

const keys = (items: readonly ThreadItem<unknown, unknown>[]) => items.map(({ key }) => key);

const heads = (items: readonly ThreadItem<unknown, unknown>[]) =>
  items.flatMap((item) => (item.kind === THREAD_ITEM.MESSAGE && item.opens ? [item.key] : []));

test("a writer's messages in a row show who wrote them once", () => {
  const messages = [said("a"), said("b", ada, 1), said("c", fable, 2)];

  expect(heads(threadItems({ ...BASE, messages }))).toEqual(["a", "c"]);
});

test("the replies rule and the earlier line stand under the root, before the replies", () => {
  const messages = [said("root"), said("reply", ada, 1)];

  const items = threadItems({
    ...BASE,
    messages,
    root: "root",
    repliesUnder: "root",
    older: true,
  });

  expect(keys(items)).toEqual(["root", "thread-replies", "thread-older", "reply"]);
});

test("an open ask stands under the message that asks it", () => {
  const messages = [said("ask", fable), said("more", fable, 1)];

  expect(keys(threadItems({ ...BASE, messages, askingId: "ask" }))).toEqual([
    "ask",
    "thread-ask",
    "more",
  ]);
});

test("a Catch up card holds its ask at the end, by its answer", () => {
  const messages = [said("ask", fable), said("more", fable, 1)];

  expect(keys(threadItems({ ...BASE, messages, askingId: "ask", asksAtEnd: true }))).toEqual([
    "ask",
    "more",
    "thread-ask",
  ]);
});

test("the New line stands over the first unread message, whose writer is shown again", () => {
  const messages = [said("a"), said("b", ada, 1)];
  const items = threadItems({ ...BASE, messages, newFrom: "b" });

  expect(keys(items)).toEqual(["a", "thread-new", "b"]);
  expect(heads(items)).toEqual(["a", "b"]);
});

test("what happened after a message stands under it", () => {
  const messages = [said("a", ada, 0, [resolved]), said("b", ada, 1)];

  expect(keys(threadItems({ ...BASE, opening: [{ key: "opened" }], messages }))).toEqual([
    "event:opened",
    "a",
    "event:resolved",
    "b",
  ]);
});

test("a message and what became of its ask, which share an id, are rows of their own", () => {
  const messages = [said("ask", fable, 0, [{ key: "ask" }]), said("reply", fable, 1)];
  const rows = keys(threadItems({ ...BASE, messages }));

  expect(rows).toHaveLength(3);
  expect(new Set(rows).size).toBe(rows.length);
});

test("a message's head is heard as one line, its time in full", () => {
  const now = 300 * MINUTE;

  expect(messageHeadHeard({ writer: ada, at: 0 }, now)).toBe("Ada, 5 hours ago");
  expect(messageHeadHeard({ writer: ada, at: now, pending: true }, now)).toBe("Ada, Pending, now");
});

test("an event heads like a message and its words stand on their own", () => {
  const manager = { name: "Release", agent: true };

  expect(messageHeadHeard({ writer: manager, at: undefined }, 0)).toBe("Release");
  expect(eventWords("withdrew this ask", undefined)).toBe("Withdrew this ask");
  expect(eventWords("withdrew this ask", "Settled in review.")).toBe(
    "Withdrew this ask\nSettled in review.",
  );
});
