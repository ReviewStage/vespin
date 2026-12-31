// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_CALL_FAILURE,
  type AgentAgentAnswer,
  type AgentCallFailure,
} from "@repo/features/agent-view";
import {
  AGENT_BRIEF,
  AGENT_FAILURE,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentMessageReaction,
  type AgentStatus,
  type AgentSummary,
  type AgentTranscriptMessage,
  type MessageComment,
} from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { mp4Bytes } from "@repo/wire/testing";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART } from "@repo/wire/ui-messages";
import { Effect } from "effect";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { messageFormatted } from "../message-clipboard.js";
import { fakeActPort, fakeActPortCalls, fakeAppBridge } from "../testing/app-bridge.js";
import { handState, type ListedAppState, stateWith } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { ToastHost } from "../toast-host.js";
import { AgentTab } from "./agent-tab.js";
import { ForwardProvider } from "./forward-message.js";
import type { MessageSender } from "./use-agent-composer.js";

function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
    each.textContent?.startsWith(label),
  );

  assert.ok(item, `the menu offers ${label}`);

  return item;
}

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const KEY = "d16fbf9e-8c7d-42d0-9abb-be91cf7d8076";

const WORKSPACE = {
  id: "workspace-stage",
  slug: "stage",
  name: "Stage",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
} as const;

const PRESSED_AT = Date.parse("2026-10-30T15:42:00Z");

const AGENT_SUMMARY: AgentSummary = {
  id: AGENT,
  taskId: TASK,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Fix the tile",
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  brief: AGENT_BRIEF.DESCRIPTION,
};

const MESSAGES: readonly AgentTranscriptMessage[] = [
  { id: "plan", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "# Fix the tile" }] },
  {
    id: "turn-1",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, { type: "text", text: "Looking at the tile." }],
    startedAt: 2_000,
    finishedAt: 80_000,
  },
];

const TAKEN: AgentAgentAnswer = {
  agent: {
    id: AGENT,
    taskId: TASK,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: null,
    createdAt: 1_000,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
  },
};

const roots: Root[] = [];
let laid: HTMLStyleElement | undefined;

beforeAll(() => Effect.runPromise(editorBundleLanded));

