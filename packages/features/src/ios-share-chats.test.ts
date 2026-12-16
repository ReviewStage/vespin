import { describe, expect, it } from "vitest";
import { CLIENT_PLATFORM } from "./client-identity.js";
import {
  keptShareChats,
  SHARE_CHAT_BOUNDS,
  SHARE_CHAT_KIND,
  shareChatsRead,
} from "./ios-share-chats.js";
import { shareSnapshotOf } from "./ios-share-wire.js";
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
      new Map([["manager-1", { kind: SHARE_CHAT_KIND.MANAGER, messages }]]),
    );

    const json = JSON.stringify(shareSnapshotOf("account-1", "Stage", SERVICE, undefined, kept));

    const read = shareChatsRead(json).get("manager-1");

    expect(read).toEqual({
      kind: SHARE_CHAT_KIND.MANAGER,
      messages: Array.from({ length: SHARE_CHAT_BOUNDS.MESSAGES }, (_, at) => said(count - at)),
    });
  });
});
