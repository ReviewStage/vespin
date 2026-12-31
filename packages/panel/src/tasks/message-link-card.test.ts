// @vitest-environment jsdom

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { CHIP_REACH } from "@repo/features/chip-reach";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, type FeedManagerThread } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import {
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type ReadLink } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MESSAGE_PREVIEW_SOURCE, type MessagePreview } from "@repo/features/message-preview-wire";
import { agentGoneFacts } from "@repo/features/shown-agent-read";
import { TASKS_READ } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { entityHasCard } from "../entities/entity-card.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import {
  advanceFakeTimers,
  settleQueries,
  testQueryClientNow,
  withQueryClient,
} from "../testing/copy-feedback.js";
import { cardMessageWords } from "./card-message-words.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { MessageChipCard, UnreadMessageCard } from "./chip-cards.js";
import { ChipCards } from "./chip-cards-place.js";
import { ClosedChipCard } from "./chip-reach.js";
import { MessageWords } from "./inbox-message.js";
import { FallbackQuoteHolder, QuoteHolder } from "./message-preview-read.js";
import { SentMessageWords } from "./skill-chip.js";
import { useFeedTitle } from "./stored-title.js";
import { TranscriptWords } from "./transcript-blocks.js";
import { OpenLinkProvider } from "./use-open-link.js";

const MANAGER_ID = "2185d442-8e33-44f1-8765-51e918ffa629";
const QUOTED_ID = "00000007";
const MESSAGE_URL = `https://vespin.dev/stage/agent/${MANAGER_ID}/message/${QUOTED_ID}`;

const PREVIEW: MessagePreview = {
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: "user-dean",
  authorName: "Dean Stratakos",
  at: Date.UTC(2026, 11, 11, 18, 30),
  sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
  sourceName: "Chief of Staff",
  text: "Let's ship the quote cards for agents and Managers too.",
};

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

beforeEach(() => {
  fakeAppBridge({ wantTaskListRows: () => () => undefined });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function managerMessage(text: string): ManagerChatLiveMessage {
  return {
    id: "00000010",
    seq: 10,
    clientKey: "key-10",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Product",
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: Date.UTC(2026, 11, 11, 19, 0),
    editedAt: null,
  };
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
  await act(async () => {
    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
}

async function mount(node: ReactNode, onOpen: (link: ReadLink) => void = () => undefined) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(withQueryClient(createElement(OpenLinkProvider, { value: onOpen }, node)));
  });
  await settle();

  return container;
}

test("a Manager chat message linking to a Vespin message draws the link chip and quote card underneath", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const opened: ReadLink[] = [];

  const container = await mount(
    createElement(ChatMessageBody, {
      agentId: MANAGER_ID,
      message: managerMessage(`Following up on [@Dean's note](${MESSAGE_URL}) now.`),
      children: (body) => createElement("div", null, body.words),
    }),
    (href) => opened.push(href),
  );

  const quote = container.querySelector('[data-message-quote="read"]');
  expect(quote).not.toBeNull();
  expect(quote?.textContent).toContain("Dean Stratakos");
  expect(quote?.textContent).toContain("Chat with Chief of Staff");
  expect(quote?.textContent).toContain(PREVIEW.text);
  expect(container.textContent).toContain("Following up on");
  expect(container.textContent).toContain("Dean's note");

  const openButton = quote?.querySelector('button[aria-label="Open the message"]');
  expect(openButton).not.toBeNull();
  await act(async () => {
    openButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(opened).toEqual([
    {
      workspace: "stage",
      place: {
        kind: LINK_DESTINATION.MESSAGE,
        agentId: MANAGER_ID,
        messageId: QUOTED_ID,
      },
    },
  ]);
});

function drawnIn(container: Element) {
  return [...container.querySelectorAll("[data-message-quote], [data-mention-ref]")].flatMap(
    (drawn) => {
      if (drawn.parentElement?.closest("[data-message-quote]")) return [];

      return [drawn.hasAttribute("data-message-quote") ? "card" : "chip"];
    },
  );
}

const DEAN_NOTE = `[@Dean's note](${MESSAGE_URL})`;

test.each([
  { where: "is the whole message", text: MESSAGE_URL, drawn: ["card"] },
  { where: "is a lone mention", text: DEAN_NOTE, drawn: ["card"] },
  { where: "follows a note", text: `Take this on.\n\n${DEAN_NOTE}`, drawn: ["card"] },
  {
    where: "is on its own line of a paragraph",
    text: `Take this on.\n${DEAN_NOTE}\nThanks.`,
    drawn: ["card"],
  },
  { where: "is a list item", text: `- ${DEAN_NOTE}`, drawn: ["card"] },
  { where: "is in a sentence", text: `See ${DEAN_NOTE} first.`, drawn: ["chip", "card"] },
])("a message link that $where draws $drawn", async ({ text, drawn }) => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const opened: ReadLink[] = [];

  for (const typed of [true, false]) {
    const container = await mount(createElement(TranscriptWords, { text, typed }), (link) =>
      opened.push(link),
    );

    expect(drawnIn(container)).toEqual(drawn);
    expect(container.textContent).toContain(PREVIEW.text);

    if (text.includes("Thanks.")) {
      expect(container.textContent).toMatch(/^Take this on\..*Thanks\.$/su);
    }

    await act(async () => {
      container.querySelector<HTMLElement>('button[aria-label="Open the message"]')?.click();
    });
  }

  const place = { kind: LINK_DESTINATION.MESSAGE, agentId: MANAGER_ID, messageId: QUOTED_ID };
  expect(opened).toEqual([
    { workspace: "stage", place },
    { workspace: "stage", place },
  ]);
});

test("cards in one paragraph stand in the order their links were written", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: ({ messageId }) =>
      Promise.resolve({ preview: { ...PREVIEW, text: `Quoted ${messageId}` } }),
  });

  const [first, second] = ["00000001", "00000002"].map((id) => MESSAGE_URL.replace(QUOTED_ID, id));
  const text = `See ${first} before this.\n${second}\nThanks.`;
  const container = await mount(createElement(TranscriptWords, { text, typed: true }));

  const quotes = [...container.querySelectorAll(".ui-message-quote-words")];

  expect(drawnIn(container)).toEqual(["chip", "card", "card"]);
  expect(quotes.map((quote) => quote.textContent)).toEqual(["Quoted 00000001", "Quoted 00000002"]);
});

