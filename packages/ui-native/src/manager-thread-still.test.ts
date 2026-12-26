import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  anchoredThreadRead,
  HELD_GAP,
  heldThreadRead,
  missesHeldReplies,
  type ThreadRead,
  threadGapsOf,
  threadMessagesOf,
  withHeldReplies,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import { managerChatView } from "@repo/features/manager-chat-view";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import {
  managerThreadItems,
  NO_TOGGLES,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
} from "./transcript-model.js";

const NOW = 1_000_000;

function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

function said(seq: number, root: number | null = null): ManagerChatLiveMessage {
  return {
    id: idOf(seq),
    seq,
    clientKey: `key-${idOf(seq)}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: `Step ${String(seq)}.`,
    attachments: [],
    threadRoot: root === null ? null : idOf(root),
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };
}

function replies(newest: number, oldest: number, root: number): readonly ManagerChatLiveMessage[] {
  return Array.from({ length: newest - oldest + 1 }, (_, at) => said(newest - at, root));
}

const CHAT_PAGE = Array.from({ length: 30 }, (_, at) => said(400 - at * 10));

const ROOT = 50;

const TURN = "turn-replies";

const TRANSCRIPT: readonly AgentTranscriptMessage[] = [
  { id: TURN, role: MESSAGE_ROLE.ASSISTANT, parts: [{ type: "text", text: "Read the queue." }] },
];

function inTurn(messages: readonly ManagerChatLiveMessage[]): readonly ManagerChatLiveMessage[] {
  return messages.map((message) =>
    message.seq >= 80 && message.seq <= 95 ? { ...message, turnId: TURN } : message,
  );
}

interface Standing {
  readonly heads: Set<string>;
  readonly workAt: Map<string, string>;
}

function drawn(thread: ThreadRead, standing: Standing): readonly TranscriptItem[] | undefined {
  const read = { ...thread, messages: inTurn(thread.messages) };

  const view = managerChatView(withThreadReplies(CHAT_PAGE, threadMessagesOf(read)), TRANSCRIPT, {
    running: undefined,
    workAt: standing.workAt,
  });

  const rootSeq = view.top.find((line) => line.message.id === idOf(ROOT))?.message.seq;

  return managerThreadItems(view, idOf(ROOT), TRANSCRIPT, {
    writing: false,
    readerId: undefined,
    toggles: NO_TOGGLES,
    now: NOW,
    pullRequests: [],
    chatGaps: threadGapsOf(read, rootSeq),
    heads: standing.heads,
  });
}

function listing(newest: number, oldest: number, replyCount: number): ManagerThreadView {
  const agentId = "manager-1";

  return {
    agentId,
    rootId: idOf(ROOT),
    rootSeq: ROOT,
    latestSeq: newest,
    replyCount,
    managerTitle: null,
    managerFace: null,
    lastActivityAt: newest * 1_000,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: { ...said(ROOT), agentId },
    replies: replies(newest, oldest, ROOT)
      .map((reply) => ({ ...reply, agentId }))
      .toReversed(),
    askedEarlier: [],
  };
}

function heldOf(thread: ManagerThreadView): ThreadRead {
  const held = heldThreadRead(thread.agentId, thread.rootId, CHAT_PAGE, [thread]);

  if (held === undefined) throw new Error("the listing holds the thread's root");

  return held;
}

function keyOf(item: TranscriptItem): string {
  return JSON.stringify(item.place);
}

function rowsDrawn(items: readonly TranscriptItem[] | undefined): readonly string[] {
  return (items ?? []).map((item) => `${item.kind} ${item.place.message}`);
}

function asDrawn(item: TranscriptItem | undefined): TranscriptItem | undefined {
  if (item?.kind === TRANSCRIPT_ITEM.RULE) return { ...item, words: "" };

  if (item?.kind === TRANSCRIPT_ITEM.GAP) return { ...item, before: "" };

  return item?.kind === TRANSCRIPT_ITEM.SAID ? { ...item, joinsBelow: false } : item;
}

function expectStill(
  before: readonly TranscriptItem[] | undefined,
  after: readonly TranscriptItem[] | undefined,
): void {
  const next = new Map((after ?? []).map((item) => [keyOf(item), item] as const));

  const kept = (before ?? []).filter(
    (item) => item.kind !== TRANSCRIPT_ITEM.GAP || next.has(keyOf(item)),
  );

  for (const item of kept)
    expect(asDrawn(next.get(keyOf(item))), keyOf(item)).toEqual(asDrawn(item));

  const order = (after ?? []).map(keyOf).filter((key) => kept.some((item) => keyOf(item) === key));

  expect(order).toEqual(kept.map(keyOf));
}

describe("a Manager chat's thread read on its own", () => {
  it("draws a long thread kept from a launch before at once, its root older than the chat's pages over its newest replies with a gap between, and holds still as its live page and its earlier replies land", () => {
    const standing: Standing = { heads: new Set(), workAt: new Map() };
    const root = said(ROOT);
    const kept = drawn({ messages: replies(99, 90, ROOT), before: 90, root }, standing);

    expect(rowsDrawn(kept).slice(0, 5)).toEqual([
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.GAP} ${String(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(90)}`,
    ]);
    expect(
      kept?.find((item) => item.kind === TRANSCRIPT_ITEM.GAP),
      "the gap reads the replies under the oldest held",
    ).toMatchObject({ before: 90 });

    const live = drawn({ messages: replies(100, 90, ROOT), before: 90, root }, standing);
    expectStill(kept, live);
    expect(rowsDrawn(live).at(-1)).toBe(`${TRANSCRIPT_ITEM.SAID} ${idOf(100)}`);

    const earlier = drawn({ messages: replies(100, 80, ROOT), before: 80, root }, standing);
    expectStill(live, earlier);
    expect(rowsDrawn(earlier)).toContain(`${TRANSCRIPT_ITEM.SAID} ${idOf(85)}`);

    const whole = drawn({ messages: replies(100, 51, ROOT), root }, standing);
    expectStill(earlier, whole);
    expect(rowsDrawn(whole)).not.toContain(`${TRANSCRIPT_ITEM.GAP} ${String(ROOT)}`);

    const linked = (items: readonly TranscriptItem[] | undefined) =>
      asDrawn(items?.find((item) => item.place.row === idOf(85)));

    expect(linked(whole)).toEqual(linked(earlier));
  });

  it("draws an Inbox ask on a reply under its root and a gap before the thread is read, and holds them still as the read lands with replies newer than the ask under it and older ones left in the gap until the gap is read", () => {
    const standing: Standing = { heads: new Set(), workAt: new Map() };
    const root = said(ROOT);
    const seeded = drawn(heldOf(listing(97, 97, 40)), standing);

    expect(rowsDrawn(seeded)).toEqual([
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.GAP} ${String(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(97)}`,
    ]);

    const thread: ThreadRead = { messages: replies(99, 90, ROOT), before: 90, root };
    const anchored = anchoredThreadRead(thread, idOf(97));

    expect(anchored, "the newest page holds the ask").toBeDefined();
    const landed = drawn(anchored ?? thread, standing);
    expectStill(seeded, landed);
    expect(rowsDrawn(landed).slice(0, 5), "nothing lands over the ask").toEqual(rowsDrawn(seeded));

    const gapOf = (items: readonly TranscriptItem[] | undefined) =>
      items?.find((item) => item.kind === TRANSCRIPT_ITEM.GAP);

    expect(
      gapOf(landed),
      "the gap keeps its cursor, so it reads nothing as the read lands",
    ).toEqual(gapOf(seeded));
    expect(
      anchoredThreadRead({ messages: replies(99, 97, ROOT), root }, idOf(97)),
      "an ask with no older reply held leaves the read whole",
    ).toBeUndefined();
    expect(rowsDrawn(landed).slice(-3)).toEqual([
      `${TRANSCRIPT_ITEM.SAID} ${idOf(97)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(98)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(99)}`,
    ]);
    expect(rowsDrawn(landed)).not.toContain(`${TRANSCRIPT_ITEM.SAID} ${idOf(96)}`);

    const later = anchoredThreadRead({ ...thread, messages: replies(100, 90, ROOT) }, idOf(97));

    const appended = drawn(later ?? thread, standing);
    expectStill(landed, appended);
    expect(rowsDrawn(appended).at(-1)).toBe(`${TRANSCRIPT_ITEM.SAID} ${idOf(100)}`);

    const read = drawn({ ...thread, messages: replies(100, 90, ROOT) }, standing);
    expectStill(appended, read);
    expect(rowsDrawn(read)).toContain(`${TRANSCRIPT_ITEM.SAID} ${idOf(96)}`);
  });

  it("draws the replies the threads list holds before the thread is read, over a gap that closes as the read lands", () => {
    const standing: Standing = { heads: new Set(), workAt: new Map() };
    const held = drawn(heldOf(listing(99, 97, 10)), standing);

    expect(rowsDrawn(held)).toEqual([
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.RULE} ${idOf(ROOT)}`,
      `${TRANSCRIPT_ITEM.GAP} ${String(ROOT)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(97)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(98)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(99)}`,
    ]);

    const live = drawn({ messages: replies(99, 90, ROOT), root: said(ROOT) }, standing);
    expectStill(held, live);
    expect(rowsDrawn(live).filter((row) => row.startsWith(TRANSCRIPT_ITEM.GAP))).toEqual([]);
  });

  it("draws no gap over a thread held whole", () => {
    const held = drawn(heldOf(listing(98, 97, 2)), { heads: new Set(), workAt: new Map() });

    expect(rowsDrawn(held).filter((row) => row.startsWith(TRANSCRIPT_ITEM.GAP))).toEqual([]);
  });

  it("keeps the held newest replies as an older stored copy lands, with a gap between them until the live read", () => {
    const standing: Standing = { heads: new Set(), workAt: new Map() };
    const thread = heldOf(listing(99, 97, 45));
    const held = drawn(thread, standing);
    const stored: ThreadRead = { messages: replies(90, 85, ROOT), before: 85, root: said(ROOT) };
    const joined = drawn(withHeldReplies(stored, thread), standing);

    expectStill(held, joined);
    expect(rowsDrawn(joined).slice(-5)).toEqual([
      `${TRANSCRIPT_ITEM.SAID} ${idOf(90)}`,
      `${TRANSCRIPT_ITEM.GAP} 90`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(97)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(98)}`,
      `${TRANSCRIPT_ITEM.SAID} ${idOf(99)}`,
    ]);

    const overlapping = { ...stored, messages: replies(98, 85, ROOT) };

    expect(withHeldReplies(overlapping, thread).gaps, "the copies meet").toBeUndefined();

    const pinned = { ...thread, messages: [...thread.messages, said(88, ROOT)] };

    expect(
      withHeldReplies(stored, pinned).gaps,
      "an old pinned reply both hold does not join them",
    ).toEqual([{ above: HELD_GAP, below: 90 }]);

    const live = drawn({ ...stored, messages: replies(99, 85, ROOT) }, standing);
    expectStill(joined, live);
  });

  it("knows held replies are missing until the read that holds them lands, so a turn's work is not placed on a later one", () => {
    const thread = heldOf(listing(99, 97, 45));
    const stored: ThreadRead = { messages: replies(90, 85, ROOT), before: 85, root: said(ROOT) };
    const live = { ...stored, messages: replies(99, 85, ROOT) };

    expect(missesHeldReplies(thread)).toBe(true);
    expect(missesHeldReplies(withHeldReplies(stored, thread))).toBe(true);
    expect(missesHeldReplies(withHeldReplies(live, thread))).toBe(false);
    expect(missesHeldReplies(heldOf(listing(98, 97, 2)))).toBe(false);
  });
});
