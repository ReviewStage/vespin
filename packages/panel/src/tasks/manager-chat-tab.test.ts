// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { ApprovalAnswerRequest } from "@repo/features/agent-approval-wire";
import { type AgentBoot, BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import { BOOT_WORDS, bootFailedWords } from "@repo/features/agent-boot-words";
import {
  AGENT_CALL_FAILURE,
  type AgentMarkReadParams,
  type ManagerChatReactParams,
  type ManagerChatSending,
} from "@repo/features/agent-view";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { CHAT_REACTION_REFUSED_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import type { NewLineMark } from "@repo/features/new-line-model";
import { READ_MARK } from "@repo/features/read-mark";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { MESSAGE_ROLE } from "@repo/wire";
import { Effect } from "effect";
import { act, createElement, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { FindScope } from "../find-in-tab.js";
import { managerThreadsQuery } from "../live-reads.js";
import { MemberDirectory } from "../member-directory.js";
import { OpenPersonProvider } from "../person-door.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { copyingInto, fakeAppPlatform } from "../testing/app-platform.js";
import { handMembers, handState } from "../testing/app-state.js";
import {
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { menuItem } from "../testing/desktop-inbox.js";
import { pointerCross } from "../testing/pointer-cross.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { standingToastWords } from "../testing/toast.js";
import { ToastHost } from "../toast.js";
import { appStateQuery } from "../use-app-state.js";
import { askChiefComposer } from "./chief-composer.js";
import { ManagerChatTab, ManagerThreadTab } from "./manager-chat-tab.js";
import { ThreadDoorsProvider } from "./manager-chat-threads.js";

/**
 * manager-chat-tab.test.ts -- a Manager's page as its own chat, drawn from
 * the chat's rows: the reader's messages at the right and everyone else's at
 * the left, each sender named over their run; an ended turn's work a press
 * away from the Manager's first message of the turn, and found by ⌘F; a call the Manager holds for an answer standing at the chat's
 * foot with its answers; Retry sending a refused message again with its
 * files; a 👍 drawn under its message from its press until its ask settles; each message's
 * bar over its corner, whose Copy link copies its link and whose ⋯ opens the menu its
 * right-click does; and a thread opening beside the chat, as the page's side panel
 * opens it, its box the chat's own composer replying in it; and New over
 * the first message after the reader's mark, which Mark as unread moves
 * back and holds there as the page closes. Synthetic words.
 */

const DEAN = { userId: "user-dean", name: "Dean Stratakos" };
const CHARLES = { userId: "user-charles", name: "Charles Pan" };

const MEMBERS: readonly WorkspaceMember[] = [
  { ...DEAN, email: "dean@example.com", role: WORKSPACE_ROLE.OWNER },
  { ...CHARLES, email: "charles@example.com", role: WORKSPACE_ROLE.MEMBER },
];

const MANAGER: AgentSummary = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Iris",
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  brief: AGENT_BRIEF.BLANK,
  startedBy: DEAN,
};

/** Presses the button in `scope` whose words are `words`, as a refused message's Retry. */

/** Lays the Manager's chat over the window's document with `messages`, newest first, as the host lays an answer of its read. */
function layChat(messages: readonly ManagerChatLiveMessage[]): void {
  testQueryClientNow().setQueryData(appStateQuery.queryKey, (document) =>
    document === undefined
      ? undefined
      : {
          ...document,
          version: document.version + 1,
          [LIVE_READ.MANAGER_CHAT]: { [MANAGER.id]: { rows: { messages, sending: [] } } },
        },
  );
}

function pressWords(scope: Element, words: string): void {
  const button =
    [...scope.querySelectorAll("button")].find((each) => each.textContent === words) ??
    assert.fail(`no ${words} to press`);

  button.click();
}

/** One message of the chat, by its id and `seq`, from a person or the Manager, sent a second after the one before it. */
function row(
  id: string,
  seq: number,
  text: string,
  person?: { readonly userId: string; readonly name: string },
): ManagerChatLiveMessage {
  return {
    id,
    seq,
    clientKey: `key-${id}`,
    authorKind: person === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: person?.userId ?? null,
    authorName: person?.name ?? "Iris",
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };
}

const roots: Root[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * The chat with the thread it opens drawn beside it, as the page's side
 * panel draws a Thread tab (`desktop-agent-page.tsx`), in its own box.
 */
function ChatBesideThread({
  agent,
  control,
  opened,
  alone,
  openedMark,
}: {
  agent: AgentSummary;
  control: ReturnType<typeof agentsControl>;
  /** The thread the panel already shows as the page opens, as a tab left open there does. */
  opened: string | undefined;
  /** Whether the thread stands with no chat beside it, as beside the Manager's Overview. */
  alone: boolean;
  /** The thread's mark as a card's press opened it, which that press read; none where nothing read it on opening. */
  openedMark: NewLineMark | undefined;
}): ReactNode {
  const [open, setOpen] = useState<string | undefined>(opened);

  return createElement(
    ThreadDoorsProvider,
    { value: { open, onOpen: setOpen } },
    alone ? null : createElement(ManagerChatTab, { agent, control, shown: true }),
    open === undefined
      ? null
      : createElement(
          "div",
          { "data-thread-tab": "" },
          createElement(ManagerThreadTab, {
            agent,
            control,
            shown: true,
            root: open,
            opened: openedMark === undefined ? undefined : { mark: openedMark, taken: () => {} },
          }),
        ),
  );
}

/** The Manager's page as Dean sees it, its chat's rows (oldest first here) and the messages on their way held on the app state, over its transcript; every message the box sends to the chat, by its words and its files' names, and every answer to an ask. */
async function drawChat(
  rows: readonly ManagerChatLiveMessage[],
  held: {
    readonly manager?: AgentSummary;
    readonly sending?: readonly ManagerChatSending[];
    readonly transcript?: readonly AgentTranscriptMessage[];
    /** The Manager's first launch as its transcript's page carries it; none once it settled. */
    readonly boot?: AgentBoot;
    readonly opened?: string;
    /** Where the page older than `rows` stands, where the chat's start is not read. */
    readonly before?: number;
    /** Whether the thread opened stands with no chat beside it. */
    readonly alone?: boolean;
    /** Whether a find may open over the chat, as the page's scope lets ⌘F open one. */
    readonly findable?: boolean;
    /** What a reaction pressed is answered with, once it settles; refused at once where none is named. */
    readonly reactAnswer?: Promise<FakeActAnswer>;
    /** The message whose Mark as unread the service refuses, by its id. */
    readonly unreadRefused?: string;
    /** Whether the service refuses a move of a thread's own mark as it is asked, as one it does not reach. */
    readonly threadMarksRefused?: () => boolean;
    /** The Manager chat threads the reader is in, as the threads read holds them as the page opens. */
    readonly threads?: readonly ManagerThreadView[];
    /** The opened thread's mark as a card's press opened it, which that press read. */
    readonly openedMark?: NewLineMark;
    /** The workspace the page writes its links under, by slug; none where it hands down none. */
    readonly linkedUnder?: string;
    /** The catalog as last read, which says whether anything of the reader's runs the Manager's model; unread where none is named. */
    readonly models?: readonly CatalogModel[];
    /** The room the panel's stage gives; wide where none is named. */
    readonly room?: ShellRoom;
  } = {},
) {
  const manager = held.manager ?? MANAGER;
  const sent: string[] = [];
  // Each message's files as the box sent them to the chat, by their names.
  const carried: (readonly string[])[] = [];
  const answered: ApprovalAnswerRequest[] = [];
  // The thread each message to the chat replied in, by its root, null for one at the chat's top.
  const threads: (string | null)[] = [];
  // Each message's key, and whether it went as a retry under it.
  const keys: (readonly [string, boolean])[] = [];
  // Each older page asked for, by the `seq` it stands before.
  const older: number[] = [];
  // Each reaction pressed, as the window asked it.
  const reacted: ManagerChatReactParams[] = [];
  // Each person's page a press opened, by their account.
  const people: string[] = [];
  // Each move of the reader's mark of the chat, as the window asked it.
  const marks: AgentMarkReadParams[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_CHAT_SEND) {
        sent.push(request.payload.text);
        threads.push(request.payload.threadRoot ?? null);
        keys.push([request.payload.clientKey, request.payload.retry === true]);
        carried.push((request.payload.attachments ?? []).map((file) => file.name));
      }

      if (request.kind === ACT_KIND.AGENTS_MANAGER_CHAT_OLDER) older.push(request.payload.before);

      if (request.kind === ACT_KIND.AGENTS_MARK_READ) {
        marks.push(request.payload);

        const refused =
          (held.unreadRefused !== undefined &&
            request.payload.unreadFrom?.messageId === held.unreadRefused) ||
          (request.payload.thread !== undefined && held.threadMarksRefused?.() === true);

        if (refused) return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { agent: manager } });
      }

      if (request.kind === ACT_KIND.AGENTS_CHAT_REACT) {
        reacted.push(request.payload);

        if (held.reactAnswer !== undefined) return held.reactAnswer;
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: rows.toReversed(),
            sending: held.sending ?? [],
            ...(held.before === undefined ? undefined : { before: held.before }),
          },
        },
      },
      ...(held.threads === undefined
        ? undefined
        : { [LIVE_READ.MANAGER_THREADS]: { [DEAN.userId]: { rows: { threads: held.threads } } } }),
    },
  );

  handMembers(() => ({ rows: { members: MEMBERS } }));
  pushedTranscripts(() => [
    {
      messages: [...(held.transcript ?? [])],
      cursor: "1:0",
      status: AGENT_STATUS.COMPLETED,
      title: null,
      ...(held.boot === undefined ? undefined : { boot: held.boot }),
    },
  ]);

  const control = agentsControl({
    agents: [manager],
    me: DEAN.userId,
    models: held.models,
    onAnswerApproval: (_agentId, approvalId, request) => {
      answered.push(request);

      return Promise.resolve({ approval: { id: approvalId, status: "allowed" } });
    },
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(
          ShellRoomContext,
          { value: held.room ?? SHELL_ROOM.WIDE },
          createElement(
            OpenPersonProvider,
            { value: (userId: string) => people.push(userId) },
            createElement(MemberDirectory, {
              workspace: { id: "workspace-acme", memberCount: 2 },
              readerId: DEAN.userId,
              children: createElement(
                LinkWorkspaceProvider,
                { value: held.linkedUnder },
                createElement(
                  FindScope,
                  { active: held.findable === true, subject: { agent: manager.id } },
                  createElement(ChatBesideThread, {
                    agent: manager,
                    control,
                    opened: held.opened,
                    alone: held.alone === true,
                    openedMark: held.openedMark,
                  }),
                  createElement(ToastHost),
                ),
              ),
            }),
          ),
        ),
      ),
    ),
  );
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  return { container, root, sent, carried, answered, threads, keys, older, reacted, people, marks };
}

