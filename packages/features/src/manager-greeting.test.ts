import { describe, expect, it } from "vitest";
import { MANAGER_ROLE } from "./agent-wire.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import { CHIEF_FIRST_ASK, managerFirstAsk } from "./manager-greeting.js";

function line(
  authorKind: ManagerChatLiveMessage["authorKind"],
  seq: number,
): ManagerChatLiveMessage {
  return {
    id: `m${seq}`,
    seq,
    clientKey: `m${seq}`,
    authorKind,
    authorUserId: authorKind === MANAGER_CHAT_AUTHOR.PERSON ? "reader" : null,
    authorName: authorKind === MANAGER_CHAT_AUTHOR.PERSON ? "Ada" : "Chief of Staff",
    text: "Hi",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq,
    editedAt: null,
  };
}

const GREETED = { messages: [line(MANAGER_CHAT_AUTHOR.AGENT, 1)] };

describe("managerFirstAsk", () => {
  it("asks the Chief of Staff for work before the member has said anything", () => {
    expect(managerFirstAsk({ messages: [] }, "Chief of Staff", MANAGER_ROLE.CHIEF_OF_STAFF)).toBe(
      "Ask your Chief of Staff to build, fix, or investigate anything",
    );
    expect(managerFirstAsk(GREETED, "Chief of Staff", MANAGER_ROLE.CHIEF_OF_STAFF)).toBe(
      CHIEF_FIRST_ASK,
    );
  });

  it("names any other Manager in its first ask", () => {
    expect(managerFirstAsk(GREETED, "Release manager", null)).toBe(
      "Ask Release manager to work on something",
    );
  });

  it("follows up once the member has written, is sending, or has older lines", () => {
    const role = MANAGER_ROLE.CHIEF_OF_STAFF;
    const talked = { messages: [...GREETED.messages, line(MANAGER_CHAT_AUTHOR.PERSON, 2)] };

    expect(managerFirstAsk(talked, "Chief of Staff", role)).toBeUndefined();
    expect(managerFirstAsk({ ...GREETED, sending: [{}] }, "Chief of Staff", role)).toBeUndefined();
    expect(managerFirstAsk({ ...GREETED, before: 1 }, "Chief of Staff", role)).toBeUndefined();
    expect(managerFirstAsk(undefined, "Chief of Staff", role)).toBeUndefined();
  });
});