let flagsOff: () => void = () => undefined;

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  laid?.remove();
  laid = undefined;

  for (const root of roots.splice(0)) act(() => root.unmount());
  flagsOff();
  flagsOff = () => undefined;
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function drawnTab(
  later: readonly AgentTranscriptMessage[],
  agent = AGENT_SUMMARY,
  statuses: readonly [AgentStatus, AgentStatus] = [AGENT_STATUS.COMPLETED, AGENT_STATUS.COMPLETED],
  state?: Partial<ListedAppState>,
  readOnly = false,
  reactions: readonly AgentMessageReaction[] = [],
  around: (tab: ReactNode) => ReactNode = (tab) => tab,
) {
  fakeAppBridge({});

  if (state !== undefined) handState({}, state);
  const answers: ((answer: AgentAgentAnswer) => void)[] = [];

  const sent: Pick<
    Parameters<MessageSender>[1],
    "text" | "clientKey" | "attachments" | "comment"
  >[] = [];

  let release: () => void = () => undefined;

  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  const page = (messages: readonly AgentTranscriptMessage[], status: AgentStatus) => ({
    messages: [...messages],
    cursor: "2:0",
    status,
    title: null,
    reactions: [...reactions],
  });

  pushedTranscripts(
    () => [page(MESSAGES, statuses[0]), page([...MESSAGES, ...later], statuses[1])],
    {
      page: 1,
      release: released,
    },
  );

  const control = agentsControl({
    agents: [agent],
    onMessage: (_agentId, { text, clientKey, attachments, comment }) => {
      sent.push({
        text,
        clientKey,
        ...(attachments === undefined ? undefined : { attachments }),
        ...(comment === undefined ? undefined : { comment }),
      });

      return new Promise((resolve) => answers.push(resolve));
    },
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  let drawn = agent;

  const draw = (open: boolean) =>
    act(async () =>
      root.render(
        withQueryClient(
          createElement(
            "div",
            null,
            open
              ? around(
                  createElement(AgentTab, {
                    agent: drawn,
                    control,
                    shown: true,
                    readOnly,
                    onOpenSubagent: () => undefined,
                    onOpenTarget: () => undefined,
                    onHeld: () => undefined,
                  }),
                )
              : null,
            createElement(ToastHost),
          ),
        ),
      ),
    );

  await draw(true);
  await settle();

  return {
    container,
    sent,
    send: async (words: string) => {
      typeInComposer(container, words);
      pressInComposer(container, "Enter");
      await settle();
    },
    sendComment: async (text: string, comment: MessageComment) => {
      act(() => void control.onMessage(AGENT, { text, clientKey: crypto.randomUUID(), comment }));
      await settle();
    },
    paste: async (
      files: readonly File[],
      words = "",
      flavors: ReadonlyMap<string, string> = new Map(),
    ) => {
      const pasting = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
        clipboardData: {
          files,
          types: files.length === 0 ? ["text/plain", ...flavors.keys()] : ["Files"],
          getData: (type: string) => flavors.get(type) ?? (type === "text/plain" ? words : ""),
        },
      });

      act(() => void composerEditor(container).dispatchEvent(pasting));

      for (let turn = 0; turn < 8; turn += 1) {
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      }

      await settle();
    },
    answer: async (index: number, answer: AgentAgentAnswer) => {
      act(() => answers[index]?.(answer));
      await settle();
    },
    landRow: async () => {
      release();
      await settle();
    },
    close: async () => {
      await draw(false);
      await settle();
    },
    open: async () => {
      await draw(true);
      await settle();
    },
    row: async (next: AgentSummary) => {
      drawn = next;
      await draw(true);
      await settle();
    },
    archive: async () => {
      drawn = { ...agent, archivedAt: 5 };
      await draw(true);
      await settle();
    },
    pick: async (words: string, label: string) => {
      const [line] = [...container.querySelectorAll<HTMLElement>(".is-user")].filter((each) =>
        each.textContent?.includes(words),
      );

      const mark =
        line?.querySelector<HTMLElement>(".ui-message-not-sent") ??
        assert.fail("the line says it was not sent");

      await act(
        async () =>
          void mark.dispatchEvent(
            new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
          ),
      );
      await act(async () => menuItem(label).click());
      await settle();
    },
    lines: (words: string) =>
      [...container.querySelectorAll<HTMLElement>(".is-user")].filter((each) =>
        each.textContent?.includes(words),
      ),
  };
}

function rowOf(line: HTMLElement | undefined): Element {
  return line?.closest("[data-row-key]") ?? assert.fail("the line is drawn in a row of the list");
}

test("a message sent stands in the transcript at once with its time, the box empty and taking words, and its row lands in its place, drawn once, before the send answers", async () => {
  vi.spyOn(crypto, "randomUUID").mockReturnValue(KEY);
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);

  const row: AgentTranscriptMessage = {
    id: "row-1",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Now the dark variant." }],
    clientId: sentLineId(KEY),
    sentAt: 90_000,
  };

  const tab = await drawnTab([row]);
  await tab.send("Now the dark variant.");

  const editor = composerEditor(tab.container);
  assert.equal(editor.textContent, "");
  assert.equal(editor.getAttribute("aria-disabled"), null, "the box takes words");
  assert.equal(document.activeElement, editor, "and keeps the caret");
  const [pending] = tab.lines("Now the dark variant.");
  const drawnAt = rowOf(pending);
  assert.equal(
    drawnAt.querySelector("time")?.getAttribute("datetime"),
    new Date(PRESSED_AT).toISOString(),
    "the press's time stands under it before its row lands",
  );

  await tab.landRow();
  const landed = tab.lines("Now the dark variant.");
  assert.equal(landed.length, 1, "the row takes the line's place rather than standing beside it");
  assert.ok(rowOf(landed[0]) === drawnAt, "in the same row of the list");

  await tab.answer(0, TAKEN);
  assert.equal(tab.lines("Now the dark variant.").length, 1);
});

