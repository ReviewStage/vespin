// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";
import { ThreadAnswer } from "./inbox-ask-controls.js";

const ASK_ID = "5d0c8e1a-6b2f-4c3d-9e4f-0a1b2c3d4e5f";

const THREAD: readonly InboxMessage[] = [
  {
    id: ASK_ID,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: "Where should replies to an invite go?",
    ask: {
      type: INBOX_ASK.ANSWER,
      fields: [{ type: INBOX_FIELD.TEXT, label: "Reply-to address" }],
      status: INBOX_ASK_STATUS.ANSWERED,
    },
    createdAt: 1,
  },
];

test("an answered field shows an email address as its words, not as a link", async () => {
  const page = document.createElement("div");
  const root = createRoot(page);

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ThreadAnswer, {
          thread: THREAD,
          answers: {
            ask: ASK_ID,
            reply: INBOX_REPLY.ANSWERED,
            values: [{ label: "Reply-to address", value: "invites@acme.dev" }],
          },
        }),
      ),
    ),
  );

  const field = page.querySelector('[role="textbox"]');
  assert.equal(field?.textContent, "invites@acme.dev");
  assert.equal(field?.querySelector("a"), null);
  act(() => root.unmount());
});
