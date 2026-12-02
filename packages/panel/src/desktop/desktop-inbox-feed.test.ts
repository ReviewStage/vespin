// @vitest-environment jsdom

/**
 * desktop-inbox-feed.test.ts -- the window's Inbox as one feed (`EXPERIMENT.INBOX_FEED`): a Manager's chat thread and a task's Inbox thread listed by their latest activity, in an order that holds while the Inbox stands, the sidebar counting the very cards marked as needing the reader, and a long feed drawn a page at a time, a box only in the cards near the screen.
 */

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { experimentsOn } from "@repo/settings/testing";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { appBridge } from "../app-bridge.js";
import { runAppCommand } from "../app-commands.js";
import { SHELL_ROOM } from "../shell-room.js";
import { type AnyAct, fakeActs, fakeActsAnswer } from "../testing/app-bridge.js";
import { handState, readExperiments } from "../testing/app-state.js";
import {
  composerEditor,
  composerWords,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import {
  AGENT,
  answeredBy,
  answerSend,
  attachedNames,
  BILLING,
  checkedOptions,
  EXPIRY,
  FEED_LIST_KEY,
  gatedAnswers,
  INVITES,
  item,
  mount,
  noticeOf,
  openOptions,
  pressKey,
  pushAgain,
  READER,
  repliedOn,
  SHARED_MEMBERS,
  SHARED_WORKSPACE,
  settle,
  sidebarInboxCount,
  TEAMMATE,
  THRESHOLD,
  takenCloses,
  threadMessage,
  world,
} from "../testing/desktop-inbox.js";

const FEED_ON = experimentsOn(EXPERIMENT.INBOX_FEED);

beforeAll(() => readExperiments(FEED_ON));

beforeEach(() => handState(FEED_ON));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DIGEST_ID = "a1b2c3d4-0000-4000-8000-0000000000a1";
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
  askedEarlier: [],
};

/** The places the feed's cards name, first to last. */
function cardPlaces(page: HTMLElement): string[] {
  return [...page.querySelectorAll(".ui-feed-card-place")].map((place) => place.textContent ?? "");
}

test("the sidebar's Inbox counts the cards that need the reader, an ask waiting on them and a mention of them, each marked so, and no update, read or unread", async () => {
  // Note that each agent was started by the reader, so its threads wait on them; the updates, one unread and one read, ask nothing.
  world.inboxes = new Map([
    [BILLING.id, [{ ...THRESHOLD, startedBy: READER }]],
    [
      INVITES.id,
      [
        { ...noticeOf(EXPIRY), unread: true, startedBy: READER },
        { ...noticeOf(item(DIGEST_ID, "Usage digest sent", 3_500)), startedBy: READER },
      ],
    ],
  ]);

  const mention = {
    ...chatMessage("1a2b3c4d", ROOT, 5_000),
    text: `[@${READER.name}](https://vespin.dev/stage/person/${READER.userId}) can you check the notes?`,
  };

  const mentioned: ManagerThreadView = {
    ...THREAD,
    unread: true,
    readThrough: 4_500,
    replies: [mention],
  };

  const { page } = mount({ drawnWhileOpen: true, withSidebar: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [mentioned] } } },
    }),
  );

  await settle();

  const marked = [...page.querySelectorAll(".ui-feed-card-place .ui-meta-reason")].map(
    (each) => each.textContent,
  );

  assert.deepEqual(marked.toSorted(), ["·Asked you", "·Mentioned you"]);
  assert.equal(sidebarInboxCount(page), 2);
});

test("a fresh profile's feed opens on Needs you, says the reader is caught up where nothing needs them with a way on to the unread, and opens again on the list chosen", async () => {
  window.localStorage.removeItem(FEED_LIST_KEY);
  world.inboxes = new Map([
    [INVITES.id, [{ ...noticeOf(EXPIRY), unread: true, startedBy: READER }]],
  ]);
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [] } } },
    }),
  );

  await settle();

  assert.deepEqual(cardPlaces(page), [], "an unread update needs nothing of the reader");
  assert.match(page.textContent ?? "", /You're all caught up/);
  press(page, "Show unread (1)");
  await settle();
  assert.deepEqual(cardPlaces(page), [INVITES.name]);

  act(() => world.setInboxOpen(false));
  await settle();
  act(() => world.setInboxOpen(true));
  await settle();
  assert.deepEqual(cardPlaces(page), [INVITES.name], "the feed opens again on Unread");
});