function statusOf(line: HTMLElement | undefined): string | null | undefined {
  return line?.querySelector('.ui-message-not-sent [role="alert"]')?.textContent;
}

test("a message refused stays where it went, marked Not sent, the box empty, and its menu's Try again sends it again under its key as the newest line", async () => {
  const tab = await drawnTab([]);
  await tab.send("Rebase on main");
  await tab.send("Then fix CI");

  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  assert.equal(
    composerEditor(tab.container).textContent,
    "",
    "the words never come back into the box",
  );
  assert.equal(statusOf(tab.lines("Rebase on main")[0]), "Not sent");
  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Then fix CI"],
    "the line behind it still goes",
  );
  await tab.answer(1, TAKEN);

  await tab.pick("Rebase on main", "Try again");
  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Then fix CI", "Rebase on main"],
  );
  assert.equal(tab.sent[2]?.clientKey, tab.sent[0]?.clientKey);
  const order = [...tab.container.querySelectorAll(".is-user")].map((each) => each.textContent);
  assert.ok(
    order.findIndex((words) => words?.includes("Rebase on main")) >
      order.findIndex((words) => words?.includes("Then fix CI")),
    "the line tried again stands last",
  );
  assert.equal(statusOf(tab.lines("Rebase on main")[0]), undefined, "and is on its way again");
});

test("a refused comment sent again on Try again keeps the comment it carried", async () => {
  const tab = await drawnTab([]);
  const comment = { title: "Pricing page", words: "Make this heading smaller" };
  await tab.sendComment("Make this heading smaller", comment);
  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  await tab.pick("Make this heading smaller", "Try again");

  expect(tab.sent.map((each) => each.comment)).toEqual([comment, comment]);
});

test("a refused message carrying a video sent by upload sends the same upload again on Try again, and names the file only where its upload was not kept", async () => {
  const tab = await drawnTab([]);
  const video = new Uint8Array(4_000_000);
  video.set(mp4Bytes(4, 3));

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: () =>
      Promise.resolve({ upload: "signed-upload", url: "https://blob.test/put", headers: {} }),
  });

  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
  await tab.paste([new File([video], "Screen Recording.mov", { type: "video/quicktime" })]);
  await tab.send("Watch the recording");
  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  await tab.pick("Watch the recording", "Try again");

  const upload = {
    name: "Screen Recording.mov",
    mediaType: "video/mp4",
    upload: "signed-upload",
    byteCount: video.byteLength,
  };

  assert.deepEqual(
    tab.sent.map((each) => each.attachments),
    [[upload], [upload]],
  );

  const why = async (at: number, failure: AgentCallFailure) => {
    await tab.answer(at, { failure });

    return tab.lines("Watch the recording")[0]?.textContent ?? "";
  };

  const refusedChoice = await why(1, AGENT_CALL_FAILURE.INVALID_CHOICE);
  assert.ok(refusedChoice.includes("The message could not be sent."), refusedChoice);
  assert.ok(
    !refusedChoice.includes("couldn't be uploaded"),
    "a refused choice never blames the upload",
  );

  await tab.pick("Watch the recording", "Try again");
  const lostUpload = await why(2, AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT);
  assert.ok(lostUpload.includes("Screen Recording.mov couldn't be uploaded."), lostUpload);
});

test("Edit takes a message that did not go back into the box, ahead of the words written since, and lets its line go", async () => {
  const tab = await drawnTab([]);
  await tab.send("Rebase on main");
  typeInComposer(tab.container, "Then fix CI");

  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  await tab.pick("Rebase on main", "Edit");
  assert.equal(tab.lines("Rebase on main").length, 0, "the line is gone");
  pressInComposer(tab.container, "Enter");
  await settle();

  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Rebase on main\n\nThen fix CI"],
  );
  assert.notEqual(tab.sent[1]?.clientKey, tab.sent[0]?.clientKey, "as a message of its own");
});

