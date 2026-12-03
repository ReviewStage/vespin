/**
 * manager-thread-still.test.ts -- a Manager chat's thread read on its own, as the iOS thread screen draws it, holds still as each read lands: its root over its newest replies at once, the replies between a gap that keeps its key, each turn's work under the reply it was first drawn under, and every row drawn before standing where it stood, saying what it said, as the panel's thread holds (`manager-open-still.test.ts`). Synthetic throughout.
 */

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

/** The id of the chat's `seq`th message, in the shape a chat message's id takes. */
function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

/** The Manager's `seq`th message, a reply in the thread on `root` where one is named. */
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

/** The thread's replies from `newest` down to `oldest`, newest first, as its read holds them. */
function replies(newest: number, oldest: number, root: number): readonly ManagerChatLiveMessage[] {
  return Array.from({ length: newest - oldest + 1 }, (_, at) => said(newest - at, root));
}

/** The chat's own newest page, read by its own messages: 30 of them, none the thread's root. */
const CHAT_PAGE = Array.from({ length: 30 }, (_, at) => said(400 - at * 10));

const ROOT = 50;

/** The turn the Manager wrote its replies 80 to 95 in, whose work the first of them held stands under. */
const TURN = "turn-replies";

/** The Manager's transcript: the one turn its replies were written in, with work to show. */
const TRANSCRIPT: readonly AgentTranscriptMessage[] = [
  { id: TURN, role: MESSAGE_ROLE.ASSISTANT, parts: [{ type: "text", text: "Read the queue." }] },
];

/** The thread's replies with those written in `TURN` named so. */
function inTurn(messages: readonly ManagerChatLiveMessage[]): readonly ManagerChatLiveMessage[] {
  return messages.map((message) =>
    message.seq >= 80 && message.seq <= 95 ? { ...message, turnId: TURN } : message,
  );
}

/** What a screen keeps while it stands: the replies drawn opening a run, and where each turn's work was drawn. */
interface Standing {
  readonly heads: Set<string>;
  readonly workAt: Map<string, string>;
}

/** The thread drawn as the screen draws it: the chat's messages with the thread's read beside them, its gaps among its replies. */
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

/** An item's key in the list, as the transcript keys its rows. */
function keyOf(item: TranscriptItem): string {
  return JSON.stringify(item.place);
}

/** What a frame draws, by kind and the message each stands on, in order. */
function rowsDrawn(items: readonly TranscriptItem[] | undefined): readonly string[] {
  return (items ?? []).map((item) => `${item.kind} ${item.place.message}`);
}

/** What a row says as a frame draws it: all of it but the count of replies its rule says, and whether a line joins one under it, both of which a reply landing under them moves, as an append below may, and where a gap's next page is read, which moves as each page lands inside it. */
function asDrawn(item: TranscriptItem | undefined): TranscriptItem | undefined {
  if (item?.kind === TRANSCRIPT_ITEM.RULE) return { ...item, words: "" };

  if (item?.kind === TRANSCRIPT_ITEM.GAP) return { ...item, before: "" };

  return item?.kind === TRANSCRIPT_ITEM.SAID ? { ...item, joinsBelow: false } : item;
}

/** Asserts every row `before` drew stands in `after` as it was drawn and in its order, but for a gap, which goes once its replies are read. */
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

    // The thread's live page lands over what was kept, a new reply past them.
    const live = drawn({ messages: replies(100, 90, ROOT), before: 90, root }, standing);
    expectStill(kept, live);
    expect(rowsDrawn(live).at(-1)).toBe(`${TRANSCRIPT_ITEM.SAID} ${idOf(100)}`);

    // The reader reaches the gap: a page of earlier replies lands inside it.
    const earlier = drawn({ messages: replies(100, 80, ROOT), before: 80, root }, standing);
    expectStill(live, earlier);
    expect(rowsDrawn(earlier)).toContain(`${TRANSCRIPT_ITEM.SAID} ${idOf(85)}`);

    // The last page of earlier replies lands, and the gap goes with it.
    const whole = drawn({ messages: replies(100, 51, ROOT), root }, standing);
    expectStill(earlier, whole);
    expect(rowsDrawn(whole)).not.toContain(`${TRANSCRIPT_ITEM.GAP} ${String(ROOT)}`);

    // Note that a link's reply, 85, drawn with the page that holds it and revealed there, stands as it was drawn as the page over it lands.
    const linked = (items: readonly TranscriptItem[] | undefined) =>
      asDrawn(items?.find((item) => item.place.row === idOf(85)));

    expect(linked(whole)).toEqual(linked(earlier));
  });
});