test("lists a Manager's thread and a task's thread by latest activity, and keeps a card read in place where it stood until the Inbox is opened again", async () => {
  vi.stubGlobal("IntersectionObserver", StandInIntersectionObserver);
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

  // The reader views the task's thread for a second, which reads it in place, and its agent writes on it after, the newest activity of all.
  viewFor(cardNamed(page, BILLING.name));
  vi.useRealTimers();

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

/** Every element an intersection observer watches, with each callback watching it, as the window would report one coming near. */
const watched = new Map<Element, Set<Seen>>();

/** An intersection observer that reports nothing of its own, since the layout below stands still, until `comeNear` says an element came near. */
class StandInIntersectionObserver {
  readonly #seen: Seen;
  constructor(seen: Seen) {
    this.#seen = seen;
  }
  observe(target: Element): void {
    watched.set(target, new Set([...(watched.get(target) ?? []), this.#seen]));
  }
  unobserve(target: Element): void {
    watched.get(target)?.delete(this.#seen);
  }
  disconnect(): void {
    for (const seen of watched.values()) seen.delete(this.#seen);
  }
}

/** Tells each observer watching `element` it stands on screen, wholly, or off it. */
function report(element: Element, shown: boolean): void {
  const seen = watched.get(element);
  assert.ok(seen !== undefined && seen.size > 0, "the element is watched");

  const entry = {
    target: element,
    isIntersecting: shown,
    intersectionRatio: shown ? 1 : 0,
    boundingClientRect: new DOMRect(),
  };

  act(() => {
    for (const each of seen) each([entry]);
  });
}

/** Reports `element` near the screen, as the window does once the reader scrolls to it. */
function comeNear(element: Element): void {
  report(element, true);
}

/** The card whose place is `place`, whatever its head says after it ("Reminder"). */
function cardNamed(page: HTMLElement, place: string): HTMLElement {
  return (
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent?.startsWith(place) === true,
    ) ?? assert.fail(`the card of ${place}`)
  );
}

/** Brings `card` on screen in a focused window and holds it there a second and a bit, as a reader viewing it does; the clock stays the test's until `vi.useRealTimers`. */
function viewFor(card: Element): void {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  report(card, true);
  act(() => vi.advanceTimersByTime(1_200));
}

/** How tall each of the feed's cards stands, against jsdom's window, 768 tall: the first four stand within a screenful of it, the rest further down. */
const CARD_TALL = 400;

/** Where an element stands as the window lays the feed out: inside the `n`th card, `n` cards down; outside every card, at the top. */
function laidOut(this: Element): DOMRect {
  const card = this.closest("[data-place-key]");
  const at = card === null ? 0 : [...document.querySelectorAll("[data-place-key]")].indexOf(card);

  return new DOMRect(0, at * CARD_TALL, 800, CARD_TALL);
}

/** The feed's cards as drawn, first to last. */
function cardsOf(page: HTMLElement): HTMLElement[] {
  return [...page.querySelectorAll<HTMLElement>("[data-place-key]")];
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
    (button.textContent ?? "").startsWith("Unread"),
  );

  assert.equal(unreads?.textContent, `Unread${held}`, "Unread counts every card, drawn or not");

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
    first.at(-1)?.dataset.placeKey,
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

test("an answer from a thread opened beside the feed and a reply from its card go as one queue, though Unread hides the card and the tab closes while the answer is on its way: the reply waits on it, and goes nowhere once it does not", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
  await settle();
  const { sent, answer } = gatedAnswers();

  // The thread opens beside the feed, read; Unread then leaves its card out while its tab stands.
  press(page.querySelector("[data-place-key]") ?? assert.fail("the card"), CHAT_THREAD_WORDS.REPLY);
  await settle();
  press(page, "Unread");
  await settle();
  assert.equal(
    page.querySelectorAll("[data-place-key]").length,
    0,
    "Unread leaves the read card out",
  );

  // Note that an answer goes as a reply does but draws no line of its own while it goes.
  const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
  await vi.waitFor(() => assert.ok(openOptions(tab)[0]));
  act(() => openOptions(tab)[0]?.click());
  await reply(tab, "First");
  await settle();
  assert.equal(sent.length, 1);

  // With the answer still on its way, the tab closes, so nothing draws the thread; the card come back writes behind it.
  press(page, "Close Thread");
  await settle();
  assert.equal(page.querySelector(".side-panel-content"), null);
  press(page, "All");
  await settle();
  const card = page.querySelector<HTMLElement>("[data-place-key]") ?? assert.fail("the card back");
  await reply(card, "Second");
  await settle();
  assert.equal(sent.length, 1, "the card's reply waits behind the tab's answer");

  await act(async () => answer({ failure: AGENT_CALL_FAILURE.UNANSWERED }));
  await settle();
  assert.deepEqual(
    sent.map((each) => each.text),
    ["First"],
    "a reply behind an answer that did not go goes nowhere",
  );
  assert.ok(undeliveredIn(card).includes("Second"), "the reply stands Not delivered");
});

/** Each message of the threads in `within` as its row heads it and says it, first to last: who it is by, and its words. */
function messagesIn(within: HTMLElement): { by: string; words: string }[] {
  return [...within.querySelectorAll(".ui-channel-message")].map((row) => ({
    by: row.querySelector(".ui-channel-message-head")?.firstElementChild?.textContent ?? "",
    words: row.querySelector(".ui-channel-message-words")?.textContent ?? "",
  }));
}

test("a reply from a card stands at once as its thread's last message, under the reader's name as it does once it lands, and lands there once", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedWorkspace = SHARED_WORKSPACE;
  world.members = SHARED_MEMBERS;
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  const { sent, answer } = gatedAnswers();
  const card = page.querySelector<HTMLElement>("[data-place-key]") ?? assert.fail("the card");

  await reply(card, "Raise it to 90%");
  await settle();
  assert.deepEqual(
    messagesIn(card).at(-1),
    { by: READER.name, words: "Raise it to 90%" },
    "the reply on its way is the thread's last message, under the reader's name",
  );

  const asked = sent[0] ?? assert.fail("the reply is sent");
  await act(async () =>
    answer(repliedOn(THRESHOLD, "e1b2c3d4-0000-4000-8000-000000000031")(asked)),
  );
  await settle();
  assert.deepEqual(
    messagesIn(card).filter((message) => message.words === "Raise it to 90%"),
    [{ by: READER.name, words: "Raise it to 90%" }],
    "landed, it stands once, as it stood",
  );
});

/** The words of each reply in `within` marked Not delivered on its thread, in the order they stand. */
function undeliveredIn(within: HTMLElement): (string | null)[] {
  return [...within.querySelectorAll<HTMLElement>('button[aria-label="Not delivered"]')].map(
    (mark) =>
      mark.closest(".ui-channel-message")?.querySelector(".ui-channel-message-words")
        ?.textContent ?? null,
  );
}

/** A card of the feed whose box offers people at an @: a Manager's thread's, or a task's Inbox item's. */
const MENTION_CARDS = [
  { card: "a Manager thread's", place: "Release manager", threadRoot: ROOT },
  { card: "a task Inbox item's", place: BILLING.name, threadRoot: undefined },
] as const;

test.each(MENTION_CARDS)(
  "$card box in the feed offers the workspace's people at an @ though the card read nothing of its own, and a person chosen is sent as their page's link",
  async ({ place, threadRoot }) => {
    world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
    world.listedWorkspace = SHARED_WORKSPACE;
    world.members = SHARED_MEMBERS;
    world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
    const { page } = mount({ drawnWhileOpen: true });
    const asked: string[] = [];
    const sent: { text: string; threadRoot: string | null | undefined }[] = [];
    const previous = fakeActsAnswer();
    fakeActs({
      ...appBridge(),
      act: (request: AnyAct) => {
        asked.push(request.kind);

        if (request.kind === ACT_KIND.AGENTS_CHAT_SEND) {
          sent.push({ text: request.payload.text, threadRoot: request.payload.threadRoot });
        } else if (request.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
          sent.push({ text: request.payload.text, threadRoot: undefined });
        } else {
          return previous(request);
        }

        return Promise.withResolvers<never>().promise;
      },
    });

    act(() =>
      world.deliverParts({
        [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
      }),
    );
    await settle();

    const card =
      cardsOf(page).find(
        (each) => each.querySelector(".ui-feed-card-place")?.textContent === place,
      ) ?? assert.fail(`the card of ${place}`);

    await vi.waitFor(() => composerEditor(card));
    assert.equal(
      card.contains(document.activeElement),
      false,
      "the card's box took no caret as it mounted",
    );
    // Note that a task's description is read only once its @ list opens, so a feed of many cards reads none as it mounts.
    assert.deepEqual(
      asked.filter((kind) => kind === ACT_KIND.TASKS_REVISIONS),
      [],
      "the card read no description as it mounted",
    );
    typeInComposer(card, "Ask @charles");
    await vi.waitFor(() =>
      assert.ok(
        [...card.querySelectorAll('.mention-menu [aria-label="People"] [role="option"]')].some(
          (row) => row.textContent?.includes("Charles Pan"),
        ),
      ),
    );
    pressInComposer(card, "Enter");
    await settle();
    pressInComposer(card, "Enter");
    await settle();

    assert.deepEqual(sent, [
      { text: "Ask [@Charles Pan](https://vespin.dev/acme/person/user-teammate)", threadRoot },
    ]);
  },
);

/** The model chip of the fixture's agents, `AGENT`'s Opus 5.5 at high effort, by the name a reader hears for it. */
const MODEL_CHIP = "Opus 5.5 High";

/** The model chip's button in `within`, found by its role and name; none where the box offers no model. */
function modelChip(within: HTMLElement): HTMLButtonElement | undefined {
  return [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.getAttribute("aria-label") === MODEL_CHIP,
  );
}

test("a Manager thread card's box keeps the words typed in it as an ask lands on its thread, and offers no model chip either side of it", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  const task =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === BILLING.name,
    ) ?? assert.fail("the task's card");

  await vi.waitFor(() => composerEditor(card));
  await vi.waitFor(() => assert.ok(modelChip(task), "a task's box offers its agent's model"));
  assert.equal(modelChip(card), undefined, "the thread's box offers no model");
  typeInComposer(card, "Half a thought");
  await settle();

  // The Manager asks on the thread's root, which the thread's box then holds.
  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000001", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  act(() => pushAgain());
  await settle();

  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the Inbox's box"));
  assert.equal(modelChip(card), undefined, "the ask's box offers no model");
  assert.equal(composerWords(card), "Half a thought");
});

test("a Manager thread opened beside the feed stands its ask's box whole, options over its field, after the thread's last message in its log with nothing docked under it, where Send with none picked takes the keyboard and the number keys pick", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];

  // The Manager asks on the thread's root, which waits on the reader.
  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000003", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
      [LIVE_READ.MANAGER_CHAT]: {
        [MANAGER_ID]: { rows: { messages: [...THREAD.replies, THREAD.root], sending: [] } },
      },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  press(card, CHAT_THREAD_WORDS.REPLY);
  await settle();
  const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
  await vi.waitFor(() => assert.ok(openOptions(tab)[0], "the ask's options"));
  const log = tab.querySelector('[role="log"]') ?? assert.fail("the thread's log");
  const box = log.querySelector("form.inbox-answer") ?? assert.fail("the ask's box in the log");
  assert.ok(
    openOptions(tab).every((option) => box.contains(option)),
    "the options stand in the box, scrolling with the thread",
  );
  const messages = [...log.querySelectorAll("[data-message-id]")];
  assert.ok(
    (messages.at(-1)?.compareDocumentPosition(box) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the box stands after the thread's last message",
  );
  assert.equal(
    tab.querySelector(".agent-tab-foot")?.childElementCount ?? 0,
    0,
    "nothing of the ask stays docked",
  );

  // Send with nothing picked takes the keyboard to the first option, where it stands in the log.
  act(() => answerSend(tab).click());
  await settle();
  assert.ok(document.activeElement === openOptions(tab)[0], "the first option takes the keyboard");

  pressKey("2", document.activeElement ?? document.body);
  await settle();
  assert.deepEqual(checkedOptions(tab), ["Retry once"]);
});

test.each([
  { left: false, held: "keeps it" },
  { left: true, held: "never takes it again once left" },
])(
  "an option of a Manager thread's ask that held the keyboard while the thread is read beside the feed $held as the ask moves into the read thread's log",
  async ({ left }) => {
    world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
    world.listedAgents = [
      AGENT,
      { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
    ];

    const asked = {
      ...item("b1c2d3e4-0000-4000-8000-000000000004", "Cut it now?", 6_000),
      agentId: MANAGER_ID,
      key: ROOT,
    };

    world.inboxes.set(MANAGER_ID, [asked]);
    world.tasklessInboxes.set(MANAGER_ID, [asked]);
    const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
    act(() =>
      world.deliverParts({
        [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
      }),
    );
    await settle();

    const card =
      cardsOf(page).find(
        (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
      ) ?? assert.fail("the Manager's thread's card");

    // While the chat is read, the ask's box stands in the tab's foot, where the reader takes its second option.
    press(card, CHAT_THREAD_WORDS.REPLY);
    await settle();
    const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
    await vi.waitFor(() => assert.ok(openOptions(tab)[1], "the ask's options"));
    const held = openOptions(tab)[1];
    act(() => held?.focus());

    // Note that a reader's Escape out of a control blurs it to nothing, as leaving it this way does.
    if (left) act(() => openOptions(tab)[1]?.blur());

    act(() =>
      world.deliverParts({
        [LIVE_READ.MANAGER_CHAT]: {
          [MANAGER_ID]: { rows: { messages: [...THREAD.replies, THREAD.root], sending: [] } },
        },
      }),
    );
    await settle();

    const log = tab.querySelector('[role="log"]') ?? assert.fail("the thread's log");
    const moved = openOptions(tab)[1] ?? assert.fail("the ask's second option");
    assert.ok(
      log.querySelector("form.inbox-answer")?.contains(moved) === true,
      "the ask's box moved into the log whole",
    );
    // Note that the box is moved, never drawn anew, so what it holds (a dictation running in its field among it) lives on.
    assert.ok(moved === held, "the box's controls are the ones drawn before the move");

    // Note that the box drawn before the log still offers Reply over words selected in the log that came after it.
    const said = log.querySelector(".ui-channel-message-words p")?.firstChild;
    assert.ok(said instanceof Text, "a message's words in the log");
    const range = document.createRange();
    range.setStart(said, 0);
    range.setEnd(said, 4);
    act(() => {
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      said.parentElement?.dispatchEvent(new Event("pointerup", { bubbles: true }));
    });
    await settle();
    assert.ok(
      [...document.querySelectorAll(".reply-to-selection button")].some(
        (each) => each.textContent === "Reply",
      ),
      "Reply stands over the selection",
    );
    assert.ok(
      (document.activeElement === moved) === !left,
      "the option holds the keyboard as it did",
    );
  },
);

test("words that answer nothing, sent from a Manager thread card while its ask waits, go as the chat's own message in that thread, never over the box as a reply to the ask's item, the ask still waiting", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];

  // The Manager asks on the thread's root, which the card's box holds.
  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000002", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  const { page } = mount({ drawnWhileOpen: true });
  const sent: { kind: string; text: string; threadRoot?: string | null | undefined }[] = [];
  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct) => {
      if (request.kind === ACT_KIND.AGENTS_CHAT_SEND) {
        const { text, threadRoot } = request.payload;
        sent.push({ kind: request.kind, text, threadRoot });
      } else if (request.kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
        sent.push({ kind: request.kind, text: request.payload.text });
      } else {
        return previous(request);
      }

      return Promise.withResolvers<never>().promise;
    },
  });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the ask's box"));
  await reply(card, "Hold on, checking the changelog first.");
  await settle();

  assert.deepEqual(sent, [
    {
      kind: ACT_KIND.AGENTS_CHAT_SEND,
      text: "Hold on, checking the changelog first.",
      threadRoot: ROOT,
    },
  ]);
  assert.deepEqual(
    [...card.querySelectorAll(".ui-channel-message-words")].flatMap((words) =>
      words.textContent?.includes("Hold on") === true ? [words.textContent] : [],
    ),
    [],
    "no reply to the ask's item stands over the box",
  );
  assert.ok(card.querySelector("form.inbox-answer"), "the ask still waits in the box");
});