/** Each row a scope draws, the greeting aside: its sender's name where its run opens, and its words. */
function rowsIn(scope: Element) {
  return [...scope.querySelectorAll(".ui-channel-message")].flatMap((drawn) =>
    drawn.closest("[data-manager-greeting]") === null
      ? [
          [
            drawn.querySelector(".ui-channel-message-head > span")?.textContent?.trim() ?? null,
            drawn.querySelector(".ui-channel-message-words")?.textContent ?? "",
          ],
        ]
      : [],
  );
}

test("each message is a row under its sender's name where their run opens, a teammate's name opens their page, a thread's replies stand under its message as a count that opens the thread beside the chat, and the thread's box replies in it", async () => {
  const { container, sent, threads, people } = await drawChat([
    row("dean", 1, "Ship the invite flow.", DEAN),
    row("charles", 2, "Seven days.", CHARLES),
    row("charles-more", 3, "Not five.", CHARLES),
    row("first", 4, "On it."),
    { ...row("asked", 5, "Which repo?", CHARLES), threadRoot: "first" },
    { ...row("answered", 6, "The web app's."), threadRoot: "first" },
  ]);

  assert.deepEqual(rowsIn(container), [
    [DEAN.name, "Ship the invite flow."],
    [CHARLES.name, "Seven days."],
    [null, "Not five."],
    ["Iris", "On it."],
  ]);

  const teammate = [
    ...container.querySelectorAll<HTMLButtonElement>(".ui-channel-message-head button"),
  ].find((button) => button.textContent === CHARLES.name);

  act(() => teammate?.click());
  assert.deepEqual(people, [CHARLES.userId]);

  const count = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.includes("2 replies") === true,
  );

  assert.ok(count, "the Manager's message says how many replies its thread holds");
  act(() => count.click());
  await settleQueries();

  const thread =
    container.querySelector("[data-thread-tab]") ?? assert.fail("the thread opens beside the chat");

  assert.deepEqual(rowsIn(thread), [
    ["Iris", "On it."],
    [CHARLES.name, "Which repo?"],
    ["Iris", "The web app's."],
  ]);

  /** The presses a box offers beside its field, by their names. */
  const pressesIn = (scope: Element) =>
    [...(scope.querySelector(".agent-tab-foot")?.querySelectorAll("button") ?? [])].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent ?? "",
    );

  // Note that what acts on the Manager itself stands in the chat's own box alone: its machine, its ports, its model, its MCP servers in the +, and Talk.
  assert.deepEqual(pressesIn(container.querySelector(".agent-tab") ?? container), [
    "Add files and more",
    "Machine: Cloud, Off",
    "Ports: Ports",
    "Opus 5.5 High",
    "Dictate",
    "Composer actions",
    "Talk",
  ]);
  assert.deepEqual(pressesIn(thread), ["Attach files", "Dictate", "Composer actions", "Send"]);

  typeInComposer(thread, "And the nightly?");
  pressInComposer(thread, "Enter");
  await settleQueries();

  assert.deepEqual(sent, ["And the nightly?"]);
  assert.deepEqual(threads, ["first"]);
});