test("a file pasted over the whole message stands as a chip in its words, and words pasted over the whole message send without it", async () => {
  const tab = await drawnTab([]);
  const editor = composerEditor(tab.container);
  const selectAll = () => act(() => void editor.editor?.commands.selectAll());

  typeInComposer(tab.container, "Old words");
  selectAll();
  await tab.paste([new File(["# Notes"], "notes.md", { type: "text/markdown" })]);

  assert.ok(editor.textContent?.includes("notes.md"), "the file stands in the words");
  assert.equal(
    tab.container.querySelector('[aria-label="Attached files"]:not([hidden])'),
    null,
    "and nowhere beside them",
  );

  selectAll();
  await tab.paste([], "Fresh words");
  pressInComposer(tab.container, "Enter");
  await settle();

  assert.deepEqual(tab.sent, [{ text: "Fresh words", clientKey: tab.sent[0]?.clientKey }]);
});

test("words pasted with carriage-return line breaks send on their own lines, their indentation kept", async () => {
  const tab = await drawnTab([]);

  await tab.paste([], "Ada:\r\tCan you set it up?\r\rBot:\r\tI can.");
  pressInComposer(tab.container, "Enter");
  await settle();

  expect(tab.sent.map((each) => each.text)).toEqual([
    "Ada:\n\tCan you set it up?\n\nBot:\n\tI can.",
  ]);
});

test("words copied from a line with a chip paste back into the box as that chip, and read as plain words elsewhere", async () => {
  await loadMarkdown();
  const digest = `https://vespin.dev/stage/agent/${AGENT}`;
  const task = `https://vespin.dev/stage/task/${TASK}`;
  const written = `Ask [@Digest](${digest}) about [the tile](${task})`;

  const listed = stateWith({}, {}).tasks;

  const tab = await drawnTab(
    [
      {
        id: "turn-2",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [{ type: "step-start" }, { type: "text", text: written }],
        startedAt: 81_000,
        finishedAt: 82_000,
      },
    ],
    AGENT_SUMMARY,
    [AGENT_STATUS.COMPLETED, AGENT_STATUS.COMPLETED],
    {
      tasks: {
        ...listed,
        listed: true,
        listStatus: TASKS_READ.READY,
        workspaces: [WORKSPACE],
        workspacesStatus: TASKS_READ.READY,
        taskAgents: [
          { ...AGENT_SUMMARY, title: "Digest", workspaceId: WORKSPACE.id, repository: null },
        ],
      },
    },
  );

  await tab.landRow();

  const words =
    tab.container.querySelector(".ui-inline-ref")?.closest("p") ?? assert.fail("the chip is drawn");

  const range = document.createRange();
  range.selectNodeContents(words);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
  const copied = new Map<string, string>();

  const copying = Object.assign(new Event("copy", { bubbles: true, cancelable: true }), {
    clipboardData: {
      setData: (type: string, data: string) => void copied.set(type, data),
      getData: (type: string) => copied.get(type) ?? "",
    },
  });

  act(() => void words.dispatchEvent(copying));

  expect(copied.get("text/plain")).toBe("Ask Digest about the tile");

  await tab.paste([], copied.get("text/plain"), copied);
  pressInComposer(tab.container, "Enter");
  await settle();

  expect(tab.sent.map((each) => each.text)).toEqual([
    `Ask [@Digest](${digest}) about [@the tile](${task})`,
  ]);
});

test("pasting without formatting into the box takes the words and leaves their Markdown and links", async () => {
  const task = "https://vespin.dev/stage/task/2f0d2c0e-8f0e-4a53-9a7e-0d6c1f3b5a11";
  const tab = await drawnTab([]);
  await tab.landRow();

  const pastePlain = async (words: string, flavors?: ReadonlyMap<string, string>) => {
    pressInComposer(tab.container, "v", { metaKey: true, shiftKey: true });
    await tab.paste([], words, flavors);
    expect(composerEditor(tab.container).querySelector("strong, [data-chip]")).toBeNull();
    pressInComposer(tab.container, "Enter");
    await settle();
  };

  await pastePlain(
    "Ship main tonight",
    new Map([
      ["text/html", "<p>Ship <strong>main</strong> tonight</p>"],
      ["application/x-vespin-markdown", "Ship **main** tonight"],
    ]),
  );
  await pastePlain(task);

  expect(tab.sent.map((each) => each.text)).toEqual(["Ship main tonight", task]);
});