test("a Manager's Inbox item that stands on no chat message draws its card's box with no model chip, as its thread's box does", async () => {
  // The Manager's older ask, posted to the Inbox rather than on a message of its chat.
  const posted = {
    ...item("b1c2d3e4-0000-4000-8000-000000000003", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
  };

  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  world.inboxes.set(MANAGER_ID, [posted]);
  world.tasklessInboxes.set(MANAGER_ID, [posted]);
  act(() => pushAgain());
  await settle();

  const card = await vi.waitFor(
    () =>
      cardsOf(page).find(
        (each) => each.querySelector(".ui-feed-card-place")?.textContent === AGENT.title,
      ) ?? assert.fail("the Manager's item's card"),
  );

  const task =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === BILLING.name,
    ) ?? assert.fail("the task's card");

  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the Inbox's box"));
  await vi.waitFor(() => assert.ok(modelChip(task), "a task's box offers its agent's model"));
  assert.ok(modelChip(card) === undefined, "the Manager's box offers no model");
});

test("a plain reply on a Manager's ask written from another surface stands in the thread's card as its Inbox copy until its chat row, which names it, lands in its place", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];

  // The Manager asked on the thread's root, and the reader replied on the ask's Inbox thread elsewhere, words that answer nothing.
  const words = "Give me ten minutes on the notes.";
  const replyId = "c1d2e3f4-0000-4000-8000-000000000001";
  const base = item("b1c2d3e4-0000-4000-8000-000000000005", "Cut it now?", 6_000);

  const asked = {
    ...base,
    agentId: MANAGER_ID,
    key: ROOT,
    thread: [...(base.thread ?? []), threadMessage(replyId, { member: READER }, words, 6_000)],
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  const times = () => (card.textContent ?? "").split(words).length - 1;
  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the ask's box"));
  assert.equal(
    times(),
    1,
    "the reply stands as its Inbox copy while the threads read lacks its row",
  );

  // The threads read lands the chat row the service wrote beside it, which names its Inbox copy.
  const twin: ManagerThreadMessage = {
    ...chatMessage("6e7f8a9b", ROOT, 6_000),
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER.userId,
    authorName: READER.name,
    text: words,
    inboxMessageId: replyId,
  };

  const caughtUp: ManagerThreadView = {
    ...THREAD,
    latestSeq: 6_000,
    replyCount: 2,
    replies: [...THREAD.replies, twin],
  };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [caughtUp] } } },
    }),
  );
  await settle();
  assert.equal(times(), 1, "the chat row stands in its place, once");
});

