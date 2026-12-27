// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_REACTION } from "@repo/features/manager-chat-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { messageRow } from "../testing/manager-threads.js";
import { AskResolvedMessage, HeldItemMessage, PooledAskAnswer } from "./feed-message.js";
import { useItemThread } from "./use-item-thread.js";

const CODER = "7d0c6f4e-1f43-4b8e-9a51-2f8a0c9d3e11";

const SAID_ID = "5f9e1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b";

const SENT_KEY = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const NOTE_ID = "9c8b7a6f-5e4d-4c3b-8a29-1f0e9d8c7b6a";

const ITEM: InboxItem = {
  id: "a1b2c3d4-0000-4000-8000-000000000001",
  agentId: CODER,
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Alerts wired",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  postedAt: 1_000,
  updatedAt: 1_000,
  thread: [
    {
      id: SAID_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Alerts are wired to the on-call rotation.",
      createdAt: 1_004,
    },
  ],
};

const ITEM_ROW = { itemId: ITEM.id, agentId: null, chatId: null };

const SAID = {
  ...messageRow(SAID_ID, 4),
  ...ITEM_ROW,
  text: "Alerts are wired to the on-call rotation.",
  reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
  reactionCounts: [2],
  reactionsReacted: [false],
  reactionEmoji: ["👍"],
};

const SENT = {
  ...messageRow(SENT_KEY, UNSEQUENCED),
  ...ITEM_ROW,
  clientKey: SENT_KEY,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  text: "Thanks, ship it.",
  delivered: true as const,
  reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
  reactionCounts: [1],
  reactionsReacted: [false],
  reactionEmoji: ["👍"],
};

const NOTE = {
  ...messageRow(NOTE_ID, 5),
  ...ITEM_ROW,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  text: "Closing: the rotation covers it.",
  reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
  reactionCounts: [3],
  reactionsReacted: [false],
  reactionEmoji: ["👍"],
};

const NO_REPLIES = { pendingReplies: new Map(), undelivered: [] };

const ASK_ID = "3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a6b";

const ANSWER_KEY = "6b7c8d9e-0f1a-4b2c-8d3e-4f5a6b7c8d9e";

const ASKED = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Ship it" }, { label: "Hold" }],
  status: INBOX_ASK_STATUS.OPEN,
};

const ANSWERS = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Ship it"] };

const ASK_ROW = {
  ...messageRow(ASK_ID, 4),
  ...ITEM_ROW,
  text: "Ship the alerts today?",
  ask: ASKED,
};

const ASKING: InboxItem = {
  ...ITEM,
  thread: [
    {
      id: ASK_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Ship the alerts today?",
      ask: { ...ASKED, status: INBOX_ASK_STATUS.ANSWERED },
      createdAt: 1_004,
    },
    {
      id: ANSWER_KEY,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "",
      answers: ANSWERS,
      clientKey: ANSWER_KEY,
      createdAt: 2_000,
    },
  ],
};

const ANSWERING = {
  pendingReplies: new Map([
    [ITEM.id, [{ key: ANSWER_KEY, text: "", attachments: [], answers: ANSWERS, at: 2_000 }]],
  ]),
  undelivered: [],
};

const AGENT = {
  subject: undefined,
  name: "Alerts agent",
  face: undefined,
  models: undefined,
  onOpen: () => undefined,
};

const MANAGER = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";

const OLD_ANSWER_ID = "8d9e0f1a-2b3c-4d4e-8f5a-6b7c8d9e0f1a";

const MANAGER_ITEM: InboxItem = {
  ...ITEM,
  agentId: MANAGER,
  thread: [
    {
      id: OLD_ANSWER_ID,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Ship it.",
      createdAt: 1_010,
    },
  ],
};

const OLD_ANSWER = {
  ...messageRow(OLD_ANSWER_ID, 6),
  ...ITEM_ROW,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  text: "Ship it.",
  reactionKinds: [MANAGER_CHAT_REACTION.THUMBS_UP],
  reactionCounts: [4],
  reactionsReacted: [false],
  reactionEmoji: ["👍"],
};

const NO_PICTURES = { read: () => Promise.reject(new Error("no pictures here")) };

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  globalThis.document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function ItemThreadDrawn(): React.JSX.Element {
  const { thread, pending, marksOf } = useItemThread(
    ITEM,
    ITEM.agentId,
    undefined,
    NO_REPLIES,
    "user-dana",
  );

  return createElement(
    Fragment,
    null,
    ...[...thread.map((each) => each.id), ...pending.map((each) => each.key)].map((id) => {
      const message = thread.find((each) => each.id === id) ?? {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "",
        createdAt: 0,
      };

      return createElement(HeldItemMessage, {
        key: id,
        item: ITEM,
        message,
        marks: marksOf(id),
        agent: AGENT,
        images: NO_PICTURES,
        onView: undefined,
        onMarkUnread: () => undefined,
      });
    }),
  );
}