test("a formatted message copied whole pastes back into the box as its Markdown, its file a chip again", async () => {
  const words = "## Plan\n\n- **Ship** `main`\n- See [File: notes.md]\n\n```ts\nrun();\n```";
  const notes = { mediaType: "text/markdown", data: btoa("# Notes") };
  const copied = messageFormatted(words, new Map([["notes.md", notes]]));
  const tab = await drawnTab([]);
  await tab.landRow();
  await tab.paste([], copied.text, new Map([["text/html", copied.html]]));

  pressInComposer(tab.container, "Enter");
  await settle();

  expect(tab.sent).toEqual([
    expect.objectContaining({
      text: words,
      attachments: [expect.objectContaining({ name: "notes.md", data: notes.data })],
    }),
  ]);
});

test("a copied message edited in another app pastes as it now reads, not as it was copied", async () => {
  const copied = messageFormatted("Ship **main** tonight", new Map());
  const edited = `${copied.html.replace("tonight</p>", "tomorrow</p>")}<p>And tell Ada</p>`;
  const tab = await drawnTab([]);
  await tab.landRow();
  await tab.paste([], "", new Map([["text/html", edited]]));
  pressInComposer(tab.container, "Enter");
  await settle();

  expect(tab.sent.map((each) => each.text)).toEqual([
    expect.stringMatching(/^Ship \*\*main\*\* tomorrow\s+And tell Ada$/u),
  ]);
});

test.each([
  ["a space removed", "Ship tonight", "Ship tonight", "Shiptonight", "Shiptonight"],
  [
    "a link moved",
    "[notes](https://a.example)",
    "https://a.example",
    "https://b.example",
    "[notes](https://b.example)",
  ],
  ["bold taken off", "Ship **main**", "<strong>main</strong>", "main", "Ship main"],
  [
    "bold moved to a like word",
    "**x** x",
    "<strong>x</strong> x",
    "x <strong>x</strong>",
    "x **x**",
  ],
  [
    "a mention moved",
    "[@Due](mention://date/2026-12-23)",
    'data-target="mention://date/2026-12-23"',
    'data-target="mention://date/2026-12-24"',
    "[@Due](mention://date/2026-12-24)",
  ],
])("a copied message pastes as edited with %s", async (_edit, words, from, to, expected) => {
  const copied = messageFormatted(words, new Map()).html;
  const body = copied.indexOf("<p>");
  const edited = copied.slice(0, body) + copied.slice(body).replace(from, to);
  const tab = await drawnTab([]);
  await tab.landRow();
  await tab.paste([], "", new Map([["text/html", edited]]));
  pressInComposer(tab.container, "Enter");
  await settle();

  expect(tab.sent.map((each) => each.text.trim())).toEqual([expected]);
});

test("a turn held for an offline Mac draws its banner and no working line, offering Cancel only where the transcript can be written to", async () => {
  const held: AgentSummary = {
    ...AGENT_SUMMARY,
    status: AGENT_STATUS.RUNNING,
    mac: { name: "Studio" },
    turn: { id: KEY, queuedAt: 90_000, status: TURN_STATUS.QUEUED, waitsOnDevice: true },
  };

  for (const readOnly of [false, true]) {
    const { container } = await drawnTab(
      [],
      held,
      [AGENT_STATUS.RUNNING, AGENT_STATUS.RUNNING],
      undefined,
      readOnly,
    );

    const cancels = [...container.querySelectorAll("button")].filter(
      (each) => each.textContent === "Cancel",
    );

    assert.match(container.textContent ?? "", /Waiting for Studio to come online/u);
    assert.equal(container.querySelector("[data-working]"), null);
    assert.equal(cancels.length, readOnly ? 0 : 1);
  }
});

