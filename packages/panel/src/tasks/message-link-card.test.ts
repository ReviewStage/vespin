// @vitest-environment jsdom

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { CHIP_REACH } from "@repo/features/chip-reach";
import { ENTITY_KIND } from "@repo/features/entity-kind";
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
import { demoChatSent, demoChiefChat, demoReplyLands } from "@repo/host/fixture-inbox";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { entityHasCard } from "../entities/entity-card.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { cardMessageWords } from "./card-message-words.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { MessageChipCard, UnreadMessageCard } from "./chip-cards.js";
import { ChipCards } from "./chip-cards-place.js";
import { ClosedChipCard } from "./chip-reach.js";
import { MessageWords } from "./inbox-message.js";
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

  const message: ManagerChatLiveMessage = {
    id: "00000010",
    seq: 10,
    clientKey: "key-10",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Product",
    text: `Following up on [@Dean's note](${MESSAGE_URL}) now.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: Date.UTC(2026, 11, 11, 19, 0),
    editedAt: null,
  };

  const container = await mount(
    createElement(ChatMessageBody, {
      agentId: MANAGER_ID,
      message,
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

test("a Manager chat message with a lone message link draws both the chip and quote card", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const message: ManagerChatLiveMessage = {
    id: "00000012",
    seq: 12,
    clientKey: "key-12",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Product",
    text: MESSAGE_URL,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: Date.UTC(2026, 11, 11, 19, 1),
    editedAt: null,
  };

  const container = await mount(
    createElement(ChatMessageBody, {
      agentId: MANAGER_ID,
      message,
      children: (body) => createElement("div", null, body.words),
    }),
  );

  const quote = container.querySelector('[data-message-quote="read"]');
  expect(quote).not.toBeNull();
  expect(quote?.textContent).toContain(PREVIEW.text);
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

test("a coding agent transcript message linking to a Vespin message draws the quote card", async () => {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const container = await mount(
    createElement(TranscriptWords, {
      text: `Checked [@Dean's note](${MESSAGE_URL}) before editing.`,
    }),
  );

  const quote = container.querySelector('[data-message-quote="read"]');
  expect(quote).not.toBeNull();
  expect(quote?.textContent).toContain("Dean Stratakos");
  expect(quote?.textContent).toContain(PREVIEW.text);
});

function privateNoteMessage(): ManagerChatLiveMessage {
  return {
    id: "00000011",
    seq: 11,
    clientKey: "key-11",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Product",
    text: `See [@Private note](${MESSAGE_URL}) here.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: Date.UTC(2026, 11, 11, 19, 10),
    editedAt: null,
  };
}

async function mountPrivateNote(onOpen: (link: ReadLink) => void = () => undefined) {
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  });

  return mount(
    createElement(ChatMessageBody, {
      agentId: MANAGER_ID,
      message: privateNoteMessage(),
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

test("the demo's unscripted reply draws Continue in web and Download for Mac as links to the web app and the Mac download", async () => {
  handState({});
  const landed = Date.UTC(2026, 11, 18, 18, 0);
  demoChatSent({ agentId: "agent-chief", clientKey: "visitor", text: "Write me a haiku" }, landed);
  demoReplyLands("visitor");

  const reply = demoChiefChat(
    {
      landed,
      person: { userId: "user-ada", name: "Ada Lovelace" },
      chief: { id: "agent-chief", name: "Chief of Staff" },
      links: {
        invitesTask: "",
        invitesAgent: "",
        pullRequest: "",
        inbox: "",
        roundingAgent: "",
        releaseManager: "",
      },
    },
    landed,
  ).messages.find((each) => each.id === "visitor-reply");

  const container = await mount(createElement(TranscriptWords, { text: reply?.text ?? "" }));

  const links = [...container.querySelectorAll("a")].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);

  expect(links).toEqual([
    ["Continue in web", "https://vespin.dev/app"],
    ["Download for Mac", "https://vespin.dev/download"],
  ]);
  expect(container.querySelector("[data-mention-ref], [data-site-chip]")).toBeNull();
});