test("a lone message link past the card limit keeps its chip", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const text = [1, 2, 3, 4].map((id) => `${MESSAGE_URL.slice(0, -1)}${id}`).join("\n");
  const container = await mount(createElement(TranscriptWords, { text, typed: true }));

  expect(drawnIn(container)).toEqual(["card", "card", "card", "chip"]);
});

test("a lone message link whose message can't be read falls back to its chip", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  });

  const container = await mount(createElement(TranscriptWords, { text: DEAN_NOTE, typed: true }));

  expect(drawnIn(container)).toEqual(["chip"]);
});

test("a lone message link inside a quoted message draws its chip, never a card in a card", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({ preview: { ...PREVIEW, text: DEAN_NOTE } }),
  });

  const container = await mount(createElement(TranscriptWords, { text: DEAN_NOTE, typed: true }));
  const words = container.querySelector(".ui-message-quote-words");

  expect(container.querySelectorAll("[data-message-quote]")).toHaveLength(1);
  expect(words?.querySelectorAll("[data-mention-ref]")).toHaveLength(1);
});

test("a quoted message's picture draws as an inline picture chip read from its own chat, never as its [Picture 1] marker", async () => {
  handState({});
  const pictures: unknown[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({
        preview: {
          ...PREVIEW,
          text: "Like this [Picture 1]",
          pictures: [{ id: "picture-7", mediaType: INBOX_IMAGE_TYPE.PNG, name: "Picture 1" }],
        },
      }),
    [ACT_KIND.AGENTS_PICTURE]: (request) => {
      pictures.push(request);

      return Promise.resolve({ contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" });
    },
  });

  const container = await mount(
    createElement(
      ChipCards,
      { value: { taskCard: () => undefined, messageWords: cardMessageWords } },
      createElement(TranscriptWords, { text: `Can we do something like ${MESSAGE_URL} here?` }),
    ),
  );

  const words = container.querySelector('[data-message-quote="read"] .ui-message-quote-words');

  expect({
    marker: words?.textContent?.includes("[Picture 1]"),
    chip: words?.textContent?.includes("Like this Picture 1"),
    picture: words?.querySelector("img[src^='data:image/png']") !== null,
    read: pictures,
  }).toEqual({
    marker: false,
    chip: true,
    picture: true,
    read: [{ agentId: MANAGER_ID, pictureId: "picture-7" }],
  });
});

test("a streaming coding agent message linking to a Vespin message draws the quote card", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const container = await mount(
    createElement(TranscriptWords, {
      text: `Checking [@Dean's note](${MESSAGE_URL}) while streaming.`,
      streaming: true,
    }),
  );

  const quote = container.querySelector('[data-message-quote="read"]');
  expect(quote).not.toBeNull();
  expect(quote?.textContent).toContain(PREVIEW.text);
});