test("a turn that stops at a usage limit right after a failover says both", async () => {
  const stopped: AgentSummary = {
    ...AGENT_SUMMARY,
    status: AGENT_STATUS.FAILED,
    turnId: "turn-2",
    turn: {
      id: "turn-2",
      queuedAt: 90_000,
      status: TURN_STATUS.FAILED,
      failure: AGENT_FAILURE.PLAN_LIMIT,
    },
  };

  const failover: AgentTranscriptMessage = {
    id: "turn-2",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      {
        type: USAGE_LIMIT_PART,
        data: {
          agent: USAGE_LIMIT_AGENT.CLAUDE,
          resetsAt: null,
          moved: { from: "Ultra", to: "API key" },
        },
      },
    ],
    startedAt: 90_000,
    finishedAt: 95_000,
  };

  const tab = await drawnTab([failover], stopped, [AGENT_STATUS.FAILED, AGENT_STATUS.FAILED]);
  await tab.landRow();

  expect(tab.container.textContent).toContain("Ultra hit its limit. Continued on API key.");
  expect(tab.container.textContent).toContain(
    "Claude plan hit its limit. Send a message to continue.",
  );
});

test("a turn held at a usage limit says so in its dock alone, and its work keeps its place in the transcript", async () => {
  const resetsAt = Date.now() + 60 * 60_000;

  const held: AgentSummary = {
    ...AGENT_SUMMARY,
    status: AGENT_STATUS.RUNNING,
    turnId: "turn-2",
    turn: { id: "turn-2", queuedAt: 90_000, status: TURN_STATUS.PAUSED, waitsUntil: resetsAt },
  };

  const hold = { type: USAGE_LIMIT_PART, data: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt } };

  for (const said of [[], [{ type: "text", text: "Read the tile." }]]) {
    const turn: AgentTranscriptMessage = {
      id: "turn-2",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "step-start" }, ...said, hold],
      startedAt: 90_000,
    };

    const tab = await drawnTab([turn], held, [AGENT_STATUS.RUNNING, AGENT_STATUS.RUNNING]);
    await tab.landRow();

    expect(tab.container.querySelector("[data-usage-limit]")).toBeNull();
    expect(tab.container.textContent).not.toContain("hit its limit");
    expect(tab.container.querySelector(".usage-hold-dock")?.textContent).toContain(
      "Claude at usage limit. Resets ",
    );
    expect(tab.container.querySelectorAll('[data-message-id="turn-2"]')).toHaveLength(said.length);
  }
});

test("a turn that drew only a notice has no foot, where one that said something keeps its own", async () => {
  const notice = { type: "data-compacted", data: { tokensBefore: 120_000 } };

  const turn = (id: string, parts: AgentTranscriptMessage["parts"]): AgentTranscriptMessage => ({
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts,
    startedAt: 90_000,
    finishedAt: 95_000,
  });

  const tab = await drawnTab([
    turn("notice-only", [{ type: "step-start" }, notice]),
    turn("notice-and-words", [notice, { type: "text", text: "Read the tile." }]),
  ]);

  await tab.landRow();

  const foot = (id: string) =>
    tab.container.querySelector(`[data-message-id="${id}"] [data-turn-foot]`);

  expect(tab.container.querySelector('[data-message-id="notice-only"]')?.textContent).toContain(
    "Compacted the conversation",
  );
  expect(foot("notice-only")).toBeNull();
  expect(foot("notice-and-words")).not.toBeNull();
});

test("a message from another agent draws the reaction this agent gave it", async () => {
  const lineId = "9a3f1c52-7f0e-4a75-9d8b-2f1f6f0c7e11";

  const received: AgentTranscriptMessage = {
    id: "row-received",
    clientId: lineId,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "The digest is out." }],
    metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
    sentAt: 90_000,
    sentBy: { name: "Weekly digest", agent: true, agentId: "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5" },
  };

  const tab = await drawnTab([received], undefined, undefined, undefined, false, [
    {
      messageId: lineId,
      kind: "thumbsup",
      emoji: "👍",
      agentId: AGENT,
      name: "Fix the tile",
      model: AGENT_SUMMARY.model,
    },
  ]);

  await tab.landRow();

  const line = tab.container.querySelector("[data-agent-message]");
  expect(line?.textContent).toContain("The digest is out.");
  const reactions = line?.querySelector('[aria-label="Reactions"]');

  for (const drum of reactions?.querySelectorAll(`[${FIND_SKIP_ATTRIBUTE}]`) ?? []) drum.remove();

  expect(reactions?.textContent).toBe("👍1");
});

