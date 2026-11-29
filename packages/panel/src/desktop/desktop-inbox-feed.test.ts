// @vitest-environment jsdom

/**
 * desktop-inbox-feed.test.ts -- the window's Inbox as one feed (`EXPERIMENT.INBOX_FEED`): a Manager's chat thread and a task's Inbox thread listed by their latest activity, in an order that holds while the Inbox stands, and a long feed drawn a page at a time, a box only in the cards near the screen.
 */

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { EXPERIMENT } from "@repo/settings";
import { experimentsOn } from "@repo/settings/testing";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { SHELL_ROOM } from "../shell-room.js";
import { handState, readExperiments } from "../testing/app-state.js";
import { composerEditor, pressInComposer, typeInComposer } from "../testing/composer.js";
import {
  BILLING,
  gatedAnswers,
  item,
  mount,
  noticeOf,
  READER,
  settle,
  THRESHOLD,
  world,
} from "../testing/desktop-inbox.js";

const FEED_ON = experimentsOn(EXPERIMENT.INBOX_FEED);

beforeAll(() => readExperiments(FEED_ON));

beforeEach(() => handState(FEED_ON));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

/** What an intersection observer is told of an element, as far as the feed reads it. */
type Seen = (entries: readonly Partial<IntersectionObserverEntry>[]) => void;

/** Every element an intersection observer watches, with its callback, as the window would report one coming near. */
const watched = new Map<Element, Seen>();