function ClosedDrawn(): React.JSX.Element | null {
  const { thread, marksOf } = useItemThread(ITEM, ITEM.agentId, undefined, NO_REPLIES, "user-dana");
  const note = thread.find((each) => each.id === NOTE_ID);

  return note === undefined
    ? null
    : createElement(AskResolvedMessage, {
        item: ITEM,
        resolve: { key: "resolve", id: "resolve", closer: undefined, note, at: note.createdAt },
        images: NO_PICTURES,
        marking: { marksOf, agent: { agentId: CODER, face: undefined, onOpen: () => undefined } },
      });
}

function OldAnswerDrawn(): React.JSX.Element {
  const [answer] = MANAGER_ITEM.thread ?? [];

  assert.ok(answer !== undefined);

  return createElement(PooledAskAnswer, {
    item: MANAGER_ITEM,
    message: answer,
    images: NO_PICTURES,
    onView: undefined,
    agent: { agentId: MANAGER, face: undefined, onOpen: () => undefined },
  });
}

function AnsweredDrawn(): React.JSX.Element {
  const { thread, pending } = useItemThread(ASKING, CODER, undefined, ANSWERING, "user-dana");

  return createElement(
    "output",
    null,
    JSON.stringify({
      thread: thread.map((each) => [each.id, each.ask?.status ?? null]),
      pending: pending.map((each) => each.key),
    }),
  );
}

const CARRYING: InboxItem = {
  ...ITEM,
  thread: [
    ...(ITEM.thread ?? []),
    {
      id: SENT_KEY,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: SENT.text,
      clientKey: SENT_KEY,
      createdAt: 2_000,
    },
  ],
};

const REPLYING = {
  pendingReplies: new Map([
    [ITEM.id, [{ key: SENT_KEY, text: SENT.text, attachments: [], at: 2_000 }]],
  ]),
  undelivered: [],
};

function CarriedReplyDrawn(): React.JSX.Element {
  const { thread, pending } = useItemThread(CARRYING, CODER, undefined, REPLYING, "user-dana");

  return createElement(
    "output",
    null,
    JSON.stringify({
      thread: thread.map((each) => each.id),
      pending: pending.map((each) => each.key),
    }),
  );
}

async function drawn(
  switched: boolean,
  rows: readonly PoolKindRows[typeof POOL_KIND.MESSAGE][] = [SAID, SENT],
  drawing: () => React.JSX.Element | null = ItemThreadDrawn,
): Promise<HTMLElement> {
  writeAppState({
    ...signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" }),
    syncApplied: switched ? [SYNC_FAMILY.MESSAGES.switch] : [],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.ITEM]: { [ITEM.id]: { rows } } },
    },
  });

  const container = globalThis.document.body.appendChild(globalThis.document.createElement("div"));
  root = createRoot(container);
  await act(async () =>
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(drawing)),
      ),
    ),
  );
  await settleQueries();

  return container;
}

function reactionChips(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[aria-label="Reactions"] button')].map(
    (chip) => chip.getAttribute("aria-label") ?? "",
  );
}

test("under device messages an item's sequenced message reacts by its own id, and a reply still on its way offers no reaction", async () => {
  const pressed: unknown[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.AGENTS_CHAT_REACT]: (payload) => {
      pressed.push(payload);

      return Promise.resolve({ changed: true });
    },
  });

  const container = await drawn(true);
  const chips = reactionChips(container);

  const press = container.querySelector<HTMLButtonElement>(
    'button[aria-label="2 reacted with thumbs up"]',
  );

  assert.ok(press !== null, container.textContent ?? "");
  await act(async () => press.click());
  await settleQueries();

  assert.deepEqual(
    { chips, pressed },
    {
      chips: ["2 reacted with thumbs up"],
      pressed: [
        {
          agentId: CODER,
          messageId: SAID_ID,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          reacted: true,
          emoji: "👍",
        },
      ],
    },
  );
});

test("with device messages off an item's thread draws as the Inbox carried it, with no reactions", async () => {
  fakeActPort({});

  const container = await drawn(false);

  assert.deepEqual(
    { said: container.textContent?.includes("Alerts are wired"), chips: reactionChips(container) },
    { said: true, chips: [] },
  );
});

test("a member's close note on an item reacts by its own id, as any message in its thread does", async () => {
  const pressed: unknown[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.AGENTS_CHAT_REACT]: (payload) => {
      pressed.push(payload);

      return Promise.resolve({ changed: true });
    },
  });

  const container = await drawn(true, [SAID, NOTE], ClosedDrawn);

  const press = container.querySelector<HTMLButtonElement>(
    'button[aria-label="3 reacted with thumbs up"]',
  );

  assert.ok(press !== null, container.textContent ?? "");
  await act(async () => press.click());
  await settleQueries();

  assert.deepEqual(pressed, [
    {
      agentId: CODER,
      messageId: NOTE_ID,
      kind: MANAGER_CHAT_REACTION.THUMBS_UP,
      reacted: true,
      emoji: "👍",
    },
  ]);
});

