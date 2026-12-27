import { describe, expect, it } from "vitest";
import { EMPTY_INBOX_DRAFT } from "./inbox-draft.js";
import { inboxThreadMessages } from "./inbox-list-model.js";
import { inboxAnsweredAsks } from "./inbox-settled-asks.js";
import {
  sentReplyWords,
  type UndeliveredReply,
  undeliveredAnswers,
  undeliveredRetryRevision,
  undeliveredSettled,
  undeliveredTakenBack,
  withoutUndeliveredAnswers,
  withUndelivered,
} from "./inbox-undelivered.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";

const READER = "a1b2c3d4-0000-4000-8000-000000000001";
const ASK_ID = "0b0e0f0a-0000-4000-8000-000000000001";
const ITEM_ID = "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b";

const asked = (status: (typeof INBOX_ASK_STATUS)[keyof typeof INBOX_ASK_STATUS]): InboxMessage => ({
  id: ASK_ID,
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: "Merge #128?",
  createdAt: 1,
  ask: {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Approve & merge" }, { label: "Request changes" }],
    status,
  },
});

function itemOf(thread: readonly InboxMessage[]): InboxItem {
  return {
    id: ITEM_ID,
    agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    key: "merge-128",
    revision: 1,
    version: 1,
    title: "Merge #128?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    startedBy: { userId: READER, name: "Dana" },
    thread,
    postedAt: 1,
    updatedAt: 1,
  };
}

const ANSWERS = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Approve & merge"] };

const REFUSED: UndeliveredReply = {
  key: "refused-answer",
  taskId: null,
  itemId: ITEM_ID,
  text: "",
  attachments: [],
  files: 0,
  answers: ANSWERS,
  at: 2,
  why: "The message could not be sent. Try again.",
};

describe("an answer that was not delivered", () => {
  it("stands in for the open ask, so the thread draws one card with its picks, not an empty one beside it", () => {
    const item = withUndelivered(itemOf([asked(INBOX_ASK_STATUS.OPEN)]), [REFUSED], undefined);
    const held = undeliveredAnswers(item.thread, [REFUSED]);

    expect(held.holdsAsk).toBe(true);
    expect([
      ...withoutUndeliveredAnswers(inboxAnsweredAsks(item.thread ?? []), held.compact).keys(),
    ]).toEqual([REFUSED.key]);
  });

  it("draws as its compact stamp once its ask is no longer the open one", () => {
    const item = withUndelivered(itemOf([asked(INBOX_ASK_STATUS.ANSWERED)]), [REFUSED], undefined);
    const held = undeliveredAnswers(item.thread, [REFUSED]);

    expect(held.holdsAsk).toBe(false);
    expect(withoutUndeliveredAnswers(inboxAnsweredAsks(item.thread ?? []), held.compact).size).toBe(
      0,
    );
    expect(inboxThreadMessages(item, "Product", READER).at(-1)?.stamp?.words).toBe(
      'Chose "Approve & merge"',
    );
  });

  it("stays until its ask is answered by another reply, then settles", () => {
    const open = itemOf([asked(INBOX_ASK_STATUS.OPEN)]);

    expect([...undeliveredSettled([REFUSED], [open])]).toEqual([]);

    const answeredAgain = itemOf([
      asked(INBOX_ASK_STATUS.ANSWERED),
      {
        id: "0b0e0f0a-0000-4000-8000-000000000002",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "",
        answers: ANSWERS,
        clientKey: "second-answer",
        createdAt: 3,
      },
    ]);

    expect([...undeliveredSettled([REFUSED], [answeredAgain])]).toEqual([REFUSED.key]);
  });

  it("stays after its ask is answered when it holds a note, so its words can still be taken back", () => {
    const answered = itemOf([asked(INBOX_ASK_STATUS.ANSWERED)]);
    const noted = { ...REFUSED, text: "Squash the commits first." };

    expect([...undeliveredSettled([noted], [answered])]).toEqual([]);
    expect([...undeliveredSettled([REFUSED], [answered])]).toEqual([REFUSED.key]);
  });

  it("stays when its ask was withdrawn, so its words can still be taken back", () => {
    const withdrawn = itemOf([asked(INBOX_ASK_STATUS.WITHDRAWN)]);

    expect([...undeliveredSettled([REFUSED], [withdrawn])]).toEqual([]);
  });

  it("treats the same reply words under a new revision as a different send, so it gets a new key", () => {
    const first = { text: "Approved.", attachments: [], revision: 1 };

    expect(sentReplyWords(first)).toBe(sentReplyWords({ ...first }));
    expect(sentReplyWords(first)).not.toBe(sentReplyWords({ ...first, revision: 2 }));
    expect(sentReplyWords(first)).not.toBe(sentReplyWords({ ...first, revision: undefined }));
  });

  it("fills in the item revision on retry only when the reply lacks one and the item awaits a nod", () => {
    const notice: InboxItem = {
      ...itemOf([
        {
          id: ASK_ID,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "Shipped the fix.",
          createdAt: 1,
        },
      ]),
      revision: 4,
      needsReply: false,
    };

    const asking = { ...itemOf([asked(INBOX_ASK_STATUS.OPEN)]), revision: 4 };

    expect(undeliveredRetryRevision(notice, { revision: undefined })).toBe(4);
    expect(undeliveredRetryRevision(notice, { revision: 2 })).toBe(2);
    expect(undeliveredRetryRevision(asking, { revision: undefined })).toBeUndefined();
  });
});

it("takes a reply back a blank line ahead of the words written since", () => {
  const noted = (note: string) => ({ ...EMPTY_INBOX_DRAFT, note });

  expect(undeliveredTakenBack(noted("Then fix CI"), noted("Rebase on main")).note).toBe(
    "Rebase on main\n\nThen fix CI",
  );
});