test("the reader's own Chief of Staff's chat opens on a card asking for an agent where nothing of theirs runs its model, holding Send, and a shared Manager's on neither", async () => {
  const unpaid: readonly CatalogModel[] = [
    {
      id: MANAGER.model,
      name: "Claude Opus 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["high"],
      credentialMissing: true,
    },
  ];

  const chief = {
    ...MANAGER,
    id: "5d2b7c1e-8a4f-4e3b-9c6d-2f1a0b9e8d7c",
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  };

  const own = await drawChat([], { manager: chief, models: unpaid });
  typeInComposer(own.container, "Read the repo");
  pressInComposer(own.container, "Enter");
  await settleQueries();

  const ownSaid = {
    card: own.container.textContent?.includes("Connect an agent so your Chief of Staff can work"),
    sent: own.sent,
  };

  act(() => own.root.unmount());
  own.container.remove();

  const shared = await drawChat([], { models: unpaid });
  typeInComposer(shared.container, "Read the repo");
  pressInComposer(shared.container, "Enter");
  await settleQueries();

  assert.deepEqual(ownSaid, { card: true, sent: [] });
  assert.deepEqual(
    {
      card: shared.container.textContent?.includes("Chief of Staff"),
      sent: shared.sent,
    },
    { card: false, sent: ["Read the repo"] },
  );
});

test("⌘N's ask made as a phone moves to the reader's own Chief of Staff hands its box the caret once the chat it opens stands", async () => {
  const chief = {
    ...MANAGER,
    id: "6e3c8d2f-9b5a-4f4c-8d7e-3a2b1c0d9e8f",
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  };

  askChiefComposer();
  const { container } = await drawChat([], { manager: chief, room: SHELL_ROOM.NARROW });

  await vi.waitFor(() =>
    assert.equal(
      container.querySelector(".ProseMirror")?.contains(document.activeElement),
      true,
      "the box holds the caret",
    ),
  );
});

test("a message's menu, a right-click or a long press, leads with its reactions, then Reply in thread, which opens its thread beside the chat", async () => {
  const { container } = await drawChat([row("first", 1, "On it.")]);

  const words =
    [...container.querySelectorAll(".ui-channel-message-words")].find(
      (each) => each.textContent === "On it.",
    ) ?? assert.fail("the message stands");

  act(() => {
    words.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
    );
  });

  const items = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")];
  assert.deepEqual(
    items.map((item) => item.textContent),
    ["👍Thumbs up", "👎Thumbs down", "Add reaction", "Reply in thread", "Copy", "Mark as unread"],
  );

  act(() => items.find((item) => item.textContent === "Reply in thread")?.click());
  await settleQueries();

  assert.ok(container.querySelector("[data-thread-tab]"), "the thread opens beside the chat");
});

/** The ⋯ over a message's corner, which opens its menu. */
function messageMore(message: Element): HTMLButtonElement {
  return (
    message.querySelector<HTMLButtonElement>('button[aria-label="Message actions"]') ??
    assert.fail("the message's ⋯ stands")
  );
}

test("a message's bar offers its reactions, Reply in thread, Copy, Edit on the reader's own alone, and a ⋯ holding only Copy link, which copies the message's link, and Mark as unread, which marks the chat unread from it, while its right-click holds every act", async () => {
  const copied: string[] = [];
  const restore = fakeAppPlatform(copyingInto(copied));

  const { container, marks } = await drawChat(
    [row("first", 1, "On it."), row("mine", 2, "Thanks.", DEAN)],
    { linkedUnder: "acme" },
  );

  const message =
    container.querySelector('[data-message-id="first"]') ?? assert.fail("the message stands");

  pointerCross(document.body, message);

  const bar = message.querySelector(".ui-channel-message-actions") ?? assert.fail("its bar stands");

  const labels = (scope: Element) =>
    [...scope.querySelectorAll("button")].map((each) => each.getAttribute("aria-label"));

  assert.deepEqual(labels(bar), [
    "Thumbs up",
    "Thumbs down",
    "Add reaction",
    "Reply in thread",
    "Copy",
    "Message actions",
  ]);

  const items = () =>
    [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].map(
      (item) => item.textContent,
    );

  act(() => messageMore(message).click());
  assert.deepEqual(items(), ["Copy link", "Mark as unread"]);
  await act(async () => menuItem("Copy link").click());
  assert.deepEqual(copied, [`https://vespin.dev/acme/agent/${MANAGER.id}/message/first`]);

  act(() => messageMore(message).click());
  assert.deepEqual(items(), ["Copy link", "Mark as unread"]);
  await act(async () => menuItem("Mark as unread").click());
  await settleQueries();
  assert.deepEqual(marks.at(-1)?.unreadFrom, { messageId: "first", sentAt: 1_000 });

  act(() => {
    container
      .querySelector('[data-message-id="first"] .ui-channel-message-words')
      ?.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
      );
  });
  assert.deepEqual(items().slice(0, 6), [
    "👍Thumbs up",
    "👎Thumbs down",
    "Add reaction",
    "Reply in thread",
    "Copy",
    "Copy link",
  ]);

  const mine =
    container.querySelector('[data-message-id="mine"]') ?? assert.fail("the reader's message");

  pointerCross(document.body, mine);
  assert.deepEqual(labels(mine.querySelector(".ui-channel-message-actions") ?? mine).slice(-2), [
    "Edit",
    "Message actions",
  ]);
  restore();
});