test("an agent Inbox thread message linking to a Vespin message draws the quote card", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const message: InboxMessage = {
    id: "row-1",
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: `See [@Dean's note](${MESSAGE_URL}) for the decision.`,
    createdAt: Date.UTC(2026, 11, 11, 19, 5),
  };

  const container = await mount(
    createElement(MessageWords, {
      agentId: MANAGER_ID,
      itemId: "item-1",
      message,
      images: { read: () => Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }) },
    }),
  );

  const quote = container.querySelector('[data-message-quote="read"]');
  expect(quote).not.toBeNull();
  expect(quote?.textContent).toContain("Dean Stratakos");
  expect(quote?.textContent).toContain(PREVIEW.text);
});

async function mountPrivateNote(onOpen: (link: ReadLink) => void = () => undefined) {
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  });

  return mount(
    createElement(ChatMessageBody, {
      agentId: MANAGER_ID,
      message: managerMessage(`See [@Private note](${MESSAGE_URL}) here.`),
      children: (body) => createElement("div", null, body.words),
    }),
    onOpen,
  );
}

test("a link to a message whose agent is still being read draws only the kind word, never its written label", async () => {
  handState({});

  const container = await mountPrivateNote();

  expect(container.querySelector("[data-message-quote]")).toBeNull();
  expect(container.textContent?.trim()).toBe("See Message here.");
});

test("a link to a message the reader can't open draws a locked Message chip that opens nothing", async () => {
  const listed = stateWith({}, {});

  handState(
    {},
    {
      tasks: { ...listed.tasks, listed: true, listStatus: TASKS_READ.READY },
      [LIVE_READ.SHOWN_AGENTS]: {
        [MANAGER_ID]: { failed: true, cause: agentGoneFacts(undefined) },
      },
    },
  );

  const opened: ReadLink[] = [];
  const container = await mountPrivateNote((link) => opened.push(link));
  const chip = container.querySelector("[data-mention-ref]");

  expect(container.querySelector("[data-message-quote]")).toBeNull();
  expect(container.textContent?.trim()).toBe("See Message here.");
  expect(chip?.getAttribute("data-state")).toBe(CHIP_REACH.CLOSED);
  expect(container.querySelector("a, button")).toBeNull();

  await act(async () => {
    chip?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(opened).toEqual([]);

  const card = await mount(
    createElement(ClosedChipCard, {
      entity: { kind: ENTITY_KIND.MESSAGE, agentId: MANAGER_ID, messageId: QUOTED_ID },
    }),
  );

  expect(card.textContent).toBe("MessageYou can't open this message.");
});

test("an inline message chip with a generic label names the message's author once preview resolves, never its thread or chat", async () => {
  handState({});

  const threadPreview: MessagePreview = {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: "user-dean",
    authorName: "Dean Stratakos",
    at: Date.UTC(2026, 11, 11, 18, 45),
    sourceKind: MESSAGE_PREVIEW_SOURCE.THREAD,
    sourceName: "Working style: 3-autonomy picker",
    text: "Full spec is attached with dark mode contrast checks.",
  };

  let previewCalls = 0;

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => {
      previewCalls += 1;

      return Promise.resolve({ preview: threadPreview });
    },
  });

  const container = await mount(
    createElement(TranscriptWords, {
      text: `See [@Message from Product](${MESSAGE_URL}) for the thread.`,
    }),
  );

  const chip = container.querySelector("[data-mention-ref]");
  expect(chip).not.toBeNull();
  expect(chip?.textContent).toContain("Message from Dean Stratakos");
  expect(chip?.textContent).not.toContain("Working style");
  expect(chip?.textContent).not.toContain("Message from Product");
  expect(chip?.querySelector("svg")).toBeNull();
  expect(previewCalls).toBe(1);
});

