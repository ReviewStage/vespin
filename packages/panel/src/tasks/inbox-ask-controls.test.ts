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
import { expect, test } from "vitest";
import { FoldedAsk, ThreadAnswer } from "./inbox-ask-controls.js";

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

test("an answer in the member's own words folds the unpicked ask behind a line that opens to it", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  const thread: readonly InboxMessage[] = [
    {
      id: ASK_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Merge #128 now, or wait for the audit log line?",
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.ANSWERED,
      },
      createdAt: 1,
    },
  ];

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ThreadAnswer, {
          thread,
          answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED },
        }),
      ),
    ),
  );

  const fold = page.querySelector("summary");
  assert.equal(fold?.textContent, "2 options, none picked");
  assert.equal(page.textContent?.includes("Merge now"), false);

  await act(async () => fold?.click());

  assert.equal(page.textContent?.includes("Merge now"), true);
  assert.equal(page.textContent?.includes("Wait"), true);
  act(() => root.unmount());
  page.remove();
});

test("FoldedAsk folds a resolved-without-answer ask behind one quiet line that opens to all options", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(FoldedAsk, {
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "Approve" }, { label: "Request changes" }],
            status: INBOX_ASK_STATUS.WITHDRAWN,
            withdrawnBy: "user-ada",
            withdrawnAt: 2_000,
          },
          title: "Merge #128",
        }),
      ),
    ),
  );

  const fold = page.querySelector("summary");
  expect(fold?.textContent).toBe("2 options, none picked");
  expect(page.textContent?.includes("Approve")).toBe(false);

  await act(async () => fold?.click());

  expect(page.textContent?.includes("Approve")).toBe(true);
  expect(page.textContent?.includes("Request changes")).toBe(true);
  act(() => root.unmount());
  page.remove();
});
