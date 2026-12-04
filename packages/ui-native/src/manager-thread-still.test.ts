import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  type ThreadRead,
  threadGapsOf,
  threadMessagesOf,
  withThreadReplies,
} from "@repo/features/manager-chat-thread-read";
import { managerChatView } from "@repo/features/manager-chat-view";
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

    expect(rowsDrawn(kept).slice(0, 4)).toEqual([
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
});