test("a message a Slack member wrote shows their name and Slack face on the chip and the quote card, not the Manager's", async () => {
  handState({});

  const picture = "https://avatars.slack-edge.com/2026-12-01/hunter_72.png";

  const slackPreview: MessagePreview = {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorName: "Hunter",
    authorPicture: picture,
    at: Date.UTC(2026, 11, 11, 19, 26),
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: "Dinner Manager",
    agentName: "Dinner Manager",
    text: "I'm attaching a transcript from the planning session.",
  };

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: slackPreview }),
  });

  const container = await mount(
    createElement(TranscriptWords, { text: `Can we read ${MESSAGE_URL} and figure it out?` }),
  );

  const chip = container.querySelector("[data-mention-ref]");
  const quote = container.querySelector('[data-message-quote="read"]');

  expect({
    chip: chip?.textContent?.includes("Message from Hunter"),
    excerpt: chip?.textContent?.includes("transcript"),
    chipFace: chip?.querySelector("img")?.getAttribute("src"),
    quoteFace: quote?.querySelector(".ui-message-quote-face img")?.getAttribute("src"),
  }).toEqual({ chip: true, excerpt: false, chipFace: picture, quoteFace: picture });
});

test("MessageChipCard resolves thread replies and older messages via the shared preview query", async () => {
  handState({});
  fakeAppBridge({ wantTaskListRows: () => () => undefined });

  const threadPreview: MessagePreview = {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: "user-dean",
    authorName: "Dean Stratakos",
    at: Date.UTC(2026, 11, 11, 18, 45),
    sourceKind: MESSAGE_PREVIEW_SOURCE.THREAD,
    sourceName: "Working style: 3-autonomy picker",
    text: "Shipped the 3-style autonomy picker mockup.",
  };

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: threadPreview }),
  });

  const container = await mount(
    createElement(MessageChipCard, {
      agentId: MANAGER_ID,
      messageId: QUOTED_ID,
      workspace: "stage",
      reading: createElement("div", { "data-reading": "" }, "Loading"),
      fallback: createElement(UnreadMessageCard, { glyph: null, name: "Message from Product" }),
    }),
  );

  const card = container.querySelector("[data-message-card]");
  expect(card).not.toBeNull();
  expect(card?.textContent).toContain("Dean Stratakos");
  expect(card?.textContent).toContain("Shipped the 3-style autonomy picker mockup.");
  expect(card?.textContent).toContain("Working style: 3-autonomy picker");
});

test("MessageChipCard renders the unavailable state when the preview endpoint refuses", async () => {
  handState({});
  fakeAppBridge({ wantTaskListRows: () => () => undefined });
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  });

  const container = await mount(
    createElement(MessageChipCard, {
      agentId: MANAGER_ID,
      messageId: QUOTED_ID,
      workspace: "stage",
      reading: createElement("div", { "data-reading": "" }, "Loading"),
      fallback: createElement(UnreadMessageCard, { glyph: null, name: "Message from Product" }),
    }),
  );

  const card = container.querySelector("[data-message-card]");
  expect(card).not.toBeNull();
  expect(card?.textContent).toContain("Can't read this message.");
});

test("no-op echo hover pills are suppressed when a chip has no extra metadata", async () => {
  handState({});
  expect(entityHasCard({ kind: ENTITY_KIND.SETTINGS }, false)).toBe(false);
  expect(entityHasCard({ kind: ENTITY_KIND.SETTINGS }, true)).toBe(true);
  expect(
    entityHasCard({ kind: ENTITY_KIND.MESSAGE, agentId: MANAGER_ID, messageId: QUOTED_ID }, false),
  ).toBe(true);

  const container = await mount(
    createElement(TranscriptWords, {
      text: "Open [Settings](https://vespin.dev/stage/settings) to update defaults.",
    }),
  );

  const chip = container.querySelector("[data-mention-ref]");
  expect(chip).not.toBeNull();
  expect(chip?.hasAttribute("data-carded")).toBe(false);
});

test("a line another agent sent draws its forwarded message live, and from its kept copy where the original is closed", async () => {
  const holder = { agentId: MANAGER_ID, messageId: "line-1" };

  for (const closed of [false, true]) {
    handState({});
    const asked: boolean[] = [];

    fakeActPort({
      [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: (params: { readonly holderMessageId?: string }) => {
        const kept = params.holderMessageId === holder.messageId;
        asked.push(kept);

        return Promise.resolve(
          closed && !kept ? { failure: AGENT_CALL_FAILURE.NOT_FOUND } : { preview: PREVIEW },
        );
      },
    });

    const container = await mount(
      createElement(
        FallbackQuoteHolder,
        { value: holder },
        createElement(TranscriptWords, { text: `${MESSAGE_URL}${closed ? "1" : "2"}` }),
      ),
    );

    expect(drawnIn(container)).toEqual(["card"]);
    expect(asked.includes(true)).toBe(closed);
  }
});

test("the card of an Inbox thread's message opens that thread at the message", async () => {
  handState({});
  const messageId = "5d0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
  const itemId = "6d0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
  const opened: ReadLink[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({
        preview: { ...PREVIEW, sourceKind: MESSAGE_PREVIEW_SOURCE.THREAD, itemId },
      }),
  });

  const container = await mount(
    createElement(TranscriptWords, {
      text: `https://vespin.dev/stage/agent/${MANAGER_ID}/message/${messageId}`,
    }),
    (link) => opened.push(link),
  );

  await act(async () => {
    container.querySelector<HTMLElement>('button[aria-label="Open the message"]')?.click();
  });

  expect(opened).toEqual([
    {
      workspace: "stage",
      place: { kind: LINK_DESTINATION.INBOX_ITEM, agentId: MANAGER_ID, itemId, messageId },
    },
  ]);
});