test("an answer on its way settles its ask in a pooled thread and draws once, before its row lands", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

  const container = await drawn(true, [ASK_ROW], AnsweredDrawn);

  assert.deepEqual(JSON.parse(container.textContent ?? "null"), {
    thread: [
      [ASK_ID, INBOX_ASK_STATUS.ANSWERED],
      [ANSWER_KEY, null],
    ],
    pending: [],
  });
});

test.each([
  {
    until: "while the service has not answered",
    rows: [SAID, { ...SENT, delivered: undefined }],
    thread: [SAID_ID],
    pending: [SENT_KEY],
  },
  {
    until: "once the service took it",
    rows: [SAID, SENT],
    thread: [SAID_ID],
    pending: [SENT_KEY],
  },
  {
    until: "once its own row lands",
    rows: [SAID, { ...SENT, seq: 5, delivered: undefined }],
    thread: [SAID_ID, SENT_KEY],
    pending: [],
  },
])(
  "a reply the Inbox carries before its message row lands draws once in a pooled thread $until",
  async ({ rows, thread, pending }) => {
    fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });

    const container = await drawn(true, rows, CarriedReplyDrawn);

    assert.deepEqual(JSON.parse(container.textContent ?? "null"), { thread, pending });
  },
);

test("a Manager's answer with no chat twin reacts by its own id under device messages", async () => {
  const pressed: unknown[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.AGENTS_CHAT_REACT]: (payload) => {
      pressed.push(payload);

      return Promise.resolve({ changed: true });
    },
  });

  const container = await drawn(true, [OLD_ANSWER], OldAnswerDrawn);

  const press = container.querySelector<HTMLButtonElement>(
    'button[aria-label="4 reacted with thumbs up"]',
  );

  assert.ok(press !== null, container.textContent ?? "");
  await act(async () => press.click());
  await settleQueries();

  assert.deepEqual(pressed, [
    {
      agentId: MANAGER,
      messageId: OLD_ANSWER_ID,
      kind: MANAGER_CHAT_REACTION.THUMBS_UP,
      reacted: true,
      emoji: "👍",
    },
  ]);
});

const WORKSPACE = "4c5d6e7f-8a9b-4c0d-8e1f-2a3b4c5d6e7f";

const TYPED_ASK_ID = "1f2e3d4c-5b6a-4978-8a69-5b4c3d2e1f0a";

const TYPED_ANSWER_ID = "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d";

const TYPED_ASK = {
  id: TYPED_ASK_ID,
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: "Ship the alerts today?",
  ask: { ...ASKED, status: INBOX_ASK_STATUS.ANSWERED },
  createdAt: 1_005,
};

const TYPED_RUN = Array.from({ length: 50 }, (_, at) => ({
  id: `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`,
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: `Step ${at} of the rollout is done.`,
  createdAt: 1_100 + at,
}));

const TYPED_ANSWER = {
  id: TYPED_ANSWER_ID,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  text: "Hold on, I want to see it on staging first.",
  answers: { ask: TYPED_ASK_ID, reply: INBOX_REPLY.ANSWERED },
  createdAt: 2_000,
};

const PAGED: InboxItem = {
  ...ITEM,
  status: INBOX_STATUS.ANSWERED,
  thread: [...(ITEM.thread ?? []), ...TYPED_RUN, TYPED_ANSWER],
};

function TypedAnswerDrawn(): React.JSX.Element | null {
  const { thread, answering } = useItemThread(PAGED, CODER, WORKSPACE, NO_REPLIES, "user-dana");
  const answer = thread.find((each) => each.id === TYPED_ANSWER_ID);

  return answer === undefined || answering === undefined
    ? null
    : createElement(HeldItemMessage, {
        item: answering,
        message: answer,
        marks: undefined,
        agent: AGENT,
        images: NO_PICTURES,
        onView: undefined,
        onMarkUnread: () => undefined,
      });
}

test("a typed answer whose ask arrives on an older page draws that ask in the answer", async () => {
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW]: () => heldUntilClosed(() => undefined),
  });
  const runStart = TYPED_RUN[1];

  assert.ok(runStart !== undefined);
  writeAppState({
    ...signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" }),
    syncApplied: [],
    [LIVE_READ.INBOX_THREAD_OLDER]: {
      [WORKSPACE]: { [PAGED.id]: { rows: { top: runStart.id, messages: [TYPED_ASK] } } },
    },
  });

  const container = globalThis.document.body.appendChild(globalThis.document.createElement("div"));
  root = createRoot(container);
  await act(async () =>
    root?.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(LiveReadSubscription),
          createElement(TypedAnswerDrawn),
        ),
      ),
    ),
  );
  await settleQueries();

  const answered = container.querySelector("[data-inbox-answered]");

  assert.equal(answered?.textContent, "2 options, none picked", container.textContent ?? "");
});
