// @vitest-environment jsdom

import {
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { ACT_KIND } from "@repo/host/acts";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { InboxPictures } from "./inbox-pictures.js";
import { PageAskContext } from "./page-ask-dock.js";

const MANAGER_ID = "2185d442-8e33-44f1-8765-51e918ffa629";
const ITEM_ID = "c744e1de-0dbd-4176-a880-89e23c7caa8d";
const MESSAGE_ID = "5c8b4d3e-3f4a-4b5c-8d6e-7f8a9b0c1d2e";
const COPY_ID = "246eaef1-f006-4a34-8c7e-480636279d38";
const PICTURE_ID = "b7e5db2f-6503-4c4a-96bf-4eea0f3e05b9";
const WORDS = "Updated to v3 with the cleanups below.";

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const ASKED: InboxMessage = {
  id: MESSAGE_ID,
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: `${WORDS}\n\n![Before vs after](https://vespin.dev/stage/agent/${MANAGER_ID}/inbox/${ITEM_ID}/files/${COPY_ID})`,
  files: [{ attachmentId: COPY_ID, name: COPY_ID, mediaType: INBOX_IMAGE_TYPE.PNG }],
  createdAt: 1,
};

const SAID: ManagerChatLiveMessage = {
  id: MESSAGE_ID,
  seq: 10,
  clientKey: MESSAGE_ID,
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Chief of Staff",
  text: WORDS,
  attachments: [
    {
      id: PICTURE_ID,
      mediaType: INBOX_IMAGE_TYPE.PNG,
      width: 1200,
      height: 600,
      byteCount: 204_122,
      caption: "Before vs after",
      at: WORDS.length,
    },
  ],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 1,
  editedAt: null,
};

async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await act(async () => {
      for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
    });
    await settleQueries();
  }
}

test("a Manager's page ask draws its message's picture from the Manager's chat, as Focus does, not the Inbox copy", async () => {
  handState({});
  const pictures: unknown[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_PICTURE]: (request) => {
      pictures.push(request);

      return Promise.resolve({ contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" });
    },
  });

  const copies: string[] = [];

  const images = {
    read: (owner: string, id: string) => {
      copies.push(`${owner}/${id}`);

      return Promise.resolve({ failure: "unanswered" as const });
    },
  };

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(
      withQueryClient(
        createElement(InboxPictures, {
          itemId: ITEM_ID,
          control: images,
          children: createElement(PageAskContext, {
            agentId: MANAGER_ID,
            itemId: ITEM_ID,
            message: ASKED,
            said: SAID,
            images,
          }),
        }),
      ),
    );
  });
  await settle();

  expect(container.textContent).toContain(WORDS);
  expect(container.querySelector('[data-state="ready"]')).not.toBeNull();
  expect(container.querySelector('[data-state="failed"]')).toBeNull();
  expect(pictures).toEqual([
    expect.objectContaining({ agentId: MANAGER_ID, pictureId: PICTURE_ID }),
  ]);
  expect(copies).toEqual([]);
});

test("a Manager's message keeps each line it wrote on a line of its own, bullets written as • included", async () => {
  handState({});
  const text = "**Needs approval:**\n• **Connecting the bot.** Installs it.\n• Reactions";
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(
      withQueryClient(
        createElement(PageAskContext, {
          agentId: MANAGER_ID,
          itemId: ITEM_ID,
          message: { ...ASKED, text, files: [] },
          said: { ...SAID, text, attachments: [] },
          images: { read: () => Promise.resolve({ failure: "unanswered" as const }) },
        }),
      ),
    );
  });
  await settle();

  expect(container.querySelector("p")?.querySelectorAll("br")).toHaveLength(2);
});