test("a message chip keeps its author and quote card when a later read of the message goes unanswered", async () => {
  handState({});
  let answered = true;
  let reads = 0;

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => {
      reads += 1;

      return Promise.resolve(
        answered ? { preview: PREVIEW } : { failure: AGENT_CALL_FAILURE.UNANSWERED },
      );
    },
  });

  const container = await mount(
    createElement(TranscriptWords, { text: `[@Message from Product](${MESSAGE_URL}) look here` }),
  );

  expect(container.querySelector("[data-mention-ref]")?.textContent).toContain(
    "Message from Dean Stratakos",
  );

  answered = false;
  await act(() => testQueryClientNow().refetchQueries());
  await settle();

  expect(reads).toBeGreaterThan(1);
  expect(container.querySelector("[data-mention-ref]")?.textContent).toContain(
    "Message from Dean Stratakos",
  );
  expect(container.querySelector('[data-message-quote="read"]')).not.toBeNull();
});

test("an Inbox row and thread title name a linked message's author from the copy kept with the message that links it", async () => {
  const root = {
    ...managerMessage(`[@Message from Product](${MESSAGE_URL}) look here`),
    agentId: MANAGER_ID,
  };

  const entry: FeedManagerThread<InboxAnyHolder, InboxRow> = {
    kind: FEED_ENTRY.MANAGER_THREAD,
    key: root.id,
    activityAt: root.createdAt,
    unread: false,
    due: false,
    thread: {
      agentId: MANAGER_ID,
      rootId: root.id,
      rootSeq: root.seq,
      latestSeq: root.seq,
      replyCount: 0,
      managerTitle: "Product",
      managerFace: null,
      lastActivityAt: root.createdAt,
      doneThrough: null,
      unread: false,
      readThrough: null,
      markedUnread: false,
      remindAt: null,
      remindThrough: null,
      root,
      replies: [],
      askedEarlier: [],
    },
    asks: [],
    dueAsks: [],
  };

  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: (params: { readonly holderMessageId?: string }) =>
      Promise.resolve(
        params.holderMessageId === root.id
          ? { preview: PREVIEW }
          : { failure: AGENT_CALL_FAILURE.NOT_FOUND },
      ),
  });

  function Title(): ReactNode {
    return useFeedTitle(entry)?.drawn;
  }

  const row = await mount(
    createElement(SentMessageWords, {
      agentId: MANAGER_ID,
      messageId: root.id,
      files: [],
      words: root.text,
      clip: 160,
    }),
  );

  const title = await mount(createElement(Title));

  for (const drawn of [row, title]) {
    expect(drawn.querySelector("[data-mention-ref]")?.textContent).toContain(
      "Message from Dean Stratakos",
    );
  }
});

test("rereads for a quote not kept yet stop when the service goes unanswered", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });

  try {
    handState({});
    let heldReads = 0;

    fakeActPort({
      [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: (params: { readonly holderMessageId?: string }) => {
        if (params.holderMessageId !== undefined) heldReads += 1;

        return Promise.resolve({
          failure: heldReads > 1 ? AGENT_CALL_FAILURE.UNANSWERED : AGENT_CALL_FAILURE.NOT_FOUND,
        });
      },
    });

    await mount(
      createElement(
        QuoteHolder,
        { value: { agentId: MANAGER_ID, messageId: "holder" } },
        createElement(TranscriptWords, { text: `[@Message](${MESSAGE_URL}) look here` }),
      ),
    );

    for (let step = 0; step < 10; step += 1) await advanceFakeTimers(2_000);
    const settledReads = heldReads;
    expect(settledReads).toBeGreaterThan(1);

    for (let step = 0; step < 10; step += 1) await advanceFakeTimers(2_000);
    expect(heldReads).toBe(settledReads);
  } finally {
    vi.useRealTimers();
  }
});