test("a person's message copied from its menu carries the picture its words name, as a copy out of a box does", async () => {
  const written: { readonly html: string; readonly text: string }[] = [];

  const restore = fakeAppPlatform({
    copyRich: (rich) => {
      written.push(rich);

      return Promise.resolve();
    },
  });

  const { container } = await drawChat([
    {
      ...row("look", 1, "Look at [Picture 1]", CHARLES),
      attachments: [
        { name: "Picture 1", mediaType: "image/png", url: "data:image/png;base64,AAAA" },
      ],
    },
  ]);

  const words =
    container.querySelector('[data-message-id="look"] .ui-channel-message-words') ??
    assert.fail("the message stands");

  act(() => {
    words.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
    );
  });
  await act(async () => menuItem("Copy").click());
  await settleQueries();

  const [copied] = written;
  assert.equal(copied?.text, "Look at [Picture 1]");
  assert.ok(copied?.html.includes("data:image/png;base64,AAAA"), "the picture rides along");
  restore();
});

/** The button in `scope` named `label`. */
function button(scope: Element, label: string): HTMLButtonElement {
  return (
    scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    assert.fail(`${label} stands`)
  );
}

/** The words of the row New stands over, none where it stands nowhere. */
function newOver(container: Element): string | null | undefined {
  return container
    .querySelector(".ui-new-messages-rule")
    ?.parentElement?.querySelector(".ui-channel-message-words")?.textContent;
}

test("New stands over the first message after the mark the page opened on, the reader's own aside, and Mark as unread on their own last line moves the mark back to just before it, New with it, and holds it there as the page closes", async () => {
  const { container, root, marks } = await drawChat(
    [row("first", 1, "On it."), row("second", 2, "Shipped."), row("mine", 3, "Thanks.", DEAN)],
    { manager: { ...MANAGER, readThrough: 1_500, saidAt: 2_000 } },
  );

  assert.equal(newOver(container), "Shipped.");

  const words =
    [...container.querySelectorAll(".ui-channel-message-words")].find(
      (each) => each.textContent === "Thanks.",
    ) ?? assert.fail("the message stands");

  act(() => {
    words.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
    );
  });
  act(() => menuItem("Mark as unread").click());
  await settleQueries();

  assert.equal(newOver(container), "Thanks.");
  act(() => root.unmount());
  roots.splice(roots.indexOf(root), 1);
  await settleQueries();

  assert.deepEqual(marks, [
    { agentId: MANAGER.id, readMark: READ_MARK.READ },
    {
      agentId: MANAGER.id,
      readMark: READ_MARK.UNREAD,
      unreadFrom: { messageId: "mine", sentAt: 3_000 },
    },
  ]);
});

test("a Mark as unread the service refuses lets New go back to where it stood: to an earlier mark the stay holds, which stays held, and else to where the page opened, its looks going on", async () => {
  /** Marks the message holding `text` unread from its menu. */
  const markUnreadOn = async (container: Element, text: string) => {
    const words =
      [...container.querySelectorAll(".ui-channel-message-words")].find(
        (each) => each.textContent === text,
      ) ?? assert.fail("the message stands");

    act(() => {
      words.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
      );
    });
    act(() => menuItem("Mark as unread").click());
    await settleQueries();
  };

  const rows = [row("first", 1, "On it."), row("second", 2, "Shipped.")];
  // The chat opens read, with no New.
  const manager = { ...MANAGER, readThrough: 2_500, saidAt: 2_000 };

  // Marked unread from the second message, then refused on the first: New goes back over the second, held as the page closes.
  const earlier = await drawChat(rows, { manager, unreadRefused: "first" });
  await markUnreadOn(earlier.container, "Shipped.");
  await markUnreadOn(earlier.container, "On it.");
  const heldOver = newOver(earlier.container);
  act(() => earlier.root.unmount());
  roots.splice(roots.indexOf(earlier.root), 1);
  await settleQueries();

  // Refused with nothing marked before: New goes back to where the page opened, nowhere, and its looks go on.
  const alone = await drawChat(rows, { manager, unreadRefused: "first" });
  await markUnreadOn(alone.container, "On it.");
  const openedOver = newOver(alone.container);
  act(() => alone.root.unmount());
  roots.splice(roots.indexOf(alone.root), 1);
  await settleQueries();

  assert.deepEqual(
    [
      heldOver,
      earlier.marks.map((mark) => mark.readMark),
      openedOver,
      alone.marks.map((mark) => mark.readMark),
    ],
    [
      "Shipped.",
      [READ_MARK.READ, READ_MARK.UNREAD, READ_MARK.UNREAD],
      undefined,
      [READ_MARK.READ, READ_MARK.UNREAD, READ_MARK.SEEN, READ_MARK.SEEN],
    ],
  );
});