test("an archived Manager's thread card keeps its box's field, its note saying so beside Unarchive", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER, archivedAt: 2_000 },
  ];
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  await vi.waitFor(() => composerEditor(card));
  const notes = [...card.querySelectorAll(".ui-composer-foot-note")];
  assert.deepEqual(
    notes.map((note) => note.querySelector("button")?.textContent),
    ["Unarchive"],
    "the box's one note offers Unarchive",
  );
  assert.ok(notes[0]?.textContent?.startsWith("This agent is archived."));

  // An ask landing on the thread swaps in the Inbox's box, which says the same before any send.
  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000002", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  act(() => pushAgain());
  await settle();
  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the Inbox's box"));
  assert.deepEqual(
    [...card.querySelectorAll(".ui-composer-foot-note")].map(
      (note) => note.querySelector("button")?.textContent,
    ),
    ["Unarchive"],
    "the ask's box offers Unarchive too",
  );
});

test("words selected in a Manager thread's card stand Reply over them, which quotes them into the card's box", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  await vi.waitFor(() => composerEditor(card));
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let text: Node | null = walker.nextNode();

  while (text !== null && !(text.textContent ?? "").includes("ready to cut")) {
    text = walker.nextNode();
  }

  assert.ok(text instanceof Text, "the Manager's words are drawn");
  const range = document.createRange();
  range.selectNodeContents(text);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  act(() => {
    text.parentElement?.dispatchEvent(new Event("pointerup", { bubbles: true }));
  });

  const reply =
    [...document.body.querySelectorAll<HTMLButtonElement>(".reply-to-selection button")].find(
      (each) => each.textContent === "Reply",
    ) ?? assert.fail("Reply stands over the Manager's words");

  act(() => reply.click());
  await settle();
  assert.equal(composerWords(card).trim(), "The release is ready to cut.", "the quote laid in");
});

test("an answer with a note, sent from a Manager thread card on an ask its earlier replies fold, stands as the card's last message under the reader's name, as it goes and once it lands", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];

  // The Manager asked on a reply that three later replies fold, which the card's box still holds.
  const asking = "1a2b3c4d";

  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000004", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: asking,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);

  const folded: ManagerThreadView = {
    ...THREAD,
    replyCount: 4,
    latestSeq: 12,
    lastActivityAt: 6_002,
    replies: ["2a2b3c4d", "3a2b3c4d", "4a2b3c4d"].map((id, n) => chatMessage(id, ROOT, 6_000 + n)),
    askedEarlier: [chatMessage(asking, ROOT, 5_000)],
  };

  const { page } = mount({ drawnWhileOpen: true });
  const { sent, answer } = gatedAnswers();

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [folded] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  await vi.waitFor(() => assert.ok(card.querySelector("form.inbox-answer"), "the ask's box"));
  act(() => openOptions(card)[0]?.click());
  await reply(card, "Why so much gap?");
  await settle();

  const last = () => messagesIn(card).at(-1) ?? assert.fail("the card's last message");
  assert.equal(last().by, READER.name, "the answer on its way is the reader's own message");
  assert.ok(last().words.includes("Why so much gap?"), "its note stands as the answer goes");

  await act(async () =>
    answer(repliedOn(asked, "e1b2c3d4-0000-4000-8000-000000000041")(sent[0] ?? assert.fail())),
  );
  await settle();
  assert.equal(last().by, READER.name, "landed, the answer is still the reader's own message");
  assert.ok(last().words.includes("Why so much gap?"), "its note stands once it lands");
});

