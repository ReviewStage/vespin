// @vitest-environment jsdom

/**
 * desktop-inbox-feed.test.ts -- the window's Inbox as one feed (`EXPERIMENT.INBOX_FEED`): a Manager's chat thread and a task's Inbox thread listed by their latest activity, in an order that holds while the Inbox stands.
 */

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { EXPERIMENT } from "@repo/settings";
import { experimentsOn } from "@repo/settings/testing";
import { act } from "react";
import { beforeAll, beforeEach, test } from "vitest";
import { handState, readExperiments } from "../testing/app-state.js";
import { BILLING, mount, READER, settle, THRESHOLD, world } from "../testing/desktop-inbox.js";

const FEED_ON = experimentsOn(EXPERIMENT.INBOX_FEED);

beforeAll(() => readExperiments(FEED_ON));

beforeEach(() => handState(FEED_ON));

const MANAGER_ID = "4e5f6a7b-0000-4000-8000-000000000001";
const ROOT = "0a1b2c3d";

function chatMessage(id: string, threadRoot: string | null, at: number): ManagerThreadMessage {
  return {
    agentId: MANAGER_ID,
    id,
    seq: at,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "The release is ready to cut.",
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: at,
    editedAt: null,
    reactions: [],
  };
}

/** The Manager's one thread the reader is in, last active at 5s, after the task's item. */
const THREAD: ManagerThreadView = {
  agentId: MANAGER_ID,
  rootId: ROOT,
  rootSeq: 7,
  latestSeq: 9,
  replyCount: 1,
  managerTitle: "Release manager",
  managerFace: null,
  lastActivityAt: 5_000,
  unread: false,
  readThrough: 5_000,
  markedUnread: false,
  remindAt: null,
  remindThrough: null,
  root: chatMessage(ROOT, null, 4_000),
  replies: [chatMessage("1a2b3c4d", ROOT, 5_000)],
};

/** The places the feed's cards name, first to last. */
function cardPlaces(page: HTMLElement): string[] {
  return [...page.querySelectorAll(".ui-feed-card-place")].map((place) => place.textContent ?? "");
}

test("lists a Manager's thread and a task's thread by latest activity, and keeps a card read in place where it stood until the Inbox is opened again", async () => {
  // Note that the task's thread was last active at 3s, before the Manager's at 5s.
  world.inboxes = new Map([[BILLING.id, [{ ...THRESHOLD, unread: true }]]]);
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );

  await settle();
  assert.deepEqual(cardPlaces(page), ["Release manager", BILLING.name]);

  // The reader reads the task's thread in place, and its agent writes on it after, the newest activity of all.
  const markRead = page.querySelector<HTMLButtonElement>('button[aria-label="Mark as read"]');
  assert.ok(markRead);
  act(() => markRead.click());

  const written = { ...THRESHOLD, updatedAt: 9_000 };
  world.inboxes = new Map([[BILLING.id, [written]]]);
  act(() => world.deliverFeed({ rows: { [INBOX_SCOPE_KIND.TASK]: { [BILLING.id]: [written] } } }));

  await settle();
  assert.deepEqual(world.readMarks, [`read:${THRESHOLD.id}`]);
  assert.deepEqual(cardPlaces(page), ["Release manager", BILLING.name]);

  // Opened again, the feed stands newest first.
  act(() => world.setInboxOpen(false));
  await settle();
  act(() => world.setInboxOpen(true));
  await settle();
  assert.deepEqual(cardPlaces(page), [BILLING.name, "Release manager"]);
});