test("a thread opened beside the chat moves the reader's own mark of it while they look at it: read as it opens, seen as a reply lands, nothing while the window is away, seen as they look back at a reply that landed meanwhile, nothing as they look back at nothing new or as it closes, and seen again on a look back where the service did not take one", async () => {
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);

  const thread = [
    row("first", 1, "On it."),
    { ...row("asked", 2, "Which repo?", CHARLES), threadRoot: "first" },
  ];

  let refusing = false;

  const { root, marks } = await drawChat(thread, {
    opened: "first",
    threadMarksRefused: () => refusing,
  });

  /** The moves of the thread's own mark, as the window asked them. */
  const threadMarks = () =>
    marks.flatMap((mark) => (mark.thread === undefined ? [] : [[mark.readMark, mark.thread]]));

  /** A teammate's reply landing in the thread, the `seq`th message of the chat. */
  const reply = async (id: string, seq: number) => {
    thread.push({ ...row(id, seq, "The web app's.", CHARLES), threadRoot: "first" });

    act(() => layChat(thread.toReversed()));
    await settleQueries();
  };

  /** The window losing or taking focus, as the reader looks away from it or back. */
  const look = (back: boolean) => {
    focused.mockReturnValue(back);
    act(() => window.dispatchEvent(new FocusEvent(back ? "focus" : "blur")));
  };

  assert.deepEqual(threadMarks(), [[READ_MARK.READ, "first"]]);

  await reply("answered", 3);
  look(false);
  await reply("away", 4);
  assert.deepEqual(
    threadMarks(),
    [
      [READ_MARK.READ, "first"],
      [READ_MARK.SEEN, "first"],
    ],
    "a reply landing while the reader looks away reads nothing",
  );

  look(true);
  // The reader looks away and back with nothing new drawn, which reads nothing past what the thread showed.
  look(false);
  look(true);

  // A reply lands while the service cannot be reached, and the reader looks back once it can.
  refusing = true;
  await reply("unreached", 5);
  refusing = false;
  look(false);
  look(true);
  await settleQueries();

  act(() => root.unmount());
  roots.splice(roots.indexOf(root), 1);
  await settleQueries();

  assert.deepEqual(threadMarks(), [
    [READ_MARK.READ, "first"],
    [READ_MARK.SEEN, "first"],
    [READ_MARK.SEEN, "first"],
    [READ_MARK.SEEN, "first"],
    [READ_MARK.SEEN, "first"],
  ]);
});

/** Where the reader's mark of the thread set by hand stood as its stay began: nowhere, or on its root, before they mark its reply unread during the stay. */
const BEGUN_MARKS = [
  { begun: "none", before: undefined },
  { begun: "one on its root", before: 500 },
] as const;

test.each(BEGUN_MARKS)(
  "a thread whose opening read the service did not take, its mark set by hand as the stay began $begun, keeps a Mark as unread the reader set during the stay as they look back",
  async ({ before }) => {
    const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    let refusing = true;

    const thread = [
      row("first", 1, "On it."),
      { ...row("asked", 2, "Which repo?", CHARLES), threadRoot: "first" },
    ];

    const [root, reply] = thread;
    assert.ok(root !== undefined && reply !== undefined);

    /** The thread as the threads read holds it, marked unread by hand where `readThrough` names where the mark stands. */
    const marked = (readThrough: number | undefined): ManagerThreadView => ({
      agentId: MANAGER.id,
      rootId: "first",
      rootSeq: 1,
      latestSeq: 2,
      replyCount: 1,
      managerTitle: null,
      managerFace: null,
      lastActivityAt: 2_000,
      unread: readThrough !== undefined,
      readThrough: readThrough ?? 2_000,
      markedUnread: readThrough !== undefined,
      remindAt: null,
      remindThrough: null,
      root: { ...root, agentId: MANAGER.id },
      replies: [{ ...reply, agentId: MANAGER.id }],
      askedEarlier: [],
    });

    /** Lays the thread on the threads read as the service holds it. */
    const hold = (readThrough: number | undefined) =>
      act(() =>
        testQueryClientNow().setQueryData(managerThreadsQuery(DEAN.userId).queryKey, {
          threads: [marked(readThrough)],
        }),
      );

    const { marks } = await drawChat(thread, {
      opened: "first",
      threadMarksRefused: () => refusing,
      threads: [marked(before)],
    });

    refusing = false;
    // The reader marks the thread's reply unread from its card while it stands open.
    hold(1_500);

    focused.mockReturnValue(false);
    act(() => window.dispatchEvent(new FocusEvent("blur")));
    focused.mockReturnValue(true);
    act(() => window.dispatchEvent(new FocusEvent("focus")));
    await settleQueries();

    assert.deepEqual(
      marks.flatMap((mark) => (mark.thread === undefined ? [] : [mark.readMark])),
      [READ_MARK.READ],
      "only the opening read the service refused",
    );
  },
);

/** How a thread's tab opens: by the reader's own mark of it as the threads read carries it (past its root; none of its own, as a thread read with its whole chat comes, which reads its replies alone unread; or just before its root, as Mark as unread on the root sets it), by the mark a card's press opened it on and read past, or with its reply delivered by the threads read before the chat's own read. */
const THREAD_OPENINGS = [
  { opening: "its mark past its root", readThrough: 1_500 },
  { opening: "no mark of its own", readThrough: null },
  { opening: "its mark just before its root", readThrough: 999 },
  {
    opening: "the mark a card's press opened it on and read past",
    readThrough: 2_500,
    openedMark: { unread: true, readThrough: 1_500 },
  },
  { opening: "its reply on the threads read before the chat's", readThrough: 1_500, ahead: true },
] as const;

test.each(THREAD_OPENINGS)(
  "a thread's tab, opened on $opening, stands New over the first reply someone else wrote, never its root, and holds it there while it stays shown, though its looks move the mark past it and a reply lands after",
  async (opening) => {
    const thread = [
      row("first", 1, "On it."),
      { ...row("asked", 2, "Which repo?", CHARLES), threadRoot: "first" },
    ];

    /** The thread as the threads read holds it, its replies those of `thread` and the reader's mark at `mark`. */
    const view = (mark: number | null): ManagerThreadView => {
      const [root, ...replies] = thread;
      assert.ok(root !== undefined);

      return {
        agentId: MANAGER.id,
        rootId: "first",
        rootSeq: 1,
        latestSeq: thread.length,
        replyCount: replies.length,
        managerTitle: null,
        managerFace: null,
        lastActivityAt: thread.length * 1_000,
        unread: true,
        readThrough: mark,
        markedUnread: false,
        remindAt: null,
        remindThrough: null,
        root: { ...root, agentId: MANAGER.id },
        replies: replies.map((reply) => ({ ...reply, agentId: MANAGER.id })),
        askedEarlier: [],
      };
    };

    const ahead = "ahead" in opening;

    const { container } = await drawChat(ahead ? thread.slice(0, 1) : thread, {
      opened: "first",
      alone: true,
      threads: [view(opening.readThrough)],
      ...("openedMark" in opening ? { openedMark: opening.openedMark } : undefined),
    });

    const opened = newOver(container);

    // The tab's look reads the thread through, the chat delivers every reply, and Charles replies after.
    thread.push({ ...row("again", 3, "The web app's.", CHARLES), threadRoot: "first" });
    act(() => {
      layChat(thread.toReversed());
      testQueryClientNow().setQueryData(managerThreadsQuery(DEAN.userId).queryKey, {
        threads: [view(2_500)],
      });
    });
    await settleQueries();

    // Note that a reply the chat has yet to deliver stands under no New until it does.
    assert.deepEqual(
      [opened, newOver(container)],
      [ahead ? undefined : "Which repo?", "Which repo?"],
    );
  },
);