/** Which read lands a reply's row first: the Manager's chat read, which lets its line on its way go, or the threads read the card draws from. */
const LANDS_FIRST = { CHAT: "chat", THREADS: "threads" } as const;

test.each([LANDS_FIRST.CHAT, LANDS_FIRST.THREADS])(
  "a reply sent from a Manager thread card stands in it once the whole way, whichever read lands its row first (%s)",
  async (first) => {
    world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
    world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
    const { page } = mount({ drawnWhileOpen: true });

    act(() =>
      world.deliverParts({
        [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
      }),
    );
    await settle();

    const card =
      cardsOf(page).find(
        (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
      ) ?? assert.fail("the Manager's thread's card");

    await vi.waitFor(() => composerEditor(card));
    const words = "Ship it once the notes are in.";
    const clientKey = "5d6e7f8a-0000-4000-8000-000000000001";
    const held = [THREAD.replies[0] ?? assert.fail("the thread's reply"), THREAD.root];
    const times = () => (card.textContent ?? "").split(words).length - 1;

    const landed: ManagerThreadMessage = {
      ...chatMessage("5d6e7f8a", ROOT, 6_000),
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: READER.userId,
      authorName: READER.name,
      text: words,
    };

    // The reply on its way, as the host holds it for the chat.
    act(() =>
      world.deliverParts({
        [LIVE_READ.MANAGER_CHAT]: {
          [MANAGER_ID]: {
            rows: {
              messages: held,
              sending: [
                { clientKey, text: words, sentAt: 6_000, sentBy: READER.userId, threadRoot: ROOT },
              ],
            },
          },
        },
      }),
    );
    await settle();
    assert.equal(times(), 1, "the reply stands as it goes");

    const caughtUp: ManagerThreadView = {
      ...THREAD,
      latestSeq: 6_000,
      replyCount: 2,
      replies: [...THREAD.replies, landed],
    };

    // The chat read lands its row, which lets the line on its way go.
    const chatLands = () =>
      act(() =>
        world.deliverParts({
          [LIVE_READ.MANAGER_CHAT]: {
            [MANAGER_ID]: { rows: { messages: [landed, ...held], sending: [] } },
          },
        }),
      );

    // The threads read the card draws from lands it.
    const threadsLand = () =>
      act(() =>
        world.deliverParts({
          [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [caughtUp] } } },
        }),
      );

    for (const lands of first === LANDS_FIRST.CHAT
      ? [chatLands, threadsLand]
      : [threadsLand, chatLands]) {
      lands();
      await settle();
      assert.equal(times(), 1, "the reply stands once as each read lands its row");
    }
  },
);

/** Presses the name `name` stands as in `within`, which hangs its card (`ActorRef`). */
function pressName(within: ParentNode, name: string): void {
  const ref =
    [...within.querySelectorAll<HTMLElement>("[data-actor-ref]")].find(
      (each) => each.textContent?.trim() === name,
    ) ?? assert.fail(`the name ${name}`);

  act(() => ref.click());
}

test("a Manager thread card names its Manager as the Inbox's thread names an agent, a press on its name opening the Manager", async () => {
  world.listedWorkspace = SHARED_WORKSPACE;
  world.members = SHARED_MEMBERS;
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page, asked } = mount({ drawnWhileOpen: true });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === THREAD.managerTitle,
    ) ?? assert.fail("the Manager's card");

  // Note that the Manager is named as the task list names it, its title, which hangs its card.
  pressName(card, AGENT.title ?? assert.fail("the Manager's title"));
  await settle();
  assert.deepEqual(asked.openedAgents, [MANAGER_ID]);
});

test("a card read by viewing it stays unread once it is marked unread on screen, until it leaves the screen and is viewed again", async () => {
  vi.stubGlobal("IntersectionObserver", StandInIntersectionObserver);
  world.inboxes = new Map([[BILLING.id, [{ ...THRESHOLD, unread: true }]]]);
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  const card = cardNamed(page, BILLING.name);

  viewFor(card);
  await settle();
  assert.deepEqual(world.readMarks, [`read:${THRESHOLD.id}`], "viewing the card reads it");

  // The thread is marked unread while its card stands on screen, nothing new written on it.
  const unread = { ...THRESHOLD, unread: true };
  world.inboxes = new Map([[BILLING.id, [unread]]]);
  act(() => world.deliverFeed({ rows: { [INBOX_SCOPE_KIND.TASK]: { [BILLING.id]: [unread] } } }));
  act(() => vi.advanceTimersByTime(3_000));
  await settle();
  assert.deepEqual(world.readMarks, [`read:${THRESHOLD.id}`], "it stays unread while it stands");

  // Scrolled away and back, it is read again.
  report(card, false);
  report(card, true);
  act(() => vi.advanceTimersByTime(1_200));
  vi.useRealTimers();
  await settle();
  assert.deepEqual(world.readMarks, [`read:${THRESHOLD.id}`, `read:${THRESHOLD.id}`]);
});

test("E closes nothing while the keyboard stands outside the feed, as on a focused sidebar row", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  const sent = takenCloses();
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  assert.equal(stoodOn(page), THRESHOLD.id);

  // A button outside the feed takes the keyboard, as a sidebar row would.
  const outside = document.body.appendChild(document.createElement("button"));
  outside.focus();
  act(() => runAppCommand(APP_COMMAND.RESOLVE));
  await settle();
  outside.remove();
  assert.deepEqual(sent.closes, [], "the feed's E stands aside");
});