async function forwardingTab() {
  const typed: AgentTranscriptMessage = {
    id: "row-typed",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Now the dark variant." }],
    metadata: { channel: MESSAGE_CHANNEL.TYPED },
    sentBy: { name: "Dean Stratakos", userId: "user-dean" },
    sentAt: 90_000,
  };

  const wakeup: AgentTranscriptMessage = {
    id: "row-wakeup",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Read the checks." }],
    metadata: { channel: MESSAGE_CHANNEL.APP },
    sentBy: { name: "Vespin", kind: AGENT_SENDER.APP },
    sentAt: 91_000,
  };

  const tab = await drawnTab(
    [typed, wakeup],
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (drawn) =>
      createElement(LinkWorkspaceProvider, {
        value: "stage",
        children: createElement(ForwardProvider, { readerId: undefined, children: drawn }),
      }),
  );

  await tab.landRow();

  const previewed: string[] = [];
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: ({ messageId }) => {
      previewed.push(messageId);

      return Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
    },
  });

  const line = (id: string) =>
    tab.container.querySelector<HTMLElement>(`[data-message-id="${id}"]`) ??
    assert.fail(`${id} is drawn`);

  const hover = (id: string) =>
    act(async () => void line(id).dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));

  const bar = async (id: string) => {
    await hover(id);

    expect(line(id).querySelector('button[aria-label="Forward"]')).toBeNull();

    return line(id).querySelector<HTMLElement>('button[aria-label="Message actions"]') ?? undefined;
  };

  const rightClick = async (id: string) => {
    await act(
      async () =>
        void line(id).dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        ),
    );
  };

  const dialogOpen = () => document.querySelector("[role=dialog]") !== null;

  const dismissed = async () => {
    const cancel = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find(
      (button) => button.textContent === "Cancel",
    );

    await act(async () => cancel?.click());
    await settle();
  };

  const pressF = async () => {
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "f", code: "KeyF", bubbles: true, cancelable: true }),
      );
    });
    await settle();
  };

  return { previewed, hover, bar, rightClick, dialogOpen, dismissed, pressF };
}

test("the agent's reply and a member's message forward from the ⋯ menu, the right-click menu, and F, and a line the app wrote does not", async () => {
  flagsOff = installFlagClient(fixtureFlagClient([FEATURE_FLAG.MESSAGE_FORWARDING]));

  const { previewed, hover, bar, rightClick, dialogOpen, dismissed, pressF } =
    await forwardingTab();

  expect(await bar("row-wakeup")).toBeUndefined();

  for (const id of ["turn-1", "row-typed"]) {
    previewed.length = 0;
    const button = (await bar(id)) ?? assert.fail(`${id} has a ⋯ menu`);
    await act(async () => button.click());
    await act(async () => menuItem("Forward").click());
    await settle();
    expect({ open: dialogOpen(), previewed }).toEqual({ open: true, previewed: [id] });
    await dismissed();

    await rightClick(id);
    await act(async () => menuItem("Forward").click());
    await settle();
    expect(dialogOpen()).toBe(true);
    await dismissed();
  }

  await hover("turn-1");
  await pressF();
  expect(dialogOpen()).toBe(true);
  await dismissed();

  await rightClick("row-wakeup");
  expect(document.querySelector('[role="menuitem"]')).toBeNull();
});

test.each([
  { flag: "off", client: fixtureFlagClient() },
  { flag: "not answered yet", client: undefined },
])(
  "with the message-forwarding flag $flag, a transcript message has no ⋯ menu and no right-click menu, and F opens nothing",
  async ({ client }) => {
    if (client !== undefined) flagsOff = installFlagClient(client);
    const { previewed, bar, rightClick, dialogOpen, pressF } = await forwardingTab();

    for (const id of ["turn-1", "row-typed"]) {
      expect(await bar(id)).toBeUndefined();
      await pressF();
      await rightClick(id);
      expect(document.querySelector('[role="menuitem"]')).toBeNull();
    }

    expect({ open: dialogOpen(), previewed }).toEqual({ open: false, previewed: [] });
  },
);