/** An intersection observer that reports nothing of its own, since the layout below stands still, until `comeNear` says an element came near. */
class StandInIntersectionObserver {
  readonly #seen: Seen;
  constructor(seen: Seen) {
    this.#seen = seen;
  }
  observe(target: Element): void {
    watched.set(target, this.#seen);
  }
  disconnect(): void {
    for (const [target, seen] of watched) if (seen === this.#seen) watched.delete(target);
  }
}

/** Reports `element` near the screen, as the window does once the reader scrolls to it. */
function comeNear(element: Element): void {
  const seen = watched.get(element);
  assert.ok(seen, "the element is watched");
  act(() => seen([{ isIntersecting: true, boundingClientRect: new DOMRect() }]));
}

/** How tall each of the feed's cards stands, against jsdom's window, 768 tall: the first four stand within a screenful of it, the rest further down. */
const CARD_TALL = 400;

/** Where an element stands as the window lays the feed out: inside the `n`th card, `n` cards down; outside every card, at the top. */
function laidOut(this: Element): DOMRect {
  const card = this.closest("[data-feed-key]");
  const at = card === null ? 0 : [...document.querySelectorAll("[data-feed-key]")].indexOf(card);

  return new DOMRect(0, at * CARD_TALL, 800, CARD_TALL);
}

/** The feed's cards as drawn, first to last. */
function cardsOf(page: HTMLElement): HTMLElement[] {
  return [...page.querySelectorAll<HTMLElement>("[data-feed-key]")];
}

/** Whether a card holds its box, which offers Send. */
function boxed(card: HTMLElement | undefined): boolean {
  return card !== undefined && card.querySelector('button[aria-label="Send"]') !== null;
}

/** `count` unread threads on the Billing task, newest first. */
function longFeed(count: number): InboxItem[] {
  return Array.from({ length: count }, (_, n) => ({
    ...item(`a1b2c3d4-0000-4000-8000-${String(n).padStart(12, "0")}`, `Thread ${n}`, 9_000 - n),
    unread: true,
  }));
}

test("a long feed draws its first cards and a box only in those near the screen, counts every card unread, and draws more as the last drawn comes near", async () => {
  vi.stubGlobal("IntersectionObserver", StandInIntersectionObserver);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(laidOut);
  const held = 30;
  world.inboxes = new Map([[BILLING.id, longFeed(held)]]);
  const { page } = mount({ drawnWhileOpen: true });
  await settle();

  const first = cardsOf(page);
  assert.ok(first.length < held, `${first.length} of ${held} cards are drawn`);
  assert.equal(boxed(first[0]), true, "the card on screen holds its box");
  assert.equal(boxed(first.at(-1)), false, "a card far down the feed holds none");

  const unreads = [...page.querySelectorAll("button")].find((button) =>
    (button.textContent ?? "").startsWith("Unreads"),
  );

  assert.equal(unreads?.textContent, `Unreads${held}`, "Unreads counts every card, drawn or not");

  const last = first.at(-1);
  assert.ok(last);
  comeNear(last);
  await settle();
  assert.ok(cardsOf(page).length > first.length, "the next cards are drawn");
});

test("a link to a card far down the feed draws the cards down to it, and the next as the last drawn comes near", async () => {
  vi.stubGlobal("IntersectionObserver", StandInIntersectionObserver);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(laidOut);
  // Note that the card asked for stands past the second page, so the cards drawn down to it reach past the pages counted; drawing some forty cards takes jsdom over a second.
  const threads = longFeed(45);
  const asked = threads[40];
  assert.ok(asked);

  world.inboxes = new Map([[BILLING.id, threads]]);

  const { page } = mount({
    drawnWhileOpen: true,
    chosen: { taskId: BILLING.id, itemId: asked.id },
  });

  await settle();

  const first = cardsOf(page);
  assert.equal(
    first.at(-1)?.dataset.feedKey,
    asked.id,
    "the cards are drawn down to the one asked for",
  );

  const last = first.at(-1);
  assert.ok(last);
  comeNear(last);
  await settle();
  assert.ok(cardsOf(page).length > first.length, "the cards past it are drawn");
});

/** Presses the button named `label` in `within`. */
function press(within: ParentNode, label: string): void {
  const button =
    within.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    [...within.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.textContent?.trim().startsWith(label) === true,
    ) ??
    assert.fail(`a button named ${label}`);

  act(() => button.click());
}

/** Sends the words given from the reply box in `within`, once its editor stands. */
async function reply(within: HTMLElement, words: string): Promise<void> {
  await vi.waitFor(() => composerEditor(within));
  typeInComposer(within, words);
  composerEditor(within).focus();
  pressInComposer(within, "Enter");
}

test("replies from a thread opened beside the feed and from its card go as one queue, though Unreads hides the card and the tab closes while they are on their way: each waits on the one before, and none goes once the first does not", async () => {
  world.inboxes = new Map([[BILLING.id, [noticeOf(THRESHOLD)]]]);
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
  await settle();
  const { sent, answer } = gatedAnswers();

  // The thread opens beside the feed, read; Unreads then leaves its card out while its tab stands.
  press(page.querySelector("[data-feed-key]") ?? assert.fail("the card"), "View thread");
  await settle();
  press(page, "Unreads");
  await settle();
  assert.equal(
    page.querySelectorAll("[data-feed-key]").length,
    0,
    "Unreads leaves the read card out",
  );

  const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
  await reply(tab, "First");
  await settle();
  assert.equal(sent.length, 1);

  press(page, "Unreads");
  await settle();
  const card = page.querySelector<HTMLElement>("[data-feed-key]") ?? assert.fail("the card again");
  await reply(card, "Second");
  await settle();
  assert.equal(sent.length, 1, "the card's reply waits behind the tab's");

  // With both replies still on their way, the card leaves and the tab closes, so nothing draws the thread; the card come back still writes behind them.
  press(page, "Unreads");
  press(page, "Close Thread");
  await settle();
  assert.equal(page.querySelector("[data-feed-key]"), null);
  assert.equal(page.querySelector(".side-panel-content"), null);
  press(page, "Unreads");
  await settle();
  const again = page.querySelector<HTMLElement>("[data-feed-key]") ?? assert.fail("the card back");
  await reply(again, "Third");
  await settle();
  assert.equal(sent.length, 1, "the reply from the card come back waits behind the first too");

  await act(async () => answer({ failure: AGENT_CALL_FAILURE.UNANSWERED }));
  await settle();
  assert.deepEqual(
    sent.map((each) => each.text),
    ["First"],
    "a reply behind one that did not go goes nowhere",
  );
  assert.deepEqual(undeliveredIn(again), ["First", "Second", "Third"]);
});

/** The words of each reply in `within` marked Not delivered over its box, in the order they stand. */
function undeliveredIn(within: HTMLElement): (string | null)[] {
  return [...within.querySelectorAll<HTMLElement>('button[aria-label="Not delivered"]')].map(
    (mark) => mark.parentElement?.textContent?.replace("Not delivered", "") ?? null,
  );
}