test("a Manager thread's card whose reminder came due says when it was for, and viewing it reads the thread past it, which settles its reminder", async () => {
  vi.stubGlobal("IntersectionObserver", StandInIntersectionObserver);
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true });
  const marksSent: AnyAct[] = [];
  const previous = fakeActsAnswer();

  fakeActs({
    ...appBridge(),
    act: (request: AnyAct) => {
      if (request.kind === ACT_KIND.AGENTS_MARK_READ) marksSent.push(request);

      return previous(request);
    },
  });

  // The thread was read before its reminder, which has since come due.
  const reminded: ManagerThreadView = {
    ...THREAD,
    readThrough: THREAD.lastActivityAt,
    remindAt: THREAD.lastActivityAt + 1,
    remindThrough: THREAD.lastActivityAt,
  };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [reminded] } } },
    }),
  );
  await settle();

  const card = cardNamed(page, THREAD.managerTitle ?? assert.fail("the Manager's title"));

  assert.equal(
    card.querySelector(".ui-feed-card-place time")?.getAttribute("dateTime"),
    new Date(reminded.remindAt ?? assert.fail("the reminder's time")).toISOString(),
    "the card's head says when the reminder was for",
  );

  viewFor(card);
  vi.useRealTimers();
  await settle();

  assert.deepEqual(
    marksSent.map((sent) => sent.payload),
    [{ agentId: MANAGER_ID, readMark: READ_MARK.READ, thread: THREAD.rootId }],
    "viewing it moves the thread's mark",
  );
});

test("a Manager thread card's reply offers Remind me about this on its bar, whose time sets the thread's one reminder on that reply", async () => {
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true });
  const reminders: [string, string | undefined][] = [];
  const previous = fakeActsAnswer();

  fakeActs({
    ...appBridge(),
    act: (request: AnyAct) => {
      if (request.kind === ACT_KIND.AGENTS_REMIND_THREAD) {
        reminders.push([request.payload.thread, request.payload.messageId]);
      }

      return previous(request);
    },
  });

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  await settle();

  const card = cardNamed(page, THREAD.managerTitle ?? assert.fail("the Manager's title"));

  const reply =
    [...card.querySelectorAll(".ui-channel-message")].at(-1) ?? assert.fail("the reply");

  press(reply, REMIND_WORDS.ABOUT_THIS);
  await settle();

  const tomorrow =
    [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find(
      (each) => each.querySelector(".ui-menu-item-label")?.textContent === REMIND_WORDS.TOMORROW,
    ) ?? assert.fail("the bar's menu offers Tomorrow");

  act(() => tomorrow.click());
  await settle();

  assert.deepEqual(reminders, [[ROOT, "1a2b3c4d"]]);
});

/** The reader's mark on a thread as its card is first drawn: past its root, or none of the thread's own, as a thread read with its whole chat comes, which reads its replies alone unread. */
const FIRST_MARKS = [
  { mark: "past its root", readThrough: 4_500 },
  { mark: "none of its own", readThrough: null },
] as const;

test.each(FIRST_MARKS)(
  "a card's New, its thread's mark $mark, stays over the first reply someone else wrote while the feed stays open, though the reader's mark moves past it and a reply lands after",
  async ({ readThrough }) => {
    const reply = (id: string, at: number, text: string) => ({
      ...chatMessage(id, ROOT, at),
      text,
    });

    const first = reply("1a2b3c4d", 5_000, "Cut it at noon.");
    const { page } = mount({ drawnWhileOpen: true });

    /** Delivers the Manager's one thread as the threads read holds it. */
    const deliver = (thread: ManagerThreadView) =>
      act(() =>
        world.deliverParts({
          [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [thread] } } },
        }),
      );

    /** The words of each reply New stands over. */
    const newOver = () =>
      [...page.querySelectorAll(".ui-new-messages-rule")].map(
        (rule) => rule.parentElement?.querySelector(".ui-channel-message-words")?.textContent,
      );

    deliver({ ...THREAD, unread: true, readThrough, replies: [first] });
    await settle();
    assert.deepEqual(newOver(), ["Cut it at noon."]);

    // The reader's mark moves past the reply, as viewing the card reads it, and the Manager replies after.
    deliver({
      ...THREAD,
      unread: true,
      readThrough: 6_000,
      lastActivityAt: 7_000,
      latestSeq: 11,
      replyCount: 2,
      replies: [first, reply("2b3c4d5e", 7_000, "Cut.")],
    });
    await settle();

    assert.deepEqual(newOver(), ["Cut it at noon."]);
  },
);

test("a Manager thread card whose own reminder came due offers Remove reminder on its messages' right-click, which removes the thread's reminder and reads nothing", async () => {
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true });
  const sent: AnyAct[] = [];
  const previous = fakeActsAnswer();

  fakeActs({
    ...appBridge(),
    act: (request: AnyAct) => {
      if (
        request.kind === ACT_KIND.AGENTS_REMIND_THREAD ||
        request.kind === ACT_KIND.AGENTS_MARK_READ
      ) {
        sent.push(request);
      }

      return previous(request);
    },
  });

  // The reminder was set on the thread as a whole, so it stands on no message of it, and has since come due.
  const reminded: ManagerThreadView = {
    ...THREAD,
    remindAt: THREAD.lastActivityAt + 1,
    remindThrough: THREAD.lastActivityAt,
  };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [reminded] } } },
    }),
  );
  await settle();

  const card = cardNamed(page, THREAD.managerTitle ?? assert.fail("the Manager's title"));
  const root = card.querySelector(`[data-message-id="${ROOT}"]`) ?? assert.fail("the root");

  act(() => {
    root
      .querySelector(".ui-channel-message-words")
      ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });

  const remove =
    [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find(
      (each) => each.querySelector(".ui-menu-item-label")?.textContent === REMIND_WORDS.REMOVE,
    ) ?? assert.fail("the right-click offers Remove reminder");

  act(() => remove.click());
  await settle();

  assert.deepEqual(
    sent.map((request) => [request.kind, request.payload]),
    [[ACT_KIND.AGENTS_REMIND_THREAD, { agentId: MANAGER_ID, thread: ROOT, until: null }]],
  );
});

/** A notice's card's box as the reader leaves it before opening its thread, and whether opening acknowledges the notice. */
const NOTICE_OPENINGS = [
  { box: "left empty", words: "", acknowledged: true },
  { box: "holding a draft", words: "Half a thought", acknowledged: false },
] as const;

test.each(NOTICE_OPENINGS)(
  "opening a notice's thread from its card, its box $box, acknowledges it though viewing had read it: $acknowledged",
  async ({ words, acknowledged }) => {
    // Note that the reader's own notice was read by viewing its card, which acknowledges nothing.
    const notice = { ...noticeOf(EXPIRY), needsReply: false, unread: false, startedBy: READER };
    world.inboxes = new Map([[INVITES.id, [notice]]]);
    const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
    const nods: string[] = [];
    const previous = fakeActsAnswer();

    fakeActs({
      ...appBridge(),
      act: (request: AnyAct) => {
        if (request.kind === ACT_KIND.AGENTS_INBOX_ANSWER) nods.push(request.payload.itemId);

        return previous(request);
      },
    });

    await settle();
    const card = cardNamed(page, INVITES.name);

    if (words !== "") {
      await vi.waitFor(() => composerEditor(card));
      typeInComposer(card, words);
      await settle();
    }

    press(card, CHAT_THREAD_WORDS.REPLY);
    await settle();

    assert.deepEqual(nods, acknowledged ? [notice.id] : []);
  },
);