test("a chat the reader marked unread from their own last line opens with New over it", async () => {
  const { container } = await drawChat(
    [row("first", 1, "On it."), row("mine", 2, "Thanks.", DEAN)],
    { manager: { ...MANAGER, readThrough: 1_999, saidAt: 1_000, markedUnread: true } },
  );

  assert.equal(newOver(container), "Thanks.");
});

test("a person's picture stands as its chip where their words name it, not as a marker over a copy of it, and each line they typed stays its own", async () => {
  const { container } = await drawChat([
    {
      ...row("charles", 1, "This [Picture 1] reads wrong.\nTake it?", CHARLES),
      attachments: [{ id: "picture-1", mediaType: "image/png", name: "Picture 1" }],
    },
  ]);

  const words =
    container.querySelector('[data-message-id="charles"] .ui-channel-message-words') ??
    assert.fail("Charles's message is drawn");

  assert.equal(words.querySelector('ul[aria-label="Attached files"]'), null);
  // Note that the chip reads as a picture by its name, as a screen reader hears it.
  assert.deepEqual(
    [...words.querySelectorAll("p")].map(
      (line) => line.innerHTML.includes("<br>") && line.textContent,
    ),
    ["This picture Picture 1 reads wrong.\nTake it?"],
  );
});

test("a message on its way stands in its sender's run as its row will, under the message before it, and the Manager working on it says so in a quiet line the chat ends on, never in a row of its own", async () => {
  const { container } = await drawChat(
    [
      row("ask", 1, "Ship the invite flow.", DEAN),
      row("told", 2, "On it."),
      row("seven", 3, "Seven days.", DEAN),
    ],
    {
      sending: [
        {
          clientKey: "9e2f4a6c-1d3b-4e5f-8a7c-0b2d4f6e8a1c",
          text: "Not five.",
          sentAt: 4_000,
          sentBy: DEAN.userId,
        },
      ],
    },
  );

  // Note that the Manager at work on it draws no row of the chat, only the quiet line the chat's log ends on.
  assert.deepEqual(rowsIn(container), [
    [DEAN.name, "Ship the invite flow."],
    ["Iris", "On it."],
    [DEAN.name, "Seven days."],
    [null, "Not five."],
  ]);
  assert.equal(
    container.querySelector('[role="log"] [data-manager-working]')?.textContent,
    "Iris is working…",
  );
});

test("a Manager's first message waiting for its workspace's drive says Building… in the working line's place", async () => {
  const { container } = await drawChat([row("ask", 1, "What's open?", DEAN)], {
    manager: { ...MANAGER, status: AGENT_STATUS.STARTING, turnId: null },
    boot: { phase: BOOT_PHASE.STARTING, since: 1_000, building: true },
  });

  assert.ok(container.textContent?.includes(BOOT_WORDS.BUILDING));
  assert.equal(container.querySelector('[role="log"] [data-manager-working]'), null);
});

test("a Manager's first launch that failed says why after the messages, with Retry", async () => {
  const failed = await drawChat([row("ask", 1, "What's open?", DEAN)], {
    boot: { phase: BOOT_PHASE.FAILED, since: 1_000, failure: BOOT_FAILURE.MACHINE_UNAVAILABLE },
  });

  assert.ok(
    failed.container.textContent?.includes(bootFailedWords(BOOT_FAILURE.MACHINE_UNAVAILABLE)),
  );
  assert.ok(
    [...failed.container.querySelectorAll("button")].some(
      (each) => each.textContent === BOOT_WORDS.RETRY,
    ),
  );
});

test("a thread's reply the service refused stands marked in its thread, and Retry sends it again there under its own key, with its files", async () => {
  const { container, threads, keys, carried } = await drawChat(
    [
      row("first", 1, "On it."),
      { ...row("asked", 2, "Which repo?", CHARLES), threadRoot: "first" },
    ],
    {
      sending: [
        {
          clientKey: "c4d1e7a2-5b3f-4e9a-8c60-1f2e3d4c5b6a",
          text: "And the nightly?",
          attachments: [{ name: "nightly.png", mediaType: "image/png", data: "bmlnaHRseQ==" }],
          sentAt: 3_000,
          sentBy: DEAN.userId,
          threadRoot: "first",
          refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
        },
      ],
    },
  );

  assert.ok(
    !(container.textContent ?? "").includes("Not sent"),
    "a reply refused in a thread stands in its thread, not at the chat's end",
  );

  const count = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.includes("1 reply") === true,
  );

  assert.ok(count, "the Manager's message says its thread holds a reply");
  act(() => count.click());
  await settleQueries();

  const thread =
    container.querySelector("[data-thread-tab]") ?? assert.fail("the thread opens beside the chat");

  assert.match(thread.textContent ?? "", /Not sent/u, "the refused reply says it was not sent");
  await act(async () => pressWords(thread, "Retry"));
  await settleQueries();

  assert.deepEqual(threads, ["first"]);
  assert.deepEqual(keys, [["c4d1e7a2-5b3f-4e9a-8c60-1f2e3d4c5b6a", false]]);
  assert.deepEqual(carried, [["nightly.png"]]);
});

