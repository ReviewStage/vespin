// @vitest-environment jsdom

import assert from "node:assert/strict";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { HeldItemMessage } from "./feed-message.js";
import { AskControls, FoldedAsk, ThreadAnswer } from "./inbox-ask-controls.js";
import { OpenLinkProvider } from "./use-open-link.js";

const ASK_ID = "5d0c8e1a-6b2f-4c3d-9e4f-0a1b2c3d4e5f";

const ITEM_ID = "a1b2c3d4-0000-4000-8000-000000000001";

const AGENT_ID = "7d0c6f4e-1f43-4b8e-9a51-2f8a0c9d3e11";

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
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(
            OpenLinkProvider,
            { value: () => {} },
            createElement(ThreadAnswer, {
              thread,
              answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED },
            }),
          ),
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
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(
            OpenLinkProvider,
            { value: () => {} },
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

const TODO = {
  type: INBOX_ASK.DO,
  steps: ["Add the TXT record", "Add the CNAME record", "Verify the domain"],
} as const;

function HeldTodo(): React.JSX.Element {
  const [draft, setDraft] = useState<InboxDraft>(EMPTY_INBOX_DRAFT);

  return createElement(AskControls, {
    ask: TODO,
    title: undefined,
    numbered: false,
    doors: {
      draft,
      disabled: false,
      onDraft: setDraft,
      text: {
        self: undefined,
        agent: undefined,
        skills: undefined,
        keywords: [],
        onEnter: () => {},
      },
    },
  });
}

test("a to-do's Select all ticks every step, reads mixed when some are ticked, clears them all, and counts what is done, which ticks them too", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(OpenLinkProvider, { value: () => {} }, createElement(HeldTodo)),
        }),
      ),
    ),
  );

  const boxes = () => [...page.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const states = () => boxes().map((box) => box.getAttribute("aria-checked"));

  expect(page.textContent).not.toContain("Mark done");
  expect(page.textContent).not.toContain("Couldn't do it");
  expect(states()).toEqual(["false", "false", "false", "false"]);
  expect(page.textContent).toContain("0 of 3 done");

  await act(async () => boxes()[2]?.click());
  expect(states()).toEqual(["mixed", "false", "true", "false"]);
  expect(page.textContent).toContain("1 of 3 done");

  await act(async () => boxes()[0]?.click());
  expect(states()).toEqual(["true", "true", "true", "true"]);
  expect(page.textContent).toContain("3 of 3 done");

  await act(async () => boxes()[0]?.click());
  expect(states()).toEqual(["false", "false", "false", "false"]);

  const tally = (words: string) =>
    [...page.querySelectorAll<HTMLElement>("span")].find((span) => span.textContent === words);

  await act(async () => tally("0 of 3 done")?.click());
  expect(states()).toEqual(["true", "true", "true", "true"]);

  await act(async () => tally("3 of 3 done")?.click());
  expect(states()).toEqual(["false", "false", "false", "false"]);
  act(() => root.unmount());
  page.remove();
});

test("an answered to-do folds its steps behind a ticked tally above the member's words", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  const thread: readonly InboxMessage[] = [
    {
      id: ASK_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Rotate the webhook secret.",
      ask: {
        type: INBOX_ASK.DO,
        steps: ["Open the dashboard", "Rotate the secret", "Reply here"],
        status: INBOX_ASK_STATUS.ANSWERED,
      },
      createdAt: 1,
    },
  ];

  const reply: InboxMessage = {
    id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    text: "Which account did I install it with?",
    answers: { ask: ASK_ID, reply: INBOX_REPLY.NOT_DONE, steps: [0, 2] },
    createdAt: 2,
  };

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(
            OpenLinkProvider,
            { value: () => {} },
            createElement(HeldItemMessage, {
              item: {
                id: ITEM_ID,
                agentId: AGENT_ID,
                key: "rotate-secret",
                revision: 2,
                version: INBOX_WIRE_VERSION,
                title: "Rotate the webhook secret",
                needsReply: false,
                status: INBOX_STATUS.ANSWERED,
                postedAt: 1,
                updatedAt: 2,
                thread: [...thread, reply],
              },
              message: reply,
              marks: undefined,
              agent: {
                subject: undefined,
                name: "Webhook agent",
                face: undefined,
                models: undefined,
                onOpen: () => undefined,
              },
              images: { read: () => Promise.reject(new Error("no pictures here")) },
              onView: undefined,
              onMarkUnread: () => undefined,
            }),
          ),
        }),
      ),
    ),
  );

  const fold = page.querySelector("summary");
  expect(fold?.textContent).toBe("2/3 done");
  expect(page.textContent).toMatch(/2\/3 done.*Which account did I install it with\?/);
  expect(page.textContent).not.toContain("Ticked");
  expect(page.textContent).not.toContain("Rotate the secret");

  await act(async () => fold?.click());

  expect(page.textContent).toContain("Rotate the secret");
  act(() => root.unmount());
  page.remove();
});

test("an answered ask says what was picked and folds its options behind that line", async () => {
  const page = document.createElement("div");
  const root = createRoot(page);

  const thread: readonly InboxMessage[] = [
    {
      id: ASK_ID,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Who can withdraw an invite?",
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "The sender" }, { label: "Any admin" }, { label: "Both" }],
        recommended: "Both",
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
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(
            OpenLinkProvider,
            { value: () => {} },
            createElement(ThreadAnswer, {
              thread,
              answers: { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Any admin"] },
            }),
          ),
        }),
      ),
    ),
  );

  const fold = page.querySelector("summary");
  expect(fold?.textContent).toBe("Any admin");
  expect(fold?.querySelector('[role="status"]')?.textContent).toBe("Any admin");
  expect(page.querySelector('[role="radio"]')).toBeNull();

  await act(async () => fold?.click());

  const rows = [...page.querySelectorAll<HTMLElement>('[role="radio"]')];

  assert.deepEqual(
    rows.map((row) => [
      row.dataset.value,
      row.getAttribute("aria-checked"),
      row.getAttribute("aria-disabled"),
    ]),
    [
      ["The sender", "false", "true"],
      ["Any admin", "true", "true"],
      ["Both", "false", "true"],
    ],
  );
  act(() => root.unmount());
});

const APPROVE = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Approve" }, { label: "Decline" }],
  recommended: "Approve",
} as const;

function HeldDecision(): React.JSX.Element {
  const [draft, setDraft] = useState<InboxDraft>(EMPTY_INBOX_DRAFT);

  return createElement(AskControls, {
    ask: APPROVE,
    title: undefined,
    numbered: false,
    doors: {
      draft,
      disabled: false,
      onDraft: setDraft,
      text: {
        self: undefined,
        agent: undefined,
        skills: undefined,
        keywords: [],
        onEnter: () => {},
      },
    },
  });
}

test("a two-answer decision starts unpicked, takes one answer at a time, and lets a second press clear it", async () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(
            OpenLinkProvider,
            { value: () => {} },
            createElement(HeldDecision),
          ),
        }),
      ),
    ),
  );

  const answers = () => [...page.querySelectorAll<HTMLElement>('[role="radio"]')];
  const states = () => answers().map((answer) => answer.getAttribute("aria-checked"));

  expect(states()).toEqual(["false", "false"]);

  await act(async () => answers()[0]?.click());
  expect(states()).toEqual(["true", "false"]);

  await act(async () => answers()[1]?.click());
  expect(states()).toEqual(["false", "true"]);

  await act(async () => answers()[1]?.click());
  expect(states()).toEqual(["false", "false"]);
  act(() => root.unmount());
  page.remove();
});