/** A log's rows in `within` as each reads: its writer's name, then whether it wears an answer's card picking "Retry once". */
function answerRows(within: Element): [string | undefined, boolean][] {
  return [...within.querySelectorAll<HTMLElement>(".ui-channel-message")].map((row) => [
    row.querySelector(".ui-channel-message-head .ui-one-line")?.textContent ?? undefined,
    row.textContent?.includes("Retry once") === true,
  ]);
}

test("a Manager thread, as its card and as its tab beside the feed, draws an answer given in the Inbox as the Inbox's thread does: its card heading the answering reply, laid by when it was written, and not under the ask", async () => {
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });

  // The Manager asked on the thread's root, and a teammate answered in the Inbox with no note, between the root and the Manager's reply.
  const answered = {
    ...answeredBy(
      item("b1c2d3e4-0000-4000-8000-000000000002", "Cut it now?", 4_500),
      TEAMMATE,
      "Retry once",
      "",
      4_500,
    ),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [answered]);
  world.tasklessInboxes.set(MANAGER_ID, [answered]);
  act(() => pushAgain());

  // The Manager replied before the answer and again after it, its two replies one run in the chat's own grouping.
  const before = chatMessage("0b1c2d3e", ROOT, 4_400);
  const asked = { ...THREAD, replyCount: 2, replies: [before, ...THREAD.replies] };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [asked] } } },
      [LIVE_READ.MANAGER_CHAT]: {
        // Note that the chat's read carries its messages newest first.
        [MANAGER_ID]: {
          rows: { messages: [...asked.replies].reverse().concat(asked.root), sending: [] },
        },
      },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === THREAD.managerTitle,
    ) ?? assert.fail("the Manager's thread's card");

  // Note that the Manager is named as the task list names it, its title.
  const manager = AGENT.title ?? assert.fail("the Manager's title");

  // Note that the Manager's reply after the answer stands under its own name, the answer having broken its run.
  const read = [
    [manager, false],
    [manager, false],
    [TEAMMATE.name, true],
    [manager, false],
  ];

  await vi.waitFor(() => assert.deepEqual(answerRows(card), read));

  // The thread opened beside the feed reads alike.
  const root = card.querySelector(".ui-channel-message") ?? assert.fail("the root");
  press(root, CHAT_THREAD_WORDS.REPLY);
  await settle();
  const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
  await vi.waitFor(() => assert.deepEqual(answerRows(tab), read));
});

test("a Manager thread opened beside the feed from its card stands New by the mark the card held as it was pressed, and drawn again from the strip's tab, once read, stands none", async () => {
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
  // The Manager's reply stands past the reader's mark of the thread.
  const unread = { ...THREAD, unread: true, readThrough: 4_500 };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [unread] } } },
      [LIVE_READ.MANAGER_CHAT]: {
        // Note that the chat's read carries its messages newest first.
        [MANAGER_ID]: {
          rows: { messages: [...unread.replies].reverse().concat(unread.root), sending: [] },
        },
      },
    }),
  );
  await settle();

  /** The card whose place names `title`. */
  const cardOf = (title: string | undefined) =>
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === title,
    ) ?? assert.fail(`the card of ${title}`);

  /** How many New rules the side panel's tab stands. */
  const tabNews = () =>
    page.querySelector(".side-panel-content")?.querySelectorAll(".ui-new-messages-rule").length;

  press(cardOf(THREAD.managerTitle ?? undefined), CHAT_THREAD_WORDS.REPLY);
  await settle();
  const opened = tabNews();

  // The press read the thread, and the task's thread opens beside it in a tab of its own.
  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: {
        [READER.userId]: { rows: { threads: [{ ...unread, unread: false, readThrough: 5_000 }] } },
      },
    }),
  );
  press(cardOf(BILLING.name), CHAT_THREAD_WORDS.REPLY);
  await settle();

  // The Manager's thread is drawn again from its tab in the strip.
  const [managerTab] = page.querySelectorAll<HTMLElement>("[role=tab]");
  act(() => managerTab?.click());
  await settle();

  assert.deepEqual([opened, tabNews()], [1, 0]);
});

test("a member's reply on a Manager thread card draws the picture its words name where its marker stands, as the chat and the Inbox's thread draw it, never the marker's words", async () => {
  world.listedAgents = [{ ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER }];
  const { page } = mount({ drawnWhileOpen: true });

  // A teammate replied on the thread with a picture their words name.
  const pictured: ManagerThreadMessage = {
    ...chatMessage("5a2b3c4d", ROOT, 6_000),
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: TEAMMATE.userId,
    authorName: TEAMMATE.name,
    text: "Still broken, see [Picture 1] here.",
    attachments: [{ id: "kept-picture-1", name: "Picture 1", mediaType: "image/png" }],
  };

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: {
        [READER.userId]: {
          rows: { threads: [{ ...THREAD, replyCount: 2, replies: [...THREAD.replies, pictured] }] },
        },
      },
    }),
  );
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === THREAD.managerTitle,
    ) ?? assert.fail("the Manager's thread's card");

  const row =
    [...card.querySelectorAll<HTMLElement>(".ui-channel-message")].find((each) =>
      each.textContent?.includes("Still broken"),
    ) ?? assert.fail("the teammate's reply");

  assert.equal(row.textContent?.includes("[Picture 1]"), false, "the marker's words are not drawn");
  assert.deepEqual(attachedNames(row), ["Picture 1"], "the picture stands once, where it is named");
});

