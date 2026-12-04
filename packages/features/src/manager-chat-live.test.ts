import { describe, expect, it } from "vitest";
import { MANAGER_CHAT_AUTHOR, managerChatMessageOf } from "./manager-chat-live.js";

const ROW = {
  id: "message-1",
  seq: 1,
  clientKey: "key-1",
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: "user-ada",
  authorName: "Ada",
  text: "",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 0,
  editedAt: null,
  reactionKinds: ["+1"],
  reactionCounts: [3],
  reactionsReacted: [false],
  reactionEmoji: [""],
  reactorKinds: ["+1", "+1", "+1"],
  reactorNames: ["Ada", "Atlas", "Grace"],
  reactorUserIds: ["user-ada", "", "user-grace"],
};

describe("managerChatMessageOf", () => {
  it("keeps each reactor's user id beside the name, empty for the agent", () => {
    const { reactions } = managerChatMessageOf(ROW);

    expect(reactions?.[0]?.by).toEqual(["Ada", "Atlas", "Grace"]);
    expect(reactions?.[0]?.byUserIds).toEqual(["user-ada", "", "user-grace"]);
  });

  it("leaves the user ids out when the row carries none", () => {
    const { reactorUserIds: _, ...older } = ROW;
    const { reactions } = managerChatMessageOf(older);

    expect(reactions?.[0]?.by).toEqual(["Ada", "Atlas", "Grace"]);
    expect(reactions?.[0]?.byUserIds).toBeUndefined();
  });
});