test("a thread whose message is gone from the chat, its start read, says so rather than reading on", async () => {
  const { container } = await drawChat([row("first", 1, "On it.")], { opened: "rewound" });

  const thread =
    container.querySelector("[data-thread-tab]") ?? assert.fail("the thread's tab stands");

  assert.match(thread.textContent ?? "", /This thread is no longer in the chat\./u);
});

test("an ended turn's work is offered as Show work on the bar of the Manager's first message of the turn, and in its right-click's menu, which opens it under the message and folds it again", async () => {
  const { container } = await drawChat(
    [
      row("ask", 1, "What first?", DEAN),
      { ...row("told", 2, "The invite flow."), turnId: "turn-1" },
      { ...row("then", 3, "Then the reminders."), turnId: "turn-1" },
    ],
    {
      transcript: [
        {
          id: "turn-1",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "step-start" },
            {
              type: "tool-list_tasks",
              toolCallId: "list-1",
              state: "output-available",
              input: {},
              output: { tasks: [] },
            },
          ],
          startedAt: 1_000,
          finishedAt: 79_000,
        },
      ],
    },
  );

  const first =
    container.querySelector('[data-message-id="told"]') ?? assert.fail("the turn's first message");

  const then =
    container.querySelector('[data-message-id="then"]') ?? assert.fail("the turn's next message");

  assert.equal(first.querySelector('[data-call-id="list-1"]'), null, "closed until asked");

  pointerCross(document.body, then);
  assert.equal(
    then.querySelector('button[aria-label="Show work"]'),
    null,
    "only the turn's first message offers its work",
  );

  pointerCross(then, first);
  const showWork = button(first, "Show work");
  showWork.focus();
  await act(async () => showWork.click());
  await settleQueries();

  assert.equal(
    document.activeElement?.getAttribute("aria-label"),
    "Hide work",
    "the focus stays on the press, now Hide work",
  );

  const bubble =
    [...first.querySelectorAll(".ui-channel-message-words")].find(
      (each) => each.textContent === "The invite flow.",
    ) ?? assert.fail("the message's words");

  const call =
    first.querySelector('[data-call-id="list-1"]') ?? assert.fail("the turn's call opens");

  assert.ok(
    bubble.compareDocumentPosition(call) & Node.DOCUMENT_POSITION_FOLLOWING,
    "under the message's words",
  );

  act(() => {
    bubble.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
    );
  });
  await act(async () => menuItem("Hide work").click());
  await settleQueries();

  assert.equal(first.querySelector('[data-call-id="list-1"]'), null, "the menu folds it away");
});

test("⌘F finds words in an ended turn's work while it stands closed, deep in a call's long output, and opens it under the message as Show work does", async () => {
  // jsdom paints no highlights; the find's are kept as a browser keeps them.
  vi.stubGlobal("CSS", { highlights: new Map(), escape: (words: string) => words });
  vi.stubGlobal("Highlight", Set);
  Range.prototype.getBoundingClientRect = () => new DOMRect();

  const { container } = await drawChat(
    [
      row("ask", 1, "What first?", DEAN),
      { ...row("told", 2, "The invite flow."), turnId: "turn-1" },
    ],
    {
      findable: true,
      transcript: [
        {
          id: "turn-1",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "step-start" },
            {
              type: "tool-run_command",
              toolCallId: "run-1",
              state: "output-available",
              input: { command: "cat invites.log" },
              // Note that the match stands past the 40 lines a code card shows before its cut, which a find opens too.
              output: Array.from({ length: 60 }, (_, at) =>
                at === 50 ? "the lantern invite" : `invite ${at}`,
              ).join("\n"),
            },
          ],
          startedAt: 1_000,
          finishedAt: 79_000,
        },
      ],
    },
  );

  act(() => {
    runAppCommand(APP_COMMAND.FIND);
  });

  const field =
    document.querySelector<HTMLInputElement>('.find-bar input[aria-label="Find"]') ??
    assert.fail("the find bar stands open");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "lantern",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settleQueries();

  assert.equal(
    document.querySelector('[role="search"][aria-label="Find"] .ui-search-field-tally')
      ?.textContent,
    "1 of 1",
  );

  const work =
    container.querySelector('[data-message-id="told"] [data-turn-work]') ??
    assert.fail("the turn's work is drawn");

  assert.equal(work.hasAttribute("hidden"), false, "and shown, the match in it");

  const told = container.querySelector('[data-message-id="told"]') ?? assert.fail("the message");
  pointerCross(document.body, told);
  assert.ok(
    button(told, "Hide work"),
    "its bar now folds the work away, as once Show work opened it",
  );
});

test("a 👍 pressed beside a message stands under it at once as the reader's, and goes once the service refuses it, saying so", async () => {
  const { promise: reactAnswer, resolve: answer } = Promise.withResolvers<FakeActAnswer>();

  const { container, reacted } = await drawChat(
    [row("ask", 1, "What first?", DEAN), row("told", 2, "The invite flow.")],
    { reactAnswer },
  );

  const message = container.querySelector('[data-message-id="told"]');
  assert.ok(message, "the message is drawn");

  /** The reactions under the message, by what each says to a reader. */
  const reactions = () =>
    [...message.querySelectorAll(".ui-reactions button")].map((chip) =>
      chip.getAttribute("aria-label"),
    );

  assert.deepEqual(reactions(), []);
  pointerCross(document.body, message);
  const thumbsUp = message.querySelector<HTMLButtonElement>('button[aria-label="Thumbs up"]');
  assert.ok(thumbsUp, "Thumbs up stands beside the message");
  await act(async () => thumbsUp.click());
  // Note that the press is written to the document at once but drawn one notify tick later, which a loaded runner can stretch.
  await settleQueries();

  assert.deepEqual(reacted, [
    { agentId: MANAGER.id, messageId: "told", kind: "thumbsup", reacted: true },
  ]);
  assert.deepEqual(reactions(), ["You reacted with thumbs up"]);
  assert.equal(thumbsUp.getAttribute("aria-pressed"), "true");

  // The service refuses it, which the host answers rather than fails, and the chat it holds never carried it.
  await act(async () =>
    answer({ status: FAKE_ANSWER.DONE, value: { failure: AGENT_CALL_FAILURE.UNANSWERED } }),
  );
  await settleQueries();
  assert.deepEqual(reactions(), []);
  assert.deepEqual(standingToastWords(), [CHAT_REACTION_REFUSED_WORDS]);
});