test("an ask answered from a Manager thread card's box lets the box go to a plain Reply at once, as the answer goes and once it lands, as the Inbox's thread does", async () => {
  world.inboxes = new Map([[BILLING.id, [THRESHOLD]]]);
  world.listedAgents = [
    AGENT,
    { ...AGENT, id: MANAGER_ID, taskId: null, kind: AGENT_KIND.MANAGER },
  ];

  const asked = {
    ...item("b1c2d3e4-0000-4000-8000-000000000005", "Cut it now?", 6_000),
    agentId: MANAGER_ID,
    key: ROOT,
  };

  world.inboxes.set(MANAGER_ID, [asked]);
  world.tasklessInboxes.set(MANAGER_ID, [asked]);
  const { page } = mount({ drawnWhileOpen: true });
  const { sent, answer } = gatedAnswers();

  act(() =>
    world.deliverParts({
      [LIVE_READ.MANAGER_THREADS]: { [READER.userId]: { rows: { threads: [THREAD] } } },
    }),
  );
  act(() => pushAgain());
  await settle();

  const card =
    cardsOf(page).find(
      (each) => each.querySelector(".ui-feed-card-place")?.textContent === "Release manager",
    ) ?? assert.fail("the Manager's thread's card");

  await vi.waitFor(() => assert.ok(openOptions(card)[0], "the ask's options in the box"));
  act(() => openOptions(card)[0]?.click());
  await reply(card, "Go ahead.");
  await settle();
  assert.deepEqual(openOptions(card), [], "the box lets the ask go as the answer goes");

  await act(async () =>
    answer(repliedOn(asked, "e1b2c3d4-0000-4000-8000-000000000051")(sent[0] ?? assert.fail())),
  );
  await settle();
  assert.deepEqual(openOptions(card), [], "and holds no ask once the answer lands");
  await vi.waitFor(() => composerEditor(card));
});

/** The key of the card the keyboard stands on, none where it stands on none. */
function stoodOn(page: HTMLElement): string | undefined {
  return page.querySelector('[aria-current="true"]')?.closest<HTMLElement>("[data-place-key]")
    ?.dataset.placeKey;
}

test("J and K step between the cards, and E resolves the card stood on, closing its ask, and stands on the next", async () => {
  // Note that each card asks the reader something still open, Expiry's the later.
  world.inboxes = new Map([
    [BILLING.id, [THRESHOLD]],
    [INVITES.id, [EXPIRY]],
  ]);
  const sent = takenCloses();
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  const [first, second] = cardsOf(page).map((card) => card.dataset.placeKey);
  assert.deepEqual([first, second], [EXPIRY.id, THRESHOLD.id]);
  assert.equal(stoodOn(page), undefined, "the feed opens standing on no card");

  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  assert.equal(stoodOn(page), second);
  act(() => runAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM));
  assert.equal(stoodOn(page), first);

  act(() => runAppCommand(APP_COMMAND.RESOLVE));
  await settle();
  assert.deepEqual(
    sent.closes.map((close) => close.itemId),
    [first],
  );
  assert.equal(stoodOn(page), second, "E stands on the next card");
});

test("a number picks that option of the open ask on the card the keyboard stands on, and on no other card", async () => {
  world.inboxes = new Map([
    [BILLING.id, [THRESHOLD]],
    [INVITES.id, [EXPIRY]],
  ]);
  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  const [first, second] = cardsOf(page);
  assert.ok(first !== undefined && second !== undefined, "two cards");
  await vi.waitFor(() => assert.equal(openOptions(second).length, 2, "the second card's options"));

  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  assert.equal(stoodOn(page), second.dataset.placeKey);
  assert.deepEqual(
    openOptions(first).map((option) => option.getAttribute("aria-keyshortcuts")),
    [null, null],
    "a card the keyboard is not on wears no numbers",
  );

  pressKey("2");
  assert.deepEqual(checkedOptions(second), ["Retry once"]);
  assert.deepEqual(checkedOptions(first), [], "the other card's ask is left as it stands");
});

test("a number picks the option of a thread opened beside the feed, whose column holds the keys, and never the card the keyboard stands on", async () => {
  world.inboxes = new Map([
    [BILLING.id, [THRESHOLD]],
    [INVITES.id, [EXPIRY]],
  ]);
  const { page } = mount({ drawnWhileOpen: true, room: SHELL_ROOM.WIDE });
  await settle();
  const [first, second] = cardsOf(page);
  assert.ok(first !== undefined && second !== undefined, "two cards");
  act(() => runAppCommand(APP_COMMAND.NEXT_INBOX_ITEM));
  assert.equal(stoodOn(page), first.dataset.placeKey);

  // The other card's thread opens beside the feed, which hands the panel the keys.
  press(second, CHAT_THREAD_WORDS.REPLY);
  await settle();
  const tab = page.querySelector<HTMLElement>(".side-panel-content") ?? assert.fail("the tab");
  await vi.waitFor(() => assert.equal(openOptions(tab).length, 2, "the thread's options"));
  assert.deepEqual(
    openOptions(first).map((option) => option.getAttribute("aria-keyshortcuts")),
    [null, null],
    "the card the keyboard stands on wears no numbers while the panel holds the keys",
  );

  pressKey("2");
  assert.deepEqual(checkedOptions(tab), ["Retry once"]);
  assert.deepEqual(checkedOptions(first), [], "the card's ask is left as it stands");

  // K steps the feed again, which hands its column the keys back, so a number picks on the card it stands on.
  act(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  act(() => runAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM));
  assert.equal(stoodOn(page), first.dataset.placeKey);
  pressKey("1");
  assert.deepEqual(checkedOptions(first), ["Retry 3 times over an hour"]);
  assert.deepEqual(checkedOptions(tab), ["Retry once"], "the thread's ask is left as it stands");
});

test("⌘F finds in the feed, its bar under the Inbox's head, and counts a match in a reply its card folds", async () => {
  // jsdom paints no highlights and lays nothing out; the find's are kept as a browser keeps them.
  vi.stubGlobal("CSS", { highlights: new Map() });
  vi.stubGlobal("Highlight", Set);
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect());

  // The first of five replies is one of the earlier the card folds, under its three latest.
  const replies = ["Quokka sighted", "two", "three", "four", "five"].map((words, at) =>
    threadMessage(`f1a2b3c4-0000-4000-8000-00000000005${at}`, "agent", words, 4_000 + at),
  );

  world.inboxes = new Map([
    [BILLING.id, [{ ...THRESHOLD, thread: [...(THRESHOLD.thread ?? []), ...replies] }]],
  ]);

  const { page } = mount({ drawnWhileOpen: true });
  await settle();
  assert.equal(page.textContent?.includes("Quokka"), false, "the card folds its earliest reply");

  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.FIND), "⌘F is offered on the feed");
  });

  const field =
    page.querySelector<HTMLInputElement>('.page-find > .find-bar input[aria-label="Find"]') ??
    assert.fail("the find bar stands over the feed");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "Quokka",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

  await settle();
  assert.equal(
    page.querySelector('[role="search"][aria-label="Find"] .ui-search-field-tally')?.textContent,
    "1 of 1",
  );

  // Closed while the stand-in highlights stand, since a find clears its matches as it goes.
  press(page, "Close find");
});
