import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { expect, it } from "vitest";
import { chatAskBlocks } from "./slack-chat-asks.js";

const ASK_ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";

const ITEM: InboxItem = {
  id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
  agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  key: "retest",
  revision: 1,
  version: 1,
  title: "Retest 3",
  needsReply: true,
  status: INBOX_STATUS.ANSWERED,
  postedAt: 1_000,
  updatedAt: 2_000,
  answeredBy: { userId: "dean", name: "Dean Stratakos" },
  thread: [
    {
      id: ASK_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Press Mark done on this one in Slack.",
      createdAt: 1_000,
      ask: {
        type: INBOX_ASK.DO,
        steps: ["Press Mark done.", "Check the settled post."],
        status: INBOX_ASK_STATUS.ANSWERED,
      },
    },
    {
      id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "<!channel> The layout held,\nbut it still says (edited).",
      answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED },
      createdAt: 2_000,
    },
  ],
};

it("quotes an answer in the member's own words in the settled post", () => {
  const drawn = JSON.stringify(chatAskBlocks({ item: ITEM, answeredAs: undefined }, undefined));

  expect(drawn).toContain(
    JSON.stringify("> !channel The layout held,\n> but it still says (edited)."),
  );
  expect(drawn).toContain(JSON.stringify("Answered by Dean Stratakos"));
});