test("an emoji picked from a message's Add reaction is given by the name Slack gives it and stands under the message at once", async () => {
  const { promise: reactAnswer } = Promise.withResolvers<FakeActAnswer>();
  const { container, reacted } = await drawChat([row("told", 1, "Shipped.")], { reactAnswer });
  const message = container.querySelector('[data-message-id="told"]');
  assert.ok(message, "the message is drawn");
  pointerCross(document.body, message);

  const add =
    message.querySelector<HTMLButtonElement>('button[aria-label="Add reaction"]') ??
    assert.fail("Add reaction stands beside the message");

  await act(async () => add.click());

  const search =
    document.querySelector<HTMLInputElement>('input[aria-label="Search emoji"]') ??
    assert.fail("the picker's search stands");

  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  act(() => {
    setValue?.call(search, "🎉");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });

  // Note that the emoji is matched by its label read back rather than in a selector, which jsdom's engine misreads past the Basic Multilingual Plane.
  const typed =
    [...document.querySelectorAll<HTMLButtonElement>("fieldset button")].find(
      (choice) => choice.getAttribute("aria-label") === "🎉",
    ) ?? assert.fail("the emoji typed is offered");

  await act(async () => typed.click());
  await vi.waitFor(() => assert.equal(reacted.length, 1));
  await settleQueries();

  assert.deepEqual(reacted, [
    { agentId: MANAGER.id, messageId: "told", kind: "tada", reacted: true, emoji: "🎉" },
  ]);

  assert.deepEqual(
    [...message.querySelectorAll(".ui-reactions button")].map((chip) => [
      chip.textContent,
      chip.getAttribute("aria-label"),
    ]),
    [["🎉1", "You reacted with :tada:"]],
  );
});

test("a chat longer than its first page asks once for the page before it as it opens, and one that did not answer offers Retry", async () => {
  const { container, older } = await drawChat([row("later", 7, "Shipped.")], { before: 7 });

  assert.deepEqual(older, [7]);
  assert.ok(
    [...container.querySelectorAll("button")].some((button) => button.textContent === "Retry"),
    "the page that did not answer offers Retry",
  );
});

test("a thread whose message is older than the pages read asks for the page it may stand in, and one that did not answer says so with Retry, which asks again", async () => {
  // Note that the thread stands beside the Manager's Overview, so no chat beside it reads older pages of its own.
  const { container, older } = await drawChat([row("later", 7, "Shipped.")], {
    opened: "first",
    before: 7,
    alone: true,
  });

  const thread =
    container.querySelector("[data-thread-tab]") ?? assert.fail("the thread's tab stands");

  const retry =
    [...thread.querySelectorAll("button")].find((button) => button.textContent === "Retry") ??
    assert.fail("the page that did not answer offers Retry");

  act(() => retry.click());
  await settleQueries();

  assert.deepEqual(older, [7, 7]);
});

test("the turn under way's work folds under the working line the chat ends on, closed until its chevron opens it below the line", async () => {
  const { container } = await drawChat([row("ask", 1, "What first?", DEAN)], {
    manager: { ...MANAGER, status: AGENT_STATUS.RUNNING, turnId: "turn-1" },
    transcript: [
      {
        id: "turn-1",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          { type: "step-start" },
          {
            type: "tool-list_tasks",
            toolCallId: "list-1",
            state: "output-available",
            input: {},
            output: { tasks: [] },
          },
        ],
        startedAt: 1_000,
      },
    ],
  });

  const line =
    container.querySelector('[role="log"] [data-manager-working]') ??
    assert.fail("the chat ends on the working line");

  const summary = line.querySelector("summary") ?? assert.fail("the line is a fold");

  assert.equal(summary.textContent, "Iris is working…");
  assert.equal(summary.getAttribute("aria-expanded"), "false");
  assert.equal(container.querySelector('[data-call-id="list-1"]'), null, "closed until asked");

  await act(async () => summary.click());
  await settleQueries();

  const call =
    line.querySelector('[data-call-id="list-1"]') ?? assert.fail("the turn's call opens");

  assert.ok(
    summary.compareDocumentPosition(call) & Node.DOCUMENT_POSITION_FOLLOWING,
    "below the line",
  );
});

test("a call the Manager holds for an answer stands at the chat's foot, whose Allow sends the answer", async () => {
  const { container, answered } = await drawChat([row("told", 1, "Running the invite tests.")], {
    manager: {
      ...MANAGER,
      status: AGENT_STATUS.RUNNING,
      turnId: "turn-1",
      pendingApprovals: [
        {
          id: "0b1c4a39-3b5e-4f7c-9a52-8d4f0e7c2a11",
          toolUseId: "toolu_01InviteTests",
          toolName: "Bash",
          title: "Iris wants to run a command",
          input: { command: "pnpm test src/invites" },
          askedAt: 3_000,
        },
      ],
    },
  });

  const call =
    container.querySelector('[data-call-id="toolu_01InviteTests"]') ?? assert.fail("the held call");

  assert.ok(call.textContent?.includes("Waiting for approval"));

  const allow =
    [...container.querySelectorAll("button")].find((each) => each.textContent === "Allow") ??
    assert.fail("Allow");

  await act(async () => allow.click());
  await settleQueries();

  assert.deepEqual(answered, [{ answer: "allow" }]);
});

test("Retry on a refused message whose file ids this window no longer keeps sends it again with its files, from the host's record", async () => {
  // Note that the host still holds the refused message with its file, as it does once the tab that sent it closed and opened again.
  const { container, sent, carried } = await drawChat([row("ask", 1, "What first?", DEAN)], {
    sending: [
      {
        clientKey: "a3c5e1f0-6b2d-4e8a-9c71-2f4d8b6a0e93",
        text: "Here is the invite mock.",
        attachments: [{ name: "invite.png", mediaType: "image/png", data: "aW52aXRl" }],
        sentAt: 2_000,
        sentBy: DEAN.userId,
        refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      },
    ],
  });

  await act(async () => pressWords(container, "Retry"));
  await settleQueries();

  assert.deepEqual(sent, ["Here is the invite mock."]);
  assert.deepEqual(carried, [["invite.png"]]);
});
