import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxReadAsk,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { expect, it } from "vitest";
import { chatAnswerBlocks, chatAskBlocks } from "./slack-chat-asks.js";

const ASK_ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";

const NO_PLACE = { link: undefined, workspace: undefined };

const STEPS = ["Press Mark done.", "Check the settled post."];

function answeredItem(ask: InboxReadAsk, answers: Omit<InboxAnswers, "ask">): InboxItem {
  return {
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
    thread: [
      {
        id: ASK_ID,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Press Mark done on this one in Slack.",
        createdAt: 1_000,
        ask,
      },
      {
        id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "",
        answers: { ask: ASK_ID, ...answers },
        createdAt: 2_000,
      },
    ],
  };
}

const TODO: InboxReadAsk = {
  type: INBOX_ASK.DO,
  steps: STEPS,
  status: INBOX_ASK_STATUS.ANSWERED,
};

it.each([
  { name: "to-do", item: answeredItem(TODO, { reply: INBOX_REPLY.DONE, steps: [0, 1] }) },
  {
    name: "typed setting change, keeping its new value out of Slack",
    item: answeredItem(
      {
        type: INBOX_ASK.SETUP,
        card: SETUP_CARD.CONFIRM,
        key: "workspace-name",
        title: "Change Workspace name",
        change: { from: "Stage", to: "Secret Project" },
        status: INBOX_ASK_STATUS.ANSWERED,
      },
      { reply: INBOX_REPLY.APPROVED },
    ),
  },
])("leaves only an answered footer on the agent's settled $name", ({ item }) => {
  expect(chatAskBlocks({ item }, NO_PLACE)).toEqual([
    { type: "context", elements: [{ type: "mrkdwn", text: "Answered" }] },
  ]);
});

it("draws an open Connect card as a button to the integration's own Settings page", () => {
  const { thread = [], ...rest } = answeredItem(
    {
      type: INBOX_ASK.SETUP,
      card: SETUP_CARD.CONNECT,
      key: "vercel",
      title: "Connect Vercel",
      status: INBOX_ASK_STATUS.OPEN,
    },
    { reply: INBOX_REPLY.DONE },
  );

  const item = { ...rest, status: INBOX_STATUS.OPEN, thread: thread.slice(0, 1) };
  const blocks = chatAskBlocks({ item }, { link: undefined, workspace: "stage" });

  expect(blocks).toContainEqual({
    type: "actions",
    elements: [
      expect.objectContaining({
        text: { type: "plain_text", text: "Connect Vercel" },
        url: "https://vespin.dev/stage/settings/connected-accounts/vercel",
      }),
    ],
  });
});

it.each([
  {
    name: "a pick, every option drawn with the others struck",
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Merge now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.ANSWERED,
    } satisfies InboxReadAsk,
    answers: { reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] },
    drawn: ["✓ *Merge now*", "~Wait~"],
    unsaid: [],
  },
  {
    name: "a to-do done, its ticked steps and its reply",
    ask: TODO,
    answers: { reply: INBOX_REPLY.DONE, steps: [0, 1] },
    drawn: ["✓ *Press Mark done.*", "✓ *Check the settled post.*", '"Done"'],
    unsaid: [],
  },
  {
    name: "an answer in the member's own words, the steps as asked and no reply words",
    ask: TODO,
    answers: { reply: INBOX_REPLY.ANSWERED },
    drawn: ["1. Press Mark done.\\n2. Check the settled post."],
    unsaid: ["own words", "~"],
  },
])("draws the member's answer of $name", ({ ask, answers, drawn, unsaid }) => {
  const blocks = JSON.stringify(chatAnswerBlocks(ask, { ask: ASK_ID, ...answers }));

  for (const words of drawn) expect(blocks).toContain(words);

  for (const words of unsaid) expect(blocks).not.toContain(words);
});

it("draws an open form as one input per field, each pick preset to and marked as the recommendation, and a Submit", () => {
  const { thread = [], ...rest } = answeredItem(
    {
      type: INBOX_ASK.ANSWER,
      fields: [
        {
          type: INBOX_FIELD.SELECT,
          label: "Where it lives",
          options: ["A new Status tab", "A pinned page"],
          recommended: "A pinned page",
        },
        { type: INBOX_FIELD.BOOLEAN, label: "Page on-call too", recommended: "Yes" },
        { type: INBOX_FIELD.NUMBER, label: "Retries" },
      ],
      status: INBOX_ASK_STATUS.OPEN,
    },
    { reply: INBOX_REPLY.SUBMITTED },
  );

  const item = { ...rest, status: INBOX_STATUS.OPEN, thread: thread.slice(0, 1) };
  const blocks = chatAskBlocks({ item }, NO_PLACE);
  const inputs = blocks.filter((block) => block["type"] === "input");
  const preset = { text: { type: "plain_text", text: "A pinned page · Recommended" }, value: "1" };
  const yes = { text: { type: "plain_text", text: "Yes · Recommended" }, value: "0" };

  expect(inputs.map((block) => block["label"])).toEqual([
    { type: "plain_text", text: "Where it lives" },
    { type: "plain_text", text: "Page on-call too" },
    { type: "plain_text", text: "Retries" },
  ]);
  expect(inputs.map((block) => block["element"])).toEqual([
    expect.objectContaining({ type: "static_select", initial_option: preset }),
    expect.objectContaining({ type: "radio_buttons", initial_option: yes }),
    expect.objectContaining({ type: "number_input" }),
  ]);
  expect(blocks).toContainEqual({
    type: "actions",
    elements: [expect.objectContaining({ text: { type: "plain_text", text: "Submit" } })],
  });
});

it("keeps a form too long for a Slack message as a list, its Yes/No recommendation marked", () => {
  const { thread = [], ...rest } = answeredItem(
    {
      type: INBOX_ASK.ANSWER,
      fields: [
        { type: INBOX_FIELD.BOOLEAN, label: "Page on-call too", recommended: "No" },
        ...Array.from({ length: 49 }, (_, at) => ({
          type: INBOX_FIELD.TEXT,
          label: `Note ${at + 1}`,
        })),
      ],
      status: INBOX_ASK_STATUS.OPEN,
    },
    { reply: INBOX_REPLY.SUBMITTED },
  );

  const item = { ...rest, status: INBOX_STATUS.OPEN, thread: thread.slice(0, 1) };
  const blocks = chatAskBlocks({ item }, NO_PLACE);

  expect(blocks.some((block) => block["type"] === "input")).toBe(false);
  expect(JSON.stringify(blocks)).toContain("• Page on-call too: Yes / **No** · Recommended");
});
