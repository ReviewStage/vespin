import { describe, expect, it } from "vitest";
import { CLIENT_PLATFORM } from "./client-identity.js";
import {
  keptShareChats,
  SHARE_CHAT_BOUNDS,
  SHARE_CHAT_KIND,
  shareChatsRead,
  snapshotChatsOf,
} from "./ios-share-chats.js";
import { shareSnapshotOf, shareSnapshotRead } from "./ios-share-wire.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";

function said(seq: number): ManagerChatLiveMessage {
  return {
    id: `message-${seq}`,
    seq,
    clientKey: `key-${seq}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: `Line ${seq}`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 1_000 + seq,
    editedAt: null,
    reactions: [{ kind: "thumbsup", count: 1, reacted: true }],
  };
}

const SERVICE = {
  origin: "https://vespin.dev",
  client: { platform: CLIENT_PLATFORM.IOS, version: "1.0.0" },
} as const;

describe("shareChatsRead", () => {
  it("reads back the newest messages, reactions included, of each chat the app kept in the snapshot", () => {
    const count = SHARE_CHAT_BOUNDS.MESSAGES + 5;
    const messages = Array.from({ length: count }, (_, at) => said(count - at));

    const kept = keptShareChats(
      ["manager-1"],
      new Map([["manager-1", { kind: SHARE_CHAT_KIND.MANAGER, messages }]]),
      new Map(),
    );

    const json = JSON.stringify(
      shareSnapshotOf("account-1", "Stage", SERVICE, undefined, new Map(), kept),
    );

    const read = shareChatsRead(json).get("manager-1");

    expect(read).toEqual({
      kind: SHARE_CHAT_KIND.MANAGER,
      messages: Array.from({ length: SHARE_CHAT_BOUNDS.MESSAGES }, (_, at) => said(count - at)),
    });
  });
});

describe("shareSnapshotRead", () => {
  it("reads back each member's picture the app kept, for the chat to draw beside their messages", () => {
    const pictures = new Map([["user-dana", "https://avatars.githubusercontent.com/u/1?v=4"]]);

    const json = JSON.stringify(
      shareSnapshotOf("account-1", "Stage", SERVICE, undefined, pictures),
    );

    expect(shareSnapshotRead(json)?.pictures).toEqual(pictures);
  });
});

describe("keptShareChats", () => {
  it("leaves a running turn's live label out of the copy kept on the phone", () => {
    const message = { id: "reply-1", role: "assistant" as const, parts: [] };

    const kept = keptShareChats(
      ["agent-1"],
      new Map([
        [
          "agent-1",
          {
            kind: SHARE_CHAT_KIND.AGENT,
            messages: [{ ...message, activity: "Reading the store" }],
          },
        ],
      ]),
      new Map(),
    );

    expect(kept["agent-1"]?.messages).toHaveLength(1);
    expect(JSON.stringify(kept)).not.toContain("Reading the store");
  });
});

describe("snapshotChatsOf", () => {
  const chatOf = (seq: number) => ({ kind: SHARE_CHAT_KIND.MANAGER, messages: [said(seq)] });

  const snapshotJson = (chats: ReturnType<typeof keptShareChats>) =>
    JSON.stringify(shareSnapshotOf("account-1", "Stage", SERVICE, undefined, new Map(), chats));

  it("keeps a chat an earlier launch wrote until this launch reads it again or its place goes", () => {
    const earlier = snapshotJson(
      keptShareChats(
        ["unopened", "reopened", "gone"],
        new Map([
          ["unopened", chatOf(1)],
          ["reopened", chatOf(2)],
          ["gone", chatOf(3)],
        ]),
        new Map(),
      ),
    );

    const next = snapshotJson(
      keptShareChats(
        ["unopened", "reopened"],
        new Map([["reopened", chatOf(4)]]),
        snapshotChatsOf(earlier, "account-1"),
      ),
    );

    expect(shareChatsRead(next)).toEqual(
      new Map([
        ["unopened", chatOf(1)],
        ["reopened", chatOf(4)],
      ]),
    );
  });

  it("keeps a chat this launch read when earlier chats already fill the snapshot", () => {
    const earlier = Array.from({ length: SHARE_CHAT_BOUNDS.CHATS }, (_, at) => `earlier-${at}`);

    const kept = keptShareChats(
      [...earlier, "opened"],
      new Map([["opened", chatOf(2)]]),
      new Map(earlier.map((id) => [id, chatOf(1)])),
    );

    const read = shareChatsRead(snapshotJson(kept));

    expect(read.size).toBe(SHARE_CHAT_BOUNDS.CHATS);
    expect(read.get("opened")).toEqual(chatOf(2));
  });

  it("reads none of another account's chats", () => {
    const json = snapshotJson(
      keptShareChats(["manager-1"], new Map([["manager-1", chatOf(1)]]), new Map()),
    );

    expect(snapshotChatsOf(json, "account-2")).toEqual(new Map());
  });
});
