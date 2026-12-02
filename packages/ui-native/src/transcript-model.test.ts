import assert from "node:assert/strict";
import { agentParts, WHOLE_PART } from "@repo/features/agent-parts";
import { dockedTodos, newestTodos, taskTodos } from "@repo/features/agent-todos";
import { CURSOR_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BRIEF,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  CHECK_SUMMARY,
  PART_CUT_FIELD,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import { PULL_REQUEST_MARK_QUEUED } from "@repo/features/pull-request-model";
import { TOOL_BLOCK } from "@repo/features/tool-call-block";
import { todosListView } from "@repo/features/tool-call-model";
import {
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  START_LINE_BRIEF,
  type WireRecord,
} from "@repo/wire";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART } from "@repo/wire/ui-messages";
import { describe, expect, it } from "vitest";
import {
  CALL_GROUP_PLACE,
  CALL_STANDING,
  CARD_LEAD,
  chatCardPictures,
  drawnCallIds,
  managerChatItems,
  managerThreadItems,
  NO_TOGGLES,
  openCuts,
  rowsNear,
  SHOWN_MEDIA,
  shownFiles,
  shownMediaIds,
  standsUnderWriter,
  standsUsagePause,
  TRANSCRIPT_ITEM,
  TRANSCRIPT_NOTICE,
  type TranscriptItem,
  type TranscriptToggles,
  toggledAt,
  transcriptItems,
  transcriptOriginOf,
  withEndLine,
  withSending,
  withWaitingLine,
  workerTranscriptItems,
} from "./transcript-model.js";

const PICTURE = { id: "picture-1", mediaType: "image/png", width: 320, height: 180, byteCount: 10 };
const SHOT = "data:image/png;base64,iVBORw0KGgo=";
const CLIP = { id: "clip-1", mediaType: "audio/mpeg", width: 0, height: 0, byteCount: 10 };

/** The toggles with the `nth` item of `kind` among `items` turned, as a press on its line turns it. */
function pressed(
  toggles: TranscriptToggles,
  items: readonly TranscriptItem[],
  kind: TranscriptItem["kind"],
  nth = 0,
): TranscriptToggles {
  const item = items.filter((each) => each.kind === kind)[nth];

  if (item === undefined) throw new Error(`No ${kind} item ${nth} to press.`);

  return toggledAt(toggles, item);
}

describe("transcriptItems", () => {
  it("draws what the agent showed under the turn, a sound clip played rather than drawn", () => {
    const items = transcriptItems(
      [
        {
          id: "ask",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Show me the dialog." }],
        },
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "reasoning", text: "A private thought." },
            {
              type: "tool-show_image",
              toolCallId: "shots",
              state: "output-available",
              input: {
                images: [
                  { path: "/shots/dialog.png", caption: "The dialog" },
                  { path: "/sounds/chime.mp3", caption: "The chime" },
                ],
              },
              output: { status: "accepted", pictures: [PICTURE, CLIP] },
            },
            { type: "text", text: "Here it is." },
          ],
          finishedAt: 1,
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    expect(items.map((item) => item.kind)).toEqual([
      TRANSCRIPT_ITEM.SAID,
      TRANSCRIPT_ITEM.THOUGHT,
      TRANSCRIPT_ITEM.MEDIA,
      TRANSCRIPT_ITEM.WORDS,
    ]);
    expect(items[2]).toMatchObject({
      media: [
        { id: "picture-1", caption: "The dialog", label: "The dialog", kind: SHOWN_MEDIA.PICTURE },
        { id: "clip-1", caption: "The chime", label: "The chime", kind: SHOWN_MEDIA.AUDIO },
      ],
    });
  });

  // A set shown whose pictures were not kept drew nothing at all, its call vanishing whole.
  it("stands each picture a shown set did not keep in its place, as one still on its way, rather than leaving the set out", () => {
    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            {
              type: "tool-show_media",
              toolCallId: "shots",
              state: "output-available",
              input: { images: [{ path: "/shots/dialog.png", caption: "The dialog" }] },
              output: { status: "accepted", pictures: [] },
            },
          ],
          finishedAt: 1,
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    expect(items).toMatchObject([
      {
        kind: TRANSCRIPT_ITEM.MEDIA,
        media: [
          { id: undefined, caption: "The dialog", label: "The dialog", kind: SHOWN_MEDIA.PICTURE },
        ],
      },
    ]);
  });

  // An opened call that was given nothing and answered nothing to draw stood as padding alone.
  it("says an opened call answered nothing where its body would hold no block, and nothing while it still runs", () => {
    const call = (state: string) => ({
      id: "work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "tool-lookup", toolCallId: "look", state, input: {}, output: { ok: true } }],
    });

    const opened = (state: string) =>
      transcriptItems([call(state)], {
        writing: false,
        readerId: undefined,
        toggles: { ...NO_TOGGLES, calls: new Set(["look"]) },
        now: 2,
        pullRequests: [],
      }).find((item) => item.kind === TRANSCRIPT_ITEM.CALL);

    expect(opened("output-available")).toMatchObject({
      body: [{ title: "Output", text: "No output" }],
    });
    expect(opened("input-available")).toMatchObject({ body: [] });
  });

  it("draws Claude Code's task calls as the to-do list each left, the newest live only while the agent writes", () => {
    const work = {
      id: "work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-TaskCreate",
          toolCallId: "create",
          state: "output-available",
          input: { subject: "Resend the invite" },
          output: "Task #1 created successfully: Resend the invite",
        },
        { type: "text", text: "Starting on it." },
        {
          type: "tool-TaskUpdate",
          toolCallId: "update",
          state: "output-available",
          input: { taskId: "1", status: "in_progress" },
          output: "Updated task #1 status",
        },
      ],
      finishedAt: 1,
    };

    const reading = { readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] };
    const writing = transcriptItems([work], { ...reading, writing: true });
    const stopped = transcriptItems([work], { ...reading, writing: false });

    expect(writing.filter((item) => item.kind === TRANSCRIPT_ITEM.TODOS)).toMatchObject([
      {
        callId: "create",
        summary: "0 of 1 done",
        todos: [{ content: "Resend the invite", status: "pending" }],
        live: false,
      },
      {
        callId: "update",
        summary: "0 of 1 done",
        todos: [{ content: "Resend the invite", status: "in_progress" }],
        live: true,
      },
    ]);
    expect(stopped.filter((item) => item.kind === TRANSCRIPT_ITEM.TODOS && item.live)).toEqual([]);
  });

  it("keeps Cursor's latest checklist without counting a canceled item as done", () => {
    const cursorWrite = (toolCallId: string, todos: readonly WireRecord[]) => ({
      type: `tool-${CURSOR_TOOL.UPDATE_TODOS}`,
      toolCallId,
      state: "output-available",
      input: { todos },
      output: { todos, totalCount: todos.length },
    });

    const message: AgentTranscriptMessage = {
      id: "turn",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        cursorWrite("older", [
          { content: "Add tests", status: "inProgress" },
          { content: "Capture an optional screenshot", status: "pending" },
        ]),
        cursorWrite("final", [
          { content: "Add tests", status: "completed" },
          { content: "Capture an optional screenshot", status: "cancelled" },
        ]),
      ],
    };

    const standing = newestTodos([message], taskTodos([message]));
    assert.deepEqual(standing, {
      callId: "final",
      todos: [
        { content: "Add tests", status: "done" },
        { content: "Capture an optional screenshot", status: "canceled" },
      ],
    });
    expect(dockedTodos(standing, true)).toBeUndefined();
    const view = todosListView(standing.todos);
    expect(view.subject).toBe("1 of 2 done");
    expect(view.input).toEqual({
      kind: TOOL_BLOCK.TEXT,
      text: "- [x] Add tests\n- Capture an optional screenshot (canceled)",
    });
  });

  it("draws a worker the usage limit stopped with the limit's card in its answer's place, and offers a reset only on a Codex pause still standing", () => {
    const now = new Date(2026, 10, 27, 15, 0).getTime();
    const stopped = { agent: USAGE_LIMIT_AGENT.CODEX, resetsAt: null };

    const work = (resetsAt: number) => ({
      id: "work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-delegate",
          toolCallId: "worker",
          state: "output-available",
          input: { description: "Check the columns", task: "List the columns." },
          output: { usageLimit: stopped },
        },
        { type: USAGE_LIMIT_PART, data: stopped },
        { type: USAGE_LIMIT_PART, data: { agent: USAGE_LIMIT_AGENT.CODEX, resetsAt } },
      ],
      finishedAt: 1,
    });

    const reading = {
      writing: false,
      readerId: undefined,
      now,
      pullRequests: [],
      toggles: { ...NO_TOGGLES, calls: new Set(["worker"]) },
    };

    const paused = transcriptItems([work(now + 60 * 60_000)], reading);
    const resumed = transcriptItems([work(now - 60_000)], reading);

    const notices = paused.flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.NOTICE ? [item.notice] : [],
    );

    expect(paused.map((item) => item.kind)).toEqual([
      TRANSCRIPT_ITEM.WORKER,
      TRANSCRIPT_ITEM.NOTICE,
      TRANSCRIPT_ITEM.NOTICE,
      TRANSCRIPT_ITEM.NOTICE,
    ]);
    expect(paused[0]).toMatchObject({ body: [{ text: "List the columns." }] });
    expect(notices).toEqual([
      {
        kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
        title: "Codex usage limit reached",
        next: undefined,
        pause: false,
      },
      {
        kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
        title: "Codex usage limit reached",
        next: "Send a message to continue",
        pause: false,
      },
      {
        kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
        title: "Codex usage limit reached",
        next: "Resumes at 4:00 PM",
        pause: true,
      },
    ]);
    expect(standsUsagePause(paused)).toBe(true);
    expect(standsUsagePause(resumed)).toBe(false);
  });

  it("stands a computer call's window in its body once opened, never under its row, and reads it only then", () => {
    const work = {
      id: "work",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-computer",
          toolCallId: "read",
          state: "output-available",
          input: { action: "get_app_state", app: "Mail" },
          output: { status: "ran", app: { name: "Mail" }, kept: { picture: PICTURE } },
        },
      ],
      finishedAt: 1,
    };

    const reading = { writing: false, readerId: undefined, now: 2, pullRequests: [] };
    const closed = transcriptItems([work], { ...reading, toggles: NO_TOGGLES });

    const opened = transcriptItems([work], {
      ...reading,
      toggles: { ...NO_TOGGLES, calls: new Set(["read"]) },
    });

    expect(closed.map((item) => item.kind)).toEqual([TRANSCRIPT_ITEM.CALL]);
    expect(shownMediaIds(closed)).toEqual([]);
    expect(opened.map((item) => item.kind)).toEqual([TRANSCRIPT_ITEM.CALL]);
    expect(opened[0]).toMatchObject({
      answered: [{ id: "picture-1", label: "Mail", kind: SHOWN_MEDIA.PICTURE }],
    });
    expect(shownMediaIds(opened)).toEqual(["picture-1"]);
  });

  it("leads a computer call's row with its app's icon, lent from an earlier call on the app where it kept none, and reads it", () => {
    const icon = { ...PICTURE, id: "mail-icon", width: 64, height: 64 };

    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            {
              type: "tool-computer",
              toolCallId: "read",
              state: "output-available",
              input: { action: "get_app_state", app: "Mail" },
              output: { status: "ran", app: { name: "Mail", icon: { picture: icon } } },
            },
            {
              type: "tool-computer",
              toolCallId: "click",
              state: "input-available",
              input: { action: "click", app: "Mail", target: { element_index: 2 } },
            },
          ],
        },
      ],
      { writing: true, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    const calls = items.filter((item) => item.kind === TRANSCRIPT_ITEM.CALL);

    expect(calls.map((call) => [call.callId, call.appIcon])).toEqual([
      ["read", "mail-icon"],
      ["click", "mail-icon"],
    ]);
    expect(shownMediaIds(items)).toContain("mail-icon");
  });

  it("draws each picture a person's line carried as its chip in its words, one its words name where they name it and one they never named at their start, one kept apart read by its id, and its other files as chips under them", () => {
    const shot = "data:image/png;base64,iVBORw0KGgo=";

    const items = transcriptItems(
      [
        {
          id: "sent",
          role: MESSAGE_ROLE.USER,
          parts: [
            { type: "text", text: "The button is cut off in [Picture 1]." },
            { type: "file", mediaType: "image/png", filename: "bug.png", url: shot },
            {
              type: "file",
              mediaType: "text/markdown",
              filename: "notes.md",
              url: "data:text/markdown;base64,YQpiCg==",
            },
            { type: "file", mediaType: "application/pdf", filename: "plan.pdf", url: "" },
            {
              type: "file",
              mediaType: "text/plain",
              filename: "broken.txt",
              url: "data:text/plain;base64,%%%",
            },
            {
              type: "file",
              mediaType: "image/png",
              filename: "Picture 1",
              url: "data:image/png;base64,",
              providerMetadata: { app: { attachmentId: "picture-9" } },
            },
          ],
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    expect(items[0]).toMatchObject({
      kind: TRANSCRIPT_ITEM.SAID,
      words: "The button is cut off in [Picture 1].",
      drawn: "[File: bug.png] The button is cut off in [Picture 1].",
      pictures: [],
      wordPictures: new Map([
        ["bug.png", { key: "0", name: "bug.png", url: shot, pictureId: undefined }],
        ["Picture 1", { key: "4", name: "Picture 1", url: undefined, pictureId: "picture-9" }],
      ]),
      files: [
        { name: "notes.md", base64: "YQpiCg==", size: "2 lines" },
        { name: "plan.pdf", base64: undefined, size: undefined },
        { name: "broken.txt", base64: "%%%" },
      ],
    });
    expect(shownMediaIds(items)).toEqual(["picture-9"]);
  });

  it("opens an agent's turn under its head on its first row, saying when it began, again with no time where its words pick up after a line that reached it, and never over what the voice said on a call or a notice alone", () => {
    const items = transcriptItems(
      [
        { id: "ask", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "Go." }] },
        {
          id: "note",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Also the docs." }],
          arrivedIn: { journalId: "turn", afterStep: 1 },
        },
        {
          id: "turn",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "step-start" },
            { type: "text", text: "Looking." },
            { type: "step-start" },
            { type: "text", text: "Done." },
          ],
          startedAt: 0,
          finishedAt: 1,
        },
        {
          id: "voice",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "text", text: "Done, it says." }],
          metadata: {
            author: MESSAGE_AUTHOR.VOICE_MODEL,
            channel: MESSAGE_CHANNEL.VOICE,
            voice_session_id: "call-1",
          },
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 1, pullRequests: [] },
    );

    expect(
      items.flatMap((item) =>
        item.kind === TRANSCRIPT_ITEM.CALL_MARK
          ? []
          : [
              [
                item.kind,
                standsUnderWriter(item),
                item.opensTurn !== undefined,
                item.opensTurn?.stamp,
              ],
            ],
      ),
    ).toEqual([
      [TRANSCRIPT_ITEM.SAID, false, false, undefined],
      [TRANSCRIPT_ITEM.WORDS, true, true, expect.any(String)],
      [TRANSCRIPT_ITEM.SAID, false, false, undefined],
      [TRANSCRIPT_ITEM.WORDS, true, true, undefined],
      [TRANSCRIPT_ITEM.FOOT, true, false, undefined],
      [TRANSCRIPT_ITEM.WORDS, false, false, undefined],
      [TRANSCRIPT_ITEM.FOOT, false, false, undefined],
    ]);

    // A turn of a notice alone opens under no head, so its foot stands at the margin with it.
    const noticed = transcriptItems(
      [
        {
          id: "paused",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: USAGE_LIMIT_PART, data: { agent: USAGE_LIMIT_AGENT.CODEX, resetsAt: null } },
          ],
          startedAt: 0,
          finishedAt: 1,
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 1, pullRequests: [] },
    );

    expect(noticed.map((item) => item.kind)).toEqual([
      TRANSCRIPT_ITEM.NOTICE,
      TRANSCRIPT_ITEM.FOOT,
    ]);
    expect(noticed.filter(standsUnderWriter)).toEqual([]);
  });

  it("keeps each line's files apart where two lines reach one turn while it runs", () => {
    const note = (id: string, name: string) => ({
      id,
      role: MESSAGE_ROLE.USER,
      parts: [
        { type: "text" as const, text: id },
        {
          type: "file" as const,
          mediaType: "text/plain",
          filename: name,
          url: "data:text/plain;base64,YQ==",
        },
      ],
      arrivedIn: { journalId: "turn", afterStep: 1 },
    });

    const items = transcriptItems(
      [
        { id: "ask", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "Go." }] },
        note("first", "a.txt"),
        note("second", "b.txt"),
        {
          id: "turn",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "step-start" }, { type: "text", text: "Working." }],
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    expect(shownFiles(items).map(({ message, file }) => [message, file.name])).toEqual([
      ["first", "a.txt"],
      ["second", "b.txt"],
    ]);
  });

  it("opens an automation's transcript on its run's prompt, folded in its card under its first line until opened, from the automation and its pull request, with the pictures and files it carried, leaving later lines as sent", () => {
    const origin = transcriptOriginOf({
      automationId: undefined,
      automationName: "Morning triage",
      automationAddress: "https://vespin.dev/acme/automation/a1",
      run: {
        prompt: "Triage the new issues.",
        subject: {
          number: 42,
          title: "Crash on launch",
          url: "https://github.com/ada/relay/pull/42",
        },
        body: '{"event":"opened"}',
      },
    });

    const read = (toggles: TranscriptToggles) =>
      transcriptItems(
        [
          {
            id: "fired",
            role: MESSAGE_ROLE.USER,
            parts: [
              { type: "text", text: "Triage the new issues.\n\nFired by pull request #42." },
              { type: "file", mediaType: "image/png", filename: "crash.png", url: SHOT },
              {
                type: "file",
                mediaType: "text/plain",
                filename: "crash.log",
                url: "data:text/plain;base64,YQ==",
              },
            ],
          },
          { id: "later", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "Thanks." }] },
        ],
        { writing: false, readerId: undefined, toggles, now: 2, pullRequests: [], origin },
      );

    const items = read(NO_TOGGLES);

    expect(items).toMatchObject([
      {
        kind: TRANSCRIPT_ITEM.SAID,
        words: "Triage the new issues.",
        from: [
          { words: "Morning triage (deleted)", address: undefined },
          { words: "#42 Crash on launch", address: "https://github.com/ada/relay/pull/42" },
        ],
        body: '{"event":"opened"}',
        pictures: [{ name: "crash.png", url: SHOT, pictureId: undefined }],
        files: [{ name: "crash.log", base64: "YQ==" }],
        card: { title: "Triage the new issues.", open: false },
      },
      { kind: TRANSCRIPT_ITEM.SAID, words: "Thanks.", sender: undefined },
    ]);

    const prompt = items[0];
    const opened = read(prompt === undefined ? NO_TOGGLES : toggledAt(NO_TOGGLES, prompt));

    expect(opened[0]).toMatchObject({ card: { title: "Triage the new issues.", open: true } });
  });

  it.each([
    {
      opens: "an agent's on the task's description",
      given: { brief: AGENT_BRIEF.DESCRIPTION },
      lead: CARD_LEAD.DESCRIPTION,
    },
    {
      opens: "a worker's on the task it was handed",
      given: { worker: true },
      lead: CARD_LEAD.WORKER,
    },
  ])(
    "opens $opens in its card, folded under its first line until opened, leaving later lines as sent",
    ({ given, lead }) => {
      const read = (toggles: TranscriptToggles) =>
        transcriptItems(
          [
            {
              id: "description",
              role: MESSAGE_ROLE.USER,
              parts: [
                { type: "text", text: "# Fold long briefs\n\nEvery agent opens on its brief." },
              ],
            },
            { id: "later", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "Thanks." }] },
          ],
          {
            writing: false,
            readerId: undefined,
            toggles,
            now: 2,
            pullRequests: [],
            ...given,
          },
        );

      const items = read(NO_TOGGLES);

      expect(items).toMatchObject([
        {
          kind: TRANSCRIPT_ITEM.SAID,
          card: { lead, title: "Fold long briefs", open: false },
        },
        { kind: TRANSCRIPT_ITEM.SAID, words: "Thanks." },
      ]);
      expect(items[1]).not.toHaveProperty("card");

      const first = items[0];

      const opened = read(first === undefined ? NO_TOGGLES : toggledAt(NO_TOGGLES, first));

      expect(opened[0]).toMatchObject({ card: { title: "Fold long briefs", open: true } });
    },
  );

  it("stands one sender's lines sent close together in a run, and the day and time beside each run's first line alone, never joining the reader to an app, and stands every line but the reader's own received", () => {
    const minute = 60 * 1000;
    const ada = { name: "Ada", userId: "u1" };
    const grace = { name: "Grace", userId: "u2" };

    const line = (
      id: string,
      minutes: number,
      sentBy: { readonly name: string; readonly userId?: string } = ada,
    ) => ({
      id,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text" as const, text: id }],
      sentAt: minutes * minute,
      sentBy,
    });

    const items = transcriptItems(
      [
        line("a", 0),
        line("b", 1),
        line("c", 2, grace),
        line("d", 3, grace),
        line("e", 40),
        line("f", 41, { name: "Morning triage" }),
        {
          id: "g",
          role: MESSAGE_ROLE.USER,
          parts: [
            {
              type: "text" as const,
              text: 'Message · Triage to you:\n\nShip it.\n\nReply with message_agent({ agentId: "0a09f5a6-cff0-4615-aff3-a54d80f101dc", text }).',
            },
          ],
          metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
          sentAt: 42 * minute,
          sentBy: { name: "Triage", agent: true },
        },
      ],
      { writing: false, readerId: "u1", toggles: NO_TOGGLES, now: 41 * minute, pullRequests: [] },
    );

    expect(
      items.map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [
              item.words,
              item.joinsAbove,
              item.joinsBelow,
              item.sender,
              item.stamp !== undefined,
              item.received,
            ]
          : item.kind,
      ),
    ).toEqual([
      ["a", false, true, undefined, true, false],
      ["b", true, false, undefined, false, false],
      ["c", false, true, "Grace", true, true],
      ["d", true, false, "Grace", false, true],
      ["e", false, false, undefined, true, false],
      ["f", false, false, "Morning triage", true, true],
      ["Ship it.", false, false, "Triage", true, true],
    ]);
  });

  it.each([
    {
      sender: "a member",
      sentBy: { name: "Grace", userId: "u2" },
      opens: JSON.stringify({ kind: LINK_DESTINATION.PERSON, userId: "u2" }),
    },
    {
      sender: "another agent",
      sentBy: { name: "Triage", agent: true, agentId: "0a09f5a6-cff0-4615-aff3-a54d80f101dc" },
      opens: JSON.stringify({
        kind: LINK_DESTINATION.AGENT,
        agentId: "0a09f5a6-cff0-4615-aff3-a54d80f101dc",
      }),
    },
    {
      sender: "an App's bot on GitHub",
      sentBy: { name: "coderabbitai[bot]", kind: AGENT_SENDER.GITHUB },
      opens: "https://github.com/apps/coderabbitai",
    },
    { sender: "the app", sentBy: { name: "Vespin", kind: AGENT_SENDER.APP }, opens: undefined },
  ] as const)(
    "opens what $sender's name opens on the panel: their page, or nothing",
    ({ sentBy, opens }) => {
      const items = transcriptItems(
        [{ id: "sent", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "Hi." }], sentBy }],
        {
          writing: false,
          readerId: "u1",
          toggles: NO_TOGGLES,
          now: 1,
          pullRequests: [],
          placeAddress: (place) => JSON.stringify(place),
        },
      );

      expect(items).toMatchObject([{ kind: TRANSCRIPT_ITEM.SAID, senderAddress: opens }]);
    },
  );

  it("names an app's line while the reader is not yet known", () => {
    const items = transcriptItems(
      [
        {
          id: "fired",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Triage the new issues." }],
          sentAt: 0,
          sentBy: { name: "Morning triage" },
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 1, pullRequests: [] },
    );

    expect(items).toMatchObject([{ kind: TRANSCRIPT_ITEM.SAID, sender: "Morning triage" }]);
  });

  it("draws a review GitHub sent as its card, closed under its head rather than the prompt the agent read, until the reader opens it", () => {
    const review = {
      id: "review",
      role: MESSAGE_ROLE.USER,
      parts: [
        {
          type: "text",
          text: "@grace requested changes on #7.\n\n<github-review>…</github-review>",
        },
      ],
      metadata: {
        channel: MESSAGE_CHANNEL.GITHUB,
        event: "review",
        repository: "ada/relay",
        number: 7,
        url: "https://github.com/ada/relay/pull/7#pullrequestreview-1",
        by: "grace",
        verdict: "changes_requested",
        words: "Skip pending members.",
        comments: [
          {
            path: "src/members/list.ts",
            line: 12,
            url: "https://github.com/ada/relay/pull/7#discussion_r1",
            body: "Filter here.",
          },
        ],
      },
      sentBy: { name: "grace" },
    } as const;

    const reading = {
      writing: false,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 1,
      pullRequests: [],
    };

    const [closed] = transcriptItems([review], reading);

    expect(closed).toMatchObject({
      kind: TRANSCRIPT_ITEM.GITHUB,
      open: false,
      fold: {
        by: "grace",
        does: "requested changes on",
        target: "#7",
        heard: "grace requested changes on #7, 1 comment",
        folds: true,
      },
    });

    const toggles = closed === undefined ? NO_TOGGLES : toggledAt(NO_TOGGLES, closed);

    expect(transcriptItems([review], { ...reading, toggles })).toMatchObject([
      { kind: TRANSCRIPT_ITEM.GITHUB, open: true },
    ]);
  });

  it("heads a line sent from a suggestion by the agent that suggested it", () => {
    const suggestedBy = { agent_id: "a1", name: "Triage", button_id: "b1" };
    const lead = "Suggested by [@Triage](https://vespin.dev/acme/agent/a1):\n\n";

    const lines = [
      {
        id: "start",
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: `${lead}Fix the crash.` }],
        metadata: {
          channel: MESSAGE_CHANNEL.START,
          brief: START_LINE_BRIEF.PROMPT,
          suggested_by: suggestedBy,
        },
        sentBy: { name: "Ada", userId: "u1" },
      },
      {
        id: "sent",
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: `${lead}Ship it.` }],
        metadata: { channel: MESSAGE_CHANNEL.SUGGESTION, suggested_by: suggestedBy },
        sentBy: { name: "Grace", userId: "u2" },
      },
    ] as const;

    const reading = {
      writing: false,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 2,
      pullRequests: [],
    };

    expect(
      transcriptItems(lines, {
        ...reading,
        placeAddress: (place) =>
          place.kind === LINK_DESTINATION.AGENT
            ? `https://vespin.dev/acme/agent/${place.agentId}`
            : undefined,
      }),
    ).toMatchObject([
      {
        words: "Fix the crash.",
        sender: undefined,
        from: [
          {
            lead: "Suggested by",
            words: "Triage",
            after: ", started by you",
            address: "https://vespin.dev/acme/agent/a1",
          },
        ],
      },
      {
        words: "Ship it.",
        sender: "Grace",
        from: [
          { lead: "Suggested by", words: "Triage", address: "https://vespin.dev/acme/agent/a1" },
        ],
      },
    ]);
  });

  it.each([
    {
      kind: "a thread's answer, its header naming the item to the agent dropped",
      text: 'Thread answer on "Invite limits" (key invite-limits): Approved.\n\nTen is plenty.',
      metadata: { channel: MESSAGE_CHANNEL.THREAD, event: "answer", item_id: "item-1" },
      words: "Approved.\n\nTen is plenty.",
      head: { lead: "answered", subject: "Invite limits", thread: "item-1" },
    },
    {
      kind: "a comment, its quote over the member's words, under the page it is on",
      text: "Grace sent you a comment thread on the page …",
      metadata: {
        channel: MESSAGE_CHANNEL.COMMENT,
        thread_id: "c1",
        task_id: "t1",
        page_id: "p1",
        page_title: "Invite funnel",
        quote: "Expired 9",
        words: "Too many.",
      },
      words: "> Expired 9\n\nToo many.",
      head: {
        lead: "commented on",
        subject: "Invite funnel",
        address: "https://vespin.dev/acme/task/t1/page/p1",
      },
    },
    {
      kind: "a Slack message, the member's words alone",
      text: "Grace wrote to you in Slack, and here is what to do about it …",
      metadata: {
        channel: MESSAGE_CHANNEL.SLACK,
        words: "Who sent the invite?",
        url: "https://acme.slack.com/p1",
      },
      words: "Who sent the invite?",
      head: { lead: "wrote in", subject: "Slack", address: "https://acme.slack.com/p1" },
    },
  ])("heads $kind as the panel does, never the instructions the agent read", (line) => {
    const items = transcriptItems(
      [
        {
          id: "line",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: line.text }],
          metadata: line.metadata,
          sentBy: { name: "Grace", userId: "u2" },
        },
      ],
      {
        writing: false,
        readerId: "u1",
        toggles: NO_TOGGLES,
        now: 2,
        pullRequests: [],
        placeAddress: (place) =>
          place.kind === LINK_DESTINATION.PAGE && "taskId" in place
            ? `https://vespin.dev/acme/task/${place.taskId}/page/${place.pageId}`
            : undefined,
      },
    );

    expect(items).toMatchObject([{ words: line.words, sender: "Grace", head: line.head }]);
  });

  const OPENED = {
    id: "work",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      {
        type: "tool-open_pull_request",
        toolCallId: "open",
        state: "output-available",
        input: { head: "agent/invites", title: "Invite by email", body: "", draft: true },
        output: { url: "https://github.com/ada/relay/pull/128", number: 128 },
      },
    ],
    finishedAt: 1,
  } as const;

  const HELD = {
    number: 128,
    title: "Invite a teammate by email",
    url: "https://github.com/ada/relay/pull/128",
    state: PULL_REQUEST_STATE.MERGED,
    checks: CHECK_SUMMARY.PASSING,
    additions: 412,
    deletions: 37,
    changedFiles: 14,
  };

  it.each([
    {
      held: [HELD],
      card: {
        title: "Invite a teammate by email",
        state: PULL_REQUEST_STATE.MERGED,
        additions: 412,
        deletions: 37,
      },
    },
    {
      held: [{ ...HELD, state: PULL_REQUEST_STATE.OPEN, queued: true as const }],
      card: {
        title: "Invite a teammate by email",
        state: PULL_REQUEST_MARK_QUEUED,
        additions: 412,
        deletions: 37,
      },
    },
    {
      held: [],
      card: {
        title: "Invite by email",
        state: PULL_REQUEST_STATE.DRAFT,
        additions: undefined,
        deletions: undefined,
      },
    },
  ])(
    "draws a pull request a call opened as the task list holds it, or as it was opened where the list holds none, in the call's place ($card.state)",
    ({ held, card }) => {
      const items = transcriptItems([OPENED], {
        writing: false,
        readerId: undefined,
        toggles: NO_TOGGLES,
        now: 2,
        pullRequests: held,
      });

      expect(items.find((item) => item.kind === TRANSCRIPT_ITEM.PULL_REQUEST)).toMatchObject({
        number: 128,
        url: "https://github.com/ada/relay/pull/128",
        ...card,
      });
      expect(items.some((item) => item.kind === TRANSCRIPT_ITEM.CALL)).toBe(false);
    },
  );
  it("keeps the turn a call handed the agent open while the agent still writes it, though the voice's line stands after it, and folds its words once it ends", () => {
    const call = (author: string) => ({
      author,
      channel: MESSAGE_CHANNEL.VOICE,
      voice_session_id: "call-1",
    });

    const transcript = (finished: boolean) =>
      transcriptItems(
        [
          {
            id: "ask",
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: "Run the tests." }],
            metadata: { ...call(MESSAGE_AUTHOR.DEVELOPER), delegation_id: "delegation-1" },
          },
          {
            id: "work",
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [{ type: "text", text: "Two tests failed." }],
            startedAt: 0,
            ...(finished ? { finishedAt: 1 } : undefined),
          },
          {
            id: "ack",
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [{ type: "text", text: "On it." }],
            metadata: call(MESSAGE_AUTHOR.VOICE_MODEL),
          },
        ],
        { writing: !finished, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
      );

    const turn = (finished: boolean) =>
      transcript(finished).flatMap((item) =>
        item.place.message !== "work"
          ? []
          : [item.kind === TRANSCRIPT_ITEM.FOLD ? item.summary : item.kind],
      );

    expect(turn(false)).toEqual([TRANSCRIPT_ITEM.WORDS]);
    expect(turn(true)).toEqual(["Written reply", TRANSCRIPT_ITEM.FOOT]);
  });
  it("marks where a teammate's call began and ended around its lines, ends the voice's line on when it was said, and marks the reader's own call from the moment it opens", () => {
    const minute = 60_000;

    const spoken = (author: string, fromMs: number, toMs: number) => ({
      author,
      channel: MESSAGE_CHANNEL.VOICE,
      voice_session_id: "call-1",
      from_ms: fromMs,
      to_ms: toMs,
    });

    const items = transcriptItems(
      [
        {
          id: "said",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Is the build green?" }],
          metadata: spoken(MESSAGE_AUTHOR.DEVELOPER, 0, 2_000),
          sentBy: { kind: AGENT_SENDER.MEMBER, userId: "grace", name: "Grace" },
          sentAt: minute,
        },
        {
          id: "voice",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "text", text: "It is, all checks passed." }],
          metadata: spoken(MESSAGE_AUTHOR.VOICE_MODEL, 3_000, 65_000),
          sentAt: minute + 3_000,
        },
      ],
      {
        writing: false,
        readerId: "reader",
        toggles: NO_TOGGLES,
        now: 10 * minute,
        pullRequests: [],
        calls: [{ callId: "call-2", callerId: "reader", startedAt: 9 * minute }],
      },
    );

    const drawn = items.map((item) => {
      switch (item.kind) {
        case TRANSCRIPT_ITEM.CALL_MARK:
          return [item.end, item.caller?.name, item.words, item.at === undefined && item.detail];
        case TRANSCRIPT_ITEM.SAID:
          return [item.kind, item.sender, item.stamp !== undefined];
        case TRANSCRIPT_ITEM.FOOT:
          return [item.kind, item.spoken, item.copy, item.words !== ""];
        default:
          return [item.kind];
      }
    });

    expect(drawn).toEqual([
      // Grace's call starts before her first line, which says its time beside her name, as every run's first line does.
      ["start", "Grace", "started a call", false],
      [TRANSCRIPT_ITEM.SAID, "Grace", true],
      [TRANSCRIPT_ITEM.WORDS],
      [TRANSCRIPT_ITEM.FOOT, true, "It is, all checks passed.", true],
      // It ran to the end of the voice's last line on the call's clock: 65 seconds.
      ["end", "Grace", "ended a call", "1m 5s"],
      // The reader's own call stands with no line yet, so its start is drawn after every row, unnamed.
      ["start", undefined, "Call started", false],
    ]);
  });
  it("keeps a standing call's start in its place as its first line lands, and marks nothing on a transcript with no row yet", () => {
    const reading = {
      writing: false,
      readerId: "reader",
      toggles: NO_TOGGLES,
      now: 120_000,
      pullRequests: [],
      calls: [{ callId: "call-1", callerId: "reader", startedAt: 60_000 }],
    };

    const asked = {
      id: "asked",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Look at the login flow." }],
      sentAt: 0,
    };

    const said = {
      id: "said",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "And the signup one." }],
      metadata: { channel: MESSAGE_CHANNEL.VOICE, voice_session_id: "call-1" },
      sentAt: 61_000,
    };

    const markOf = (items: readonly TranscriptItem[]) =>
      items.find((item) => item.kind === TRANSCRIPT_ITEM.CALL_MARK)?.place;

    // A blank agent's transcript holds no row while its call listens, so its empty state stands alone.
    expect(transcriptItems([], reading)).toEqual([]);

    const standing = markOf(transcriptItems([asked], reading));
    expect(standing).toBeDefined();
    expect(markOf(transcriptItems([asked, said], reading))).toEqual(standing);
  });
  it.each([
    {
      name: "each stretch of its words and none of its calls",
      before: [],
      parts: [
        { type: "text", text: "Running the tests." },
        {
          type: "tool-bash",
          toolCallId: "run",
          state: "output-available",
          input: { command: "pnpm test" },
          output: { stdout: "ok" },
        },
        { type: "text", text: "They pass." },
      ],
      copy: "Running the tests.\n\nThey pass.",
    },
    {
      name: "its words folded closed, as a call's delegated turn folds them",
      before: [
        {
          id: "ask",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Run the tests." }],
          metadata: {
            author: MESSAGE_AUTHOR.DEVELOPER,
            channel: MESSAGE_CHANNEL.VOICE,
            voice_session_id: "call-1",
            delegation_id: "delegation-1",
          },
        },
      ],
      parts: [{ type: "text", text: "Two tests failed." }],
      copy: "Two tests failed.",
    },
  ])("hands a finished turn's foot the turn's words to copy: $name", ({ before, parts, copy }) => {
    const items = transcriptItems(
      [...before, { id: "work", role: MESSAGE_ROLE.ASSISTANT, parts, startedAt: 0, finishedAt: 1 }],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    const foot = items.find((item) => item.kind === TRANSCRIPT_ITEM.FOOT);

    expect(foot?.kind === TRANSCRIPT_ITEM.FOOT ? foot.copy : undefined).toBe(copy);
  });
  // Note that the regression this catches is a worker's page spinning until its own first page is read though its owner already holds its task, or one whose first read failed standing as its task alone, which hides the empty state that says so with Try again.
  it("draws a worker's page from its task at once, and from nothing where its first read failed", () => {
    const reading = {
      writing: false,
      readerId: undefined,
      toggles: NO_TOGGLES,
      now: 2,
      pullRequests: [],
    };

    const words = (items: readonly TranscriptItem[]) =>
      items.map((item) => (item.kind === TRANSCRIPT_ITEM.SAID ? item.words : item.kind));

    expect(words(workerTranscriptItems(undefined, "Check the tests.", false, reading))).toEqual([
      "Check the tests.",
    ]);
    expect(
      workerTranscriptItems({ messages: [], pages: 0 }, "Check the tests.", true, reading),
    ).toEqual([]);
  });
  // Note that the regression this catches is a worker's row reading its call's state, which settles the moment the worker is under way, so a worker still at work would stand done.
  it("draws a delegation as its worker's row, where it stands and the pair it runs on read from the worker's own session over its call, and why one that never began failed under it", () => {
    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            {
              type: "tool-delegate",
              toolCallId: "running",
              state: "output-available",
              input: { task: "Read the CSV writers.", model: "anthropic/claude-sonnet-5.5" },
              output: { status: "started" },
            },
            {
              type: "tool-delegate",
              toolCallId: "refused",
              state: "output-error",
              input: { task: "Compare the ledgers." },
              errorText: "The worker could not start.",
            },
          ],
          startedAt: 0,
        },
      ],
      {
        writing: true,
        readerId: undefined,
        toggles: NO_TOGGLES,
        now: 2,
        pullRequests: [],
        workers: new Map([
          [
            "running",
            {
              callId: "running",
              status: AGENT_STATUS.RUNNING,
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              startedAt: 1,
            },
          ],
        ]),
      },
    );

    const rows = items.flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.WORKER
        ? [{ job: item.job, pair: item.pair, standing: item.standing, failure: item.failure }]
        : [],
    );

    expect(rows).toEqual([
      {
        job: "Read the CSV writers.",
        pair: "Opus 5.5 High",
        standing: CALL_STANDING.RUNNING,
        failure: undefined,
      },
      {
        job: "Compare the ledgers.",
        pair: undefined,
        standing: CALL_STANDING.FAILED,
        failure: "The worker could not start.",
      },
    ]);
  });
});

describe("withSending", () => {
  it("draws a line on its way with the pictures this phone holds of it, each its words name as its chip where they name it", () => {
    const line = {
      id: "line",
      clientKey: "key",
      text: "The button is cut off in [Picture 1].",
      files: [{ name: "Picture 1", mediaType: "image/png" }],
      sentAt: 1,
      steers: false,
    };

    const held = (lineId: string) =>
      lineId === "line"
        ? [{ name: "Picture 1", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "iVBORw0KGgo=" }]
        : [];

    const items = transcriptItems(withSending([], [line], held), {
      writing: false,
      readerId: undefined,
      toggles: NO_TOGGLES,
      now: 2,
      pullRequests: [],
    });

    expect(items[0]).toMatchObject({
      kind: TRANSCRIPT_ITEM.SAID,
      words: "The button is cut off in [Picture 1].",
      pictures: [],
      wordPictures: new Map([
        [
          "Picture 1",
          {
            key: "0",
            name: "Picture 1",
            url: "data:image/png;base64,iVBORw0KGgo=",
            pictureId: undefined,
          },
        ],
      ]),
    });
  });
});

describe("withWaitingLine", () => {
  it("stops a fold's spinner while the agent waits on the reader", () => {
    const done = (id: string) => ({
      type: "tool-bash",
      toolCallId: id,
      state: "output-available",
      input: { command: `pnpm test ${id}` },
      output: { stdout: "ok" },
    });

    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            done("a"),
            done("b"),
            {
              type: "tool-bash",
              toolCallId: "c",
              state: "input-available",
              input: { command: "pnpm test c" },
            },
          ],
        },
      ],
      { writing: true, readerId: undefined, toggles: NO_TOGGLES, now: 2, pullRequests: [] },
    );

    const folds = (shown: readonly (typeof items)[number][]) =>
      shown.flatMap((item) => (item.kind === TRANSCRIPT_ITEM.FOLD ? [item.running] : []));

    expect(folds(items)).toEqual([true]);
    expect(folds(withWaitingLine(items, "Waiting on you · 1 approval"))).toEqual([false]);
  });
});

describe("withEndLine", () => {
  it("ends a transcript that holds no message on the line, as an agent whose first launch failed before it wrote one", () => {
    const end = {
      words: "Failed: the agent never started",
      failed: true,
      press: undefined,
    };

    expect(
      withEndLine([], end).map((item) => (item.kind === TRANSCRIPT_ITEM.END ? item.words : "")),
    ).toEqual(["Failed: the agent never started"]);
  });
});

describe("a call the agent holds for the reader's answer", () => {
  it("keeps the fold that holds it open once a line the reader sent lands after it, so its row and its answers stay drawn", () => {
    const done = (id: string) => ({
      type: "tool-bash",
      toolCallId: id,
      state: "output-available",
      input: { command: `pnpm test ${id}` },
      output: { stdout: "ok" },
    });

    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "step-start" },
            done("a"),
            done("b"),
            {
              type: "tool-bash",
              toolCallId: "held",
              state: "input-available",
              input: { command: "pnpm test held" },
            },
          ],
        },
        {
          id: "steer",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Also cover the expired invite." }],
          arrivedIn: { journalId: "work", afterStep: 1 },
        },
      ],
      {
        writing: true,
        readerId: undefined,
        toggles: NO_TOGGLES,
        now: 2,
        pullRequests: [],
        waitingCalls: new Set(["held"]),
      },
    );

    expect(drawnCallIds(items).has("held")).toBe(true);
  });
});

describe("a call about another agent", () => {
  const AGENT = { id: "agent-digest", title: "Weekly digest" } as const;
  const DIGEST_PAGE = JSON.stringify({ kind: LINK_DESTINATION.AGENT, agentId: AGENT.id });

  it.each([
    {
      name: "a message quotes the words it sent, its chip opening the agent",
      tool: "message_agent",
      input: {
        agentId: AGENT.id,
        text: "Does a resent invite keep its id?\n\nIt matters for the digest.",
      },
      output: { status: "accepted", agent: AGENT },
      named: {
        line: { verb: "Messaged", subject: "Does a resent invite keep its id?" },
        chip: AGENT.title,
        agent: DIGEST_PAGE,
        sent: {
          words: "Does a resent invite keep its id?\n\nIt matters for the digest.",
          note: undefined,
        },
        opensAgent: false,
        body: [],
      },
    },
    {
      name: "a start quotes its prompt and its note",
      tool: "start_agent",
      input: { taskId: "task-1", prompt: "Write the resend email.", note: "Keep it short." },
      output: { status: "accepted", agent: AGENT },
      named: {
        line: { verb: "Started" },
        chip: AGENT.title,
        agent: DIGEST_PAGE,
        sent: { words: "Write the resend email.", note: "Keep it short." },
        opensAgent: false,
        body: [],
      },
    },
    {
      name: "a read opens the agent from its whole row",
      tool: "read_agent",
      input: { agentId: AGENT.id },
      output: { status: "accepted", agent: AGENT },
      named: {
        line: { verb: "Read" },
        chip: AGENT.title,
        agent: DIGEST_PAGE,
        sent: undefined,
        opensAgent: true,
      },
    },
    {
      name: "a message refused folds its input and its refusal open rather than quoting it",
      tool: "message_agent",
      input: { agentId: AGENT.id, text: "Are you there?" },
      output: { status: "refused", reason: "The agent is archived." },
      named: {
        agent: undefined,
        sent: undefined,
        opensAgent: false,
        body: expect.arrayContaining([expect.objectContaining({ title: "Input" })]),
      },
    },
  ] as const)("$name", ({ tool, input, output, named }) => {
    const items = transcriptItems(
      [
        {
          id: "work",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: `tool-${tool}`, toolCallId: "call", state: "output-available", input, output },
          ],
          finishedAt: 1,
        },
      ],
      {
        writing: false,
        readerId: undefined,
        toggles: { ...NO_TOGGLES, calls: new Set(["call"]) },
        now: 2,
        pullRequests: [],
        placeAddress: (place) => JSON.stringify(place),
      },
    );

    expect(items.find((item) => item.kind === TRANSCRIPT_ITEM.CALL)).toMatchObject(named);
  });
});

describe("a call that posted an ask", () => {
  const ASK = { type: "decide", options: [{ label: "7 days" }, { label: "14 days" }] };

  /** A post on the thread `key`, item `item`, asking `ask` where given. */
  const post = (callId: string, key: string, item: string, ask?: typeof ASK) => ({
    type: "tool-post_thread",
    toolCallId: callId,
    state: "output-available",
    input:
      ask === undefined ? { key, body: "Invite expiry?" } : { key, body: "Invite expiry?", ask },
    output: { status: "accepted", thread: { key, id: item }, open: [] },
  });

  /** A finished turn of `parts`, which folds its run of calls. */
  const turn = (id: string, parts: readonly ReturnType<typeof post>[]) => ({
    id,
    role: MESSAGE_ROLE.ASSISTANT,
    parts,
    finishedAt: 1,
  });

  const LATER = {
    id: "later",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "text", text: "Posted." }],
  };

  /** The items of `messages` read with `item-1` and `item-2` asking the reader and `toggles`. */
  const itemsOf = (
    messages: Parameters<typeof transcriptItems>[0],
    toggles: TranscriptToggles = NO_TOGGLES,
  ) =>
    transcriptItems(messages, {
      writing: false,
      readerId: undefined,
      toggles,
      now: 2,
      pullRequests: [],
      placeAddress: (place) => JSON.stringify(place),
      askingThreads: new Set(["item-1", "item-2"]),
    });

  /** The calls the items draw as the ask they posted. */
  const askCards = (items: readonly TranscriptItem[]) =>
    items.flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.CALL && item.postsAsk ? [item.callId] : [],
    );

  it("draws, for each thread, the newest call that posted an ask on it as the ask, never a post asking nothing", () => {
    const items = itemsOf([
      turn("work", [
        post("first-ask", "invite-ttl", "item-1", ASK),
        post("second-ask", "invite-ttl", "item-1", ASK),
        post("note", "invite-ttl", "item-1"),
        post("other-ask", "limits", "item-2", ASK),
        post("plain", "copy", "item-3"),
      ]),
      LATER,
    ]);

    expect(askCards(items).toSorted()).toEqual(["other-ask", "second-ask"]);
  });

  it("stands a finished turn's fold open where a call in it posted an ask still waiting on the reader", () => {
    const items = itemsOf([
      turn("work", [post("note", "copy", "item-3"), post("ask", "invite-ttl", "item-1", ASK)]),
      LATER,
    ]);

    expect(askCards(items)).toEqual(["ask"]);
  });

  it("stands the ask's card apart from its step's card, which closes before it", () => {
    const items = itemsOf([
      turn("work", [post("note", "copy", "item-3"), post("ask", "invite-ttl", "item-1", ASK)]),
      LATER,
    ]);

    const call = (callId: string) =>
      items.find((item) => item.kind === TRANSCRIPT_ITEM.CALL && item.callId === callId);

    expect(call("note")?.group).toBeDefined();
    expect(call("ask")?.group).toBeUndefined();
  });

  it("never hands an ask to an older call where the reader folded away the newer one", () => {
    const messages = [
      turn("first", [
        post("note-1", "copy", "item-3"),
        post("old-ask", "invite-ttl", "item-1", ASK),
      ]),
      turn("second", [
        post("note-2", "copy", "item-3"),
        post("new-ask", "invite-ttl", "item-1", ASK),
      ]),
      LATER,
    ];

    const opened = itemsOf(messages);
    const folded = itemsOf(messages, pressed(NO_TOGGLES, opened, TRANSCRIPT_ITEM.FOLD, 1));

    expect(askCards(opened)).toEqual(["new-ask"]);
    expect(askCards(folded)).toEqual([]);
  });
});

describe("a call whose answer its page carried cut", () => {
  const CUT = { messageId: "work", index: 0, bytes: 2048, head: "first lines", tail: "last lines" };

  const WORK = {
    id: "work",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "tool-lookup", toolCallId: "look", state: "output-available", input: { q: "x" } },
    ],
    cutParts: [{ ...CUT, field: PART_CUT_FIELD.OUTPUT }],
    finishedAt: 1,
  } as const;

  // Note that the whole answer runs past the 40 lines an ordinary call's card draws, which a whole read draws all of.
  const EVERY_LINE = Array.from({ length: 45 }, (_, at) => `line ${at + 1}`).join("\n");

  const WHOLE = {
    type: "tool-lookup",
    toolCallId: "look",
    state: "output-available",
    input: { q: "x" },
    output: EVERY_LINE,
  };

  it.each([
    { read: undefined, output: "Reading the whole output…", asks: true },
    { read: { state: WHOLE_PART.READING }, output: "Reading the whole output…", asks: true },
    { read: { state: WHOLE_PART.WHOLE, part: WHOLE }, output: EVERY_LINE, asks: false },
    {
      read: { state: WHOLE_PART.FAILED },
      output:
        "first lines\n\n… 2.0 kB in all; only its start and end could be read …\n\nlast lines",
      asks: false,
    },
  ] as const)(
    "opened, draws its answer as its whole read stands ($read.state)",
    ({ read, output, asks }) => {
      const items = transcriptItems([WORK], {
        writing: false,
        readerId: undefined,
        toggles: { ...NO_TOGGLES, calls: new Set(["look"]) },
        now: 2,
        pullRequests: [],
        wholePart: (cut) => (cut.messageId === "work" && cut.index === 0 ? read : undefined),
      });

      const call = items.find((item) => item.kind === TRANSCRIPT_ITEM.CALL);

      expect(call).toMatchObject({
        body: expect.arrayContaining([{ title: "Output", text: output }]),
      });
      expect(openCuts(items)).toEqual(asks ? [CUT] : []);
    },
  );
});

describe("what the agent thought", () => {
  const READING = { writing: false, readerId: undefined, now: 2, pullRequests: [] };

  const LOOK = {
    type: "tool-lookup",
    toolCallId: "look",
    state: "output-available",
    input: { q: "x" },
    output: "found",
  };

  // A thought alone between the agent's words, and one inside a run of calls, which the group folds with them.
  const WORK = {
    id: "work",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "reasoning", text: "\n\n**Plan**\nRead the schema first.\n" },
      { type: "text", text: "Looking." },
      LOOK,
      { type: "reasoning", text: "The schema has no expiry column." },
      { ...LOOK, toolCallId: "look-again" },
    ],
    finishedAt: 1,
  } as const;

  it("stands folded under its first line, alone or inside a group of calls, and opens in place on its words whole", () => {
    const closed = transcriptItems([WORK], { ...READING, toggles: NO_TOGGLES });
    const unfolded = pressed(NO_TOGGLES, closed, TRANSCRIPT_ITEM.FOLD);
    const drawn = transcriptItems([WORK], { ...READING, toggles: unfolded });

    expect(drawn.filter((item) => item.kind === TRANSCRIPT_ITEM.THOUGHT)).toMatchObject([
      { preview: "Plan", open: false, words: "", depth: 0 },
      { preview: "The schema has no expiry column.", open: false, words: "", depth: 1 },
    ]);

    // Opening one thought opens it alone, never the group it stands in or the other thought.
    const toggles = pressed(unfolded, drawn, TRANSCRIPT_ITEM.THOUGHT, 1);
    const opened = transcriptItems([WORK], { ...READING, toggles });

    expect(opened.filter((item) => item.kind === TRANSCRIPT_ITEM.THOUGHT)).toMatchObject([
      { open: false, words: "" },
      { open: true, words: "The schema has no expiry column." },
    ]);
    expect(opened.find((item) => item.kind === TRANSCRIPT_ITEM.FOLD)).toMatchObject({ open: true });

    const both = transcriptItems([WORK], {
      ...READING,
      toggles: pressed(toggles, opened, TRANSCRIPT_ITEM.THOUGHT),
    });

    // Note that its words keep their own breaks, but for the blank lines the model left around them.
    expect(both.find((item) => item.kind === TRANSCRIPT_ITEM.THOUGHT)).toMatchObject({
      open: true,
      words: "**Plan**\nRead the schema first.",
    });
  });

  const CUT = {
    messageId: "cut",
    index: 0,
    bytes: 2048,
    head: "**Weighing**\nfirst",
    tail: "last",
  };

  const CUT_WORK = {
    id: "cut",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "reasoning", text: "" }],
    cutParts: [{ ...CUT, field: PART_CUT_FIELD.TEXT }],
    finishedAt: 1,
  } as const;

  it.each([
    { read: undefined, words: "", asks: true },
    { read: { state: WHOLE_PART.READING }, words: "", asks: true },
    {
      read: { state: WHOLE_PART.WHOLE, part: { type: "reasoning", text: "The whole thought." } },
      words: "The whole thought.",
      asks: false,
    },
    {
      read: { state: WHOLE_PART.FAILED },
      words:
        "**Weighing**\nfirst\n\n… 2.0 kB in all; only its start and end could be read …\n\nlast",
      asks: false,
    },
  ] as const)(
    "carried cut, previews its head and opened draws its words as its whole read stands ($read.state)",
    ({ read, words, asks }) => {
      const closed = transcriptItems([CUT_WORK], { ...READING, toggles: NO_TOGGLES });

      expect(closed).toMatchObject([{ kind: TRANSCRIPT_ITEM.THOUGHT, preview: "Weighing" }]);
      expect(openCuts(closed)).toEqual([]);

      const items = transcriptItems([CUT_WORK], {
        ...READING,
        toggles: pressed(NO_TOGGLES, closed, TRANSCRIPT_ITEM.THOUGHT),
        wholePart: (cut) => (cut.messageId === "cut" && cut.index === 0 ? read : undefined),
      });

      expect(items).toMatchObject([{ kind: TRANSCRIPT_ITEM.THOUGHT, open: true, words }]);
      expect(openCuts(items)).toEqual(asks ? [CUT] : []);
    },
  );
});

describe("a step's card", () => {
  const READING = { writing: false, readerId: undefined, now: 2, pullRequests: [] };

  const LOOK = {
    type: "tool-lookup",
    toolCallId: "look",
    state: "output-available",
    input: { q: "x" },
    output: "found",
  };

  // A thought alone before the agent's words, a run of calls with a thought between them, then words and one call alone.
  const WORK = {
    id: "work",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      { type: "reasoning", text: "Plan the read." },
      { type: "text", text: "Looking." },
      LOOK,
      { type: "reasoning", text: "The schema has no expiry column." },
      { ...LOOK, toolCallId: "look-again" },
      { type: "text", text: "Found it." },
      { ...LOOK, toolCallId: "look-last" },
    ],
    finishedAt: 1,
  } as const;

  /** Each item's kind and where it stands in its card. */
  const carded = (items: readonly TranscriptItem[]) =>
    items.map((item) => [item.kind, item.group?.place, item.group?.depth]);

  it("holds each step's calls and what its open fold holds, never a thought alone or the agent's words", () => {
    const closed = transcriptItems([WORK], { ...READING, toggles: NO_TOGGLES });

    expect(carded(closed)).toEqual([
      [TRANSCRIPT_ITEM.THOUGHT, undefined, undefined],
      [TRANSCRIPT_ITEM.WORDS, undefined, undefined],
      [TRANSCRIPT_ITEM.FOLD, CALL_GROUP_PLACE.ALONE, 0],
      [TRANSCRIPT_ITEM.WORDS, undefined, undefined],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.ALONE, 0],
    ]);

    const opened = transcriptItems([WORK], {
      ...READING,
      toggles: pressed(NO_TOGGLES, closed, TRANSCRIPT_ITEM.FOLD),
    });

    // Note that the rows the fold holds stand in its card, a step further in than the card itself.
    expect(carded(opened)).toEqual([
      [TRANSCRIPT_ITEM.THOUGHT, undefined, undefined],
      [TRANSCRIPT_ITEM.WORDS, undefined, undefined],
      [TRANSCRIPT_ITEM.FOLD, CALL_GROUP_PLACE.FIRST, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.MIDDLE, 0],
      [TRANSCRIPT_ITEM.THOUGHT, CALL_GROUP_PLACE.MIDDLE, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.LAST, 0],
      [TRANSCRIPT_ITEM.WORDS, undefined, undefined],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.ALONE, 0],
    ]);
  });

  // One run of four calls: one that answered, one the turn's stop settled with no answer, a worker the plan's limit cut off, and a worker that was canceled.
  const SETTLED = {
    id: "settled",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      LOOK,
      {
        ...LOOK,
        toolCallId: "stopped",
        output: { status: "unknown", reason: "The turn was canceled before the call answered." },
      },
      {
        type: "tool-delegate",
        toolCallId: "limited",
        state: "output-available",
        input: { task: "List the columns." },
        output: { usageLimit: { agent: USAGE_LIMIT_AGENT.CODEX, resetsAt: null } },
      },
      {
        type: "tool-delegate",
        toolCallId: "canceled",
        state: "output-available",
        input: { task: "Count the rows." },
        output: { status: "started" },
      },
    ],
    finishedAt: 1,
  } as const;

  const SETTLED_READING = {
    ...READING,
    workers: new Map([
      [
        "canceled",
        {
          callId: "canceled",
          status: AGENT_STATUS.CANCELED,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          startedAt: 1,
        },
      ],
    ]),
  };

  /** The run's rows, its fold opened. */
  const settledRows = () => {
    const closed = transcriptItems([SETTLED], { ...SETTLED_READING, toggles: NO_TOGGLES });

    return transcriptItems([SETTLED], {
      ...SETTLED_READING,
      toggles: pressed(NO_TOGGLES, closed, TRANSCRIPT_ITEM.FOLD),
    });
  };

  it("checks only a call that ended well, never one settled with no answer, cut off by the limit, or canceled", () => {
    const checks = settledRows().flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.CALL || item.kind === TRANSCRIPT_ITEM.WORKER
        ? [[item.callId, item.checked]]
        : [],
    );

    expect(checks).toEqual([
      ["look", true],
      ["stopped", false],
      ["limited", false],
      ["canceled", false],
    ]);
  });

  it("closes before a notice an open fold holds, which stands at the margin", () => {
    expect(carded(settledRows())).toEqual([
      [TRANSCRIPT_ITEM.FOLD, CALL_GROUP_PLACE.FIRST, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.MIDDLE, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.MIDDLE, 0],
      [TRANSCRIPT_ITEM.WORKER, CALL_GROUP_PLACE.LAST, 0],
      [TRANSCRIPT_ITEM.NOTICE, undefined, undefined],
      [TRANSCRIPT_ITEM.WORKER, CALL_GROUP_PLACE.ALONE, 1],
    ]);
  });

  it("closes before a pull request an open fold holds, which stands as its own card", () => {
    const opened = {
      id: "opened",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        LOOK,
        {
          type: "tool-open_pull_request",
          toolCallId: "pull",
          state: "output-available",
          input: { title: "Resend an expired invite" },
          output: { number: 131, url: "https://github.com/ada/relay/pull/131" },
        },
        { ...LOOK, toolCallId: "look-after" },
      ],
      finishedAt: 1,
    } as const;

    const closed = transcriptItems([opened], { ...READING, toggles: NO_TOGGLES });

    const unfolded = transcriptItems([opened], {
      ...READING,
      toggles: pressed(NO_TOGGLES, closed, TRANSCRIPT_ITEM.FOLD),
    });

    // Note that the rows after it are still the fold's, so their card stands a step further in.
    expect(carded(unfolded)).toEqual([
      [TRANSCRIPT_ITEM.FOLD, CALL_GROUP_PLACE.FIRST, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.LAST, 0],
      [TRANSCRIPT_ITEM.PULL_REQUEST, undefined, undefined],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.ALONE, 1],
    ]);
  });

  it("closes on a call waiting on the reader, whose answer stands in a card of its own after it", () => {
    const items = transcriptItems([WORK], {
      ...READING,
      toggles: NO_TOGGLES,
      waitingCalls: new Set(["look"]),
    });

    expect(carded(items).slice(2, 6)).toEqual([
      [TRANSCRIPT_ITEM.FOLD, CALL_GROUP_PLACE.FIRST, 0],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.LAST, 0],
      // Note that the rows after it are still the fold's, so their card stands a step further in.
      [TRANSCRIPT_ITEM.THOUGHT, CALL_GROUP_PLACE.FIRST, 1],
      [TRANSCRIPT_ITEM.CALL, CALL_GROUP_PLACE.LAST, 1],
    ]);
  });
});

describe("rowsNear", () => {
  it("reads the pictures of the rows on screen and of the few on each side of them", () => {
    const shown = (index: number) => ({
      id: `work-${index}`,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-show_image",
          toolCallId: `shots-${index}`,
          state: "output-available",
          input: { images: [{ path: `/shots/${index}.png`, caption: `Shot ${index}` }] },
          output: { status: "accepted", pictures: [{ ...PICTURE, id: `picture-${index}` }] },
        },
      ],
      finishedAt: 1,
    });

    const items = transcriptItems([0, 1, 2, 3, 4, 5, 6].map(shown), {
      writing: false,
      readerId: undefined,
      toggles: NO_TOGGLES,
      now: 2,
      pullRequests: [],
    });

    const onScreen = items.filter((item) => item.kind === TRANSCRIPT_ITEM.MEDIA).slice(3, 4);

    expect(shownMediaIds(rowsNear(items, onScreen, 1))).toEqual([
      "picture-2",
      "picture-3",
      "picture-4",
    ]);
    expect(shownMediaIds(rowsNear(items, [], 1))).toEqual([]);
  });
});

describe("managerChatItems", () => {
  const minute = 60 * 1000;

  /** One message of a Manager's chat as its row delivers it. */
  const row = (
    id: string,
    seq: number,
    said: Partial<ManagerChatLiveMessage> & Pick<ManagerChatLiveMessage, "authorKind" | "text">,
  ): ManagerChatLiveMessage => ({
    id,
    seq,
    clientKey: `key-${id}`,
    authorUserId: null,
    authorName: "Pat",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * minute,
    editedAt: null,
    ...said,
  });

  const run = (opens: boolean, closes: boolean) => ({ opens, closes });

  it("draws the chat's rows as a channel's, each headed by who sent it: its greeting first, the reader's own and a teammate's with the picture it kept and the file it carried, the Manager's in the runs placed, a set it showed as its pictures, a message on its way opening a run of its own after a pause past ten minutes, and while the Manager works no row of its own but the quiet line naming it at the chat's end", () => {
    // Note that the chat's rows stand newest first, as the slice holds them.
    const rows = [
      row("a2", 5, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u1",
        text: "Thanks!",
      }),
      row("g1", 4, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u2",
        authorName: "Grace",
        text: "And the signup.",
        attachments: [
          { id: "kept-shot", mediaType: "image/png", name: "signup.png" },
          { name: "notes.txt", mediaType: "text/plain", url: "data:text/plain;base64,YQpi" },
        ],
      }),
      row("m2", 3, {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        text: "",
        attachments: [{ id: "shot", mediaType: "image/png" }],
      }),
      row("m1", 2, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "On it." }),
      row("a1", 1, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u1",
        text: "Fix the login.",
      }),
    ];

    const sending = [
      {
        clientKey: "k1",
        text: "One more thing.",
        attachments: [{ name: "Picture 1", mediaType: "image/png" as const, data: "iVBORw0KGgo=" }],
        sentAt: 16 * minute,
        sentBy: "u1",
      },
    ];

    const items = managerChatItems(managerChatView(rows, [], { running: undefined, sending }), [], {
      writing: true,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 16 * minute,
      pullRequests: [],
      greeting: "Hi, I'm Pat.",
      sending,
      managerName: "Pat",
      readerName: "Ada",
    });

    expect(
      items.map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [item.words, item.channel?.name, item.received, item.joinsAbove]
          : item.kind === TRANSCRIPT_ITEM.MEDIA
            ? [item.kind, item.media.map((media) => [media.id, media.label])]
            : [item.kind, item.kind === TRANSCRIPT_ITEM.WORKING && item.words],
      ),
    ).toEqual([
      ["Hi, I'm Pat.", "Pat", true, false],
      ["Fix the login.", "Pat", false, false],
      ["On it.", "Pat", true, false],
      ["", "Pat", true, true],
      ["And the signup.", "Grace", true, false],
      ["Thanks!", "Pat", false, false],
      ["One more thing.", "Ada", false, false],
      [TRANSCRIPT_ITEM.WORKING, "Pat is working…"],
    ]);
    // Note that what the Manager showed stands on its own line, over its words, as the panel's chat stands it.
    expect(items[3]).toMatchObject({ shown: [{ id: "shot", label: "Picture" }] });
    expect(items[4]).toMatchObject({
      drawn: "[File: signup.png] And the signup.",
      pictures: [],
      wordPictures: new Map([
        ["signup.png", { key: "0", name: "signup.png", pictureId: "kept-shot", url: undefined }],
      ]),
      files: [{ name: "notes.txt", base64: "YQpi", size: "2 lines" }],
    });
    // Note that a line on its way draws its picture's chip from the bytes it carries, before its row lands.
    expect(items[6]).toMatchObject({
      wordPictures: new Map([
        ["Picture 1", { key: "0", name: "Picture 1", url: "data:image/png;base64,iVBORw0KGgo=" }],
      ]),
    });
  });

  it("stands New over the first message after the reader's mark, skipping their own unless they marked the chat unread", () => {
    // Note that the chat's rows stand newest first, as the slice holds them.
    const rows = [
      row("m2", 4, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Shipped." }),
      row("a1", 3, { authorKind: MANAGER_CHAT_AUTHOR.PERSON, authorUserId: "u1", text: "Go." }),
      row("m1", 2, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Ready?" }),
    ];

    const view = managerChatView(rows, [], { running: undefined });

    /** The chat's items as words, a rule as its kind and words, read with New after the mark, over the reader's own or not. */
    const drawn = (newOverOwn: boolean) =>
      managerChatItems(view, [], {
        writing: false,
        readerId: "u1",
        toggles: NO_TOGGLES,
        now: 5 * minute,
        pullRequests: [],
        newAfter: 2.5 * minute,
        newOverOwn,
      }).map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? item.words
          : [item.kind, "words" in item && item.words],
      );

    expect([drawn(false), drawn(true)]).toEqual([
      ["Ready?", "Go.", [TRANSCRIPT_ITEM.RULE, "New"], "Shipped."],
      ["Ready?", [TRANSCRIPT_ITEM.RULE, "New"], "Go.", "Shipped."],
    ]);
  });

  it("stands a thread's replies on its own page, the channel summing them under the message they answer: the root alone, a rule counting them, the replies, and the reader's reply on its way; a reply an older build also sent to the chat standing in its thread alone", () => {
    const rows = [
      row("r2", 4, {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorName: "Pat",
        text: "Done.",
        threadRoot: "q1",
        broadcast: true,
      }),
      row("r1", 3, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u2",
        authorName: "Grace",
        text: "Which branch?",
        threadRoot: "q1",
      }),
      row("q1", 2, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, authorName: "Pat", text: "Shipped." }),
      row("s1", 1, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u2",
        authorName: "Grace",
        text: "Looks right.",
        threadRoot: "p1",
      }),
      row("p1", 0, {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorName: "Pat",
        text: "",
        attachments: [{ id: "shot", mediaType: "image/png" }],
      }),
    ];

    const sending = [
      { clientKey: "k1", text: "Thanks!", sentAt: 5 * minute, sentBy: "u1", threadRoot: "q1" },
    ];

    const view = managerChatView(rows, [], { running: undefined, sending });

    const reading = {
      writing: false,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 6 * minute,
      pullRequests: [],
      sending,
      readerName: "Ada",
      placeAddress: (place: LinkDestination) => JSON.stringify(place),
    };

    const channel = managerChatItems(view, [], reading);

    // Note that a message of what the Manager showed alone still stands as a line, which sums its thread's replies.
    expect(
      channel.map((item) => (item.kind === TRANSCRIPT_ITEM.SAID ? item.words : item.kind)),
    ).toEqual(["", "Shipped."]);
    expect(channel[0]).toMatchObject({ thread: { root: "p1", replies: 1, words: "1 reply" } });
    expect(channel[1]).toMatchObject({
      thread: { root: "q1", replies: 2, words: "2 replies" },
    });
    expect(
      channel[1]?.kind === TRANSCRIPT_ITEM.SAID
        ? channel[1].thread?.repliers.map((sender) => sender.name)
        : undefined,
    ).toEqual(["Grace", "Pat"]);

    const thread = managerThreadItems(view, "q1", [], reading);

    expect(
      thread?.map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [item.words, item.channel?.name, item.channel?.address, item.thread]
          : [item.kind, item.kind === TRANSCRIPT_ITEM.RULE && item.words],
      ),
    ).toEqual([
      // Note that a person's face and name open their page, and the Manager's, whose chat this is, open nothing.
      ["Shipped.", "Pat", undefined, undefined],
      [TRANSCRIPT_ITEM.RULE, "2 replies"],
      [
        "Which branch?",
        "Grace",
        JSON.stringify({ kind: LINK_DESTINATION.PERSON, userId: "u2" }),
        undefined,
      ],
      ["Done.", "Pat", undefined, undefined],
      ["Thanks!", "Ada", undefined, undefined],
    ]);
    expect(managerThreadItems(view, "gone", [], reading)).toBeUndefined();

    // Note that New stands over the reply the page holds it over, which heads a run of its own.
    expect(
      managerThreadItems(view, "q1", [], { ...reading, newLine: "r2" })?.map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? item.words
          : [item.kind, item.kind === TRANSCRIPT_ITEM.RULE && item.words],
      ),
    ).toEqual([
      "Shipped.",
      [TRANSCRIPT_ITEM.RULE, "2 replies"],
      "Which branch?",
      [TRANSCRIPT_ITEM.RULE, "New"],
      "Done.",
      "Thanks!",
    ]);
  });

  it("lays a member's answer on an ask's Inbox thread among a thread's own replies by when it was written, as their own line counted among the replies, the Manager's reply after it opening a run of its own", () => {
    const rows = [
      row("r1", 3, {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        text: "On it.",
        threadRoot: "0a1b2c3d",
      }),
      row("0a1b2c3d", 1, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Ship it?" }),
    ];

    const view = managerChatView(rows, [], { running: undefined, sending: [] });

    const answer = {
      id: "answer",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: { userId: "u2", name: "Grace" },
      text: "Ship it.",
      createdAt: 2 * minute,
    };

    const thread = managerThreadItems(view, "0a1b2c3d", [], {
      writing: false,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 4 * minute,
      pullRequests: [],
      asks: [{ item: { id: "item", key: "0a1b2c3d" }, thread: [answer], resolves: [] }],
    });

    expect(
      thread?.map((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [item.words, item.channel?.name, item.inbox, item.joinsAbove]
          : [item.kind, item.kind === TRANSCRIPT_ITEM.RULE && item.words],
      ),
    ).toEqual([
      ["Ship it?", "Pat", undefined, false],
      [TRANSCRIPT_ITEM.RULE, "2 replies"],
      ["Ship it.", "Grace", { itemId: "item", messageId: "answer" }, false],
      ["On it.", "Pat", undefined, false],
    ]);
  });

  it("counts a member's answer to a thread's ask in the Inbox among the replies its summary sums, their face beside the Manager's", () => {
    const rows = [
      row("0a1b2c3d", 1, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Ship it?" }),
      row("r1", 2, {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        text: "Shots.",
        threadRoot: "0a1b2c3d",
      }),
    ];

    const answer = {
      id: "answer",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: { userId: "u2", name: "Grace" },
      text: "",
      answers: {
        ask: "00000000-0000-4000-8000-000000000001",
        reply: INBOX_REPLY.ANSWERED,
        choices: ["Ship it"],
      },
      createdAt: 3 * minute,
    };

    const [summary] = managerChatItems(
      managerChatView(rows, [], { running: undefined, sending: [] }),
      [],
      {
        writing: false,
        readerId: "u1",
        toggles: NO_TOGGLES,
        now: 4 * minute,
        pullRequests: [],
        asks: [{ item: { id: "item", key: "0a1b2c3d" }, thread: [answer], resolves: [] }],
      },
    );

    const thread = summary?.kind === TRANSCRIPT_ITEM.SAID ? summary.thread : undefined;

    expect([thread?.words, thread?.repliers.map((sender) => sender.name)]).toEqual([
      "2 replies",
      ["Pat", "Grace"],
    ]);
  });

  it("says each thread's reason after its summary and over its replies, beside Reply in thread on a root asking before anyone answered, and when its last reply came", () => {
    const rows = [
      row("r1", 2, {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: "u1",
        authorName: "Ada",
        text: "Which one?",
        threadRoot: "q1",
      }),
      row("q1", 1, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Ship it?" }),
      row("a1", 0, { authorKind: MANAGER_CHAT_AUTHOR.AGENT, text: "Cut the release?" }),
    ];

    const view = managerChatView(rows, [], { running: undefined, sending: [] });
    const asked = { words: "Asked you", needsReader: true };
    const answered = { words: "Answered", needsReader: false };

    const reading = {
      writing: false,
      readerId: "u1",
      toggles: NO_TOGGLES,
      now: 3 * minute,
      pullRequests: [],
      threadReasons: new Map([
        ["a1", asked],
        ["q1", answered],
      ]),
    };

    const summaries = managerChatItems(view, [], reading).flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.SAID
        ? [[item.thread?.words, item.thread?.reason, item.thread?.last]]
        : [],
    );

    expect(summaries).toEqual([
      ["Reply in thread", asked, undefined],
      ["1 reply", answered, expect.stringMatching(/^Last reply today at \d{1,2}:\d{2} [AP]M$/)],
    ]);

    const rule = managerThreadItems(view, "q1", [], reading)?.find(
      (item) => item.kind === TRANSCRIPT_ITEM.RULE,
    );

    expect(rule).toMatchObject({ words: "1 reply", reason: answered });
  });

  it("offers a finished turn's work in the long press of the Manager's message that opens it, with no line over it, and stands the work under it once shown", () => {
    const said = row("m1", 1, {
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      text: "Nothing open.",
      turnId: "turn",
    });

    const turn = {
      id: "turn",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-list_tasks",
          toolCallId: "look",
          state: "output-available",
          input: {},
          output: { tasks: [] },
        },
      ],
      startedAt: 0,
      finishedAt: 78_000,
    };

    const read = (toggles: typeof NO_TOGGLES) =>
      managerChatItems(
        {
          messages: [{ message: said, place: run(true, true), work: "turn" }],
          top: [{ message: said, place: run(true, true), work: "turn" }],
          threads: new Map(),
          sending: { messages: new Map(), channel: new Map() },
          work: new Map([["turn", agentParts(turn)]]),
          live: [],
        },
        [turn],
        { writing: false, readerId: "u1", toggles, now: 2 * minute, pullRequests: [] },
      );

    const closed = read(NO_TOGGLES);
    const message = closed[0];

    expect(closed.map((item) => [item.kind, item.depth])).toEqual([[TRANSCRIPT_ITEM.SAID, 0]]);
    expect(message).toMatchObject({ workShown: false, channel: { name: "Pat", manager: true } });

    const opened = read(message === undefined ? NO_TOGGLES : toggledAt(NO_TOGGLES, message));

    expect(opened.map((item) => [item.kind, item.depth])).toEqual([
      [TRANSCRIPT_ITEM.SAID, 0],
      [TRANSCRIPT_ITEM.CALL, 1],
    ]);
    expect(opened[0]).toMatchObject({ workShown: true });
  });

  it("ends the chat on the working line while the Manager works, a fold over the turn under way's work that opens it below the line", () => {
    const asked = row("a1", 1, {
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: "u1",
      text: "Go.",
    });

    const turn = {
      id: "turn",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-list_tasks",
          toolCallId: "look",
          state: "output-available",
          input: {},
          output: { tasks: [] },
        },
      ],
      startedAt: 0,
    };

    const read = (toggles: typeof NO_TOGGLES) =>
      managerChatItems(
        {
          messages: [{ message: asked, place: run(true, true) }],
          top: [{ message: asked, place: run(true, true) }],
          threads: new Map(),
          sending: { messages: new Map(), channel: new Map() },
          work: new Map(),
          live: agentParts(turn),
        },
        [turn],
        {
          writing: true,
          readerId: "u1",
          toggles,
          now: minute,
          pullRequests: [],
          managerName: "Pat",
        },
      );

    const closed = read(NO_TOGGLES);
    const line = closed.at(-1);

    expect(closed.map((item) => item.kind)).toEqual([
      TRANSCRIPT_ITEM.SAID,
      TRANSCRIPT_ITEM.WORKING,
    ]);
    expect(line).toMatchObject({ words: "Pat is working…", workShown: false });

    const opened = read(line === undefined ? NO_TOGGLES : toggledAt(NO_TOGGLES, line));

    // Note that the turn's calls stand in their own fold below the line, open while they run.
    expect(opened.map((item) => item.kind)).toEqual([
      TRANSCRIPT_ITEM.SAID,
      TRANSCRIPT_ITEM.WORKING,
      TRANSCRIPT_ITEM.FOLD,
      TRANSCRIPT_ITEM.CALL,
    ]);
    expect(opened[1]).toMatchObject({ workShown: true });
  });

  it("opens a thought in a finished turn's work apart from one in the turn under way's, though both stand under the same message", () => {
    const said = row("m1", 1, {
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      text: "Nothing open.",
      turnId: "done",
    });

    const thinking = (id: string, text: string) => ({
      id,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "reasoning", text }],
      startedAt: 0,
    });

    const done = { ...thinking("done", "What finished."), finishedAt: 60_000 };
    const live = thinking("live", "What runs now.");

    const read = (toggles: typeof NO_TOGGLES) =>
      managerChatItems(
        {
          messages: [{ message: said, place: run(true, true), work: "done" }],
          top: [{ message: said, place: run(true, true), work: "done" }],
          threads: new Map(),
          sending: { messages: new Map(), channel: new Map() },
          work: new Map([["done", agentParts(done)]]),
          live: agentParts(live),
        },
        [done, live],
        { writing: true, readerId: "u1", toggles, now: 2 * minute, pullRequests: [] },
      );

    // Both works opened, the finished one's under its message, as its Show work opens it, and the turn under way's, below its working line.
    const folded = read({ ...NO_TOGGLES, liveWork: true });
    const unfolded = pressed({ ...NO_TOGGLES, liveWork: true }, folded, TRANSCRIPT_ITEM.SAID);
    const both = read(unfolded);

    expect(both.filter((item) => item.kind === TRANSCRIPT_ITEM.THOUGHT)).toMatchObject([
      { preview: "What finished.", open: false },
      { preview: "What runs now.", open: false },
    ]);

    const opened = read(pressed(unfolded, both, TRANSCRIPT_ITEM.THOUGHT, 1));

    expect(opened.filter((item) => item.kind === TRANSCRIPT_ITEM.THOUGHT)).toMatchObject([
      { preview: "What finished.", open: false },
      { preview: "What runs now.", open: true, words: "What runs now." },
    ]);
  });
});

describe("chatCardPictures", () => {
  it("draws a chat message's still pictures as its chat does: a kept one by its id at its size, named by its caption, and a carried image by its bytes; never a recording or another file", () => {
    const { pictures } = chatCardPictures({
      text: "",
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      attachments: [
        {
          id: "shot",
          mediaType: "image/png",
          caption: "Before, light",
          width: 1170,
          height: 2532,
        },
        { id: "kept-unnamed", mediaType: "image/jpeg" },
        { id: "clip", mediaType: "video/webm", caption: "Scrolling the feed" },
        { name: "sketch.png", mediaType: "image/png", url: "data:image/png;base64,AA==" },
        { name: "notes.txt", mediaType: "text/plain", url: "data:text/plain;base64,AA==" },
      ],
    });

    expect(pictures.map(({ source, alt, size }) => ({ source, alt, size }))).toEqual([
      { source: { pictureId: "shot" }, alt: "Before, light", size: { width: 1170, height: 2532 } },
      { source: { pictureId: "kept-unnamed" }, alt: "Picture", size: undefined },
      { source: { url: "data:image/png;base64,AA==" }, alt: "sketch.png", size: undefined },
    ]);
  });

  it("draws every picture a member put in as its chip in their words: one they named where its marker stands, by a picture's name or its own, and one they never named at the start", () => {
    const { words, pictures, wordPictures } = chatCardPictures({
      text: "Like [Picture 1]? See [File: sketch.png].",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      attachments: [
        { name: "Picture 1", mediaType: "image/png", url: "data:image/png;base64,AA==" },
        { name: "Picture 2", mediaType: "image/png", url: "data:image/png;base64,AB==" },
        { name: "sketch.png", mediaType: "image/png", url: "data:image/png;base64,AC==" },
      ],
    });

    expect(words).toBe("[Picture 2] Like [Picture 1]? See [File: sketch.png].");
    expect(pictures).toEqual([]);
    expect(
      [...(wordPictures?.entries() ?? [])].map(([name, { source }]) => [name, source]),
    ).toEqual([
      ["Picture 1", { url: "data:image/png;base64,AA==" }],
      ["Picture 2", { url: "data:image/png;base64,AB==" }],
      ["sketch.png", { url: "data:image/png;base64,AC==" }],
    ]);
  });

  it("draws a member's still GIF as its chip on a card and in their line alike", () => {
    const url = "data:image/gif;base64,AA==";
    const text = "See [File: demo.gif].";

    const card = chatCardPictures({
      text,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      attachments: [{ name: "demo.gif", mediaType: "image/gif", url }],
    });

    const [line] = transcriptItems(
      [
        {
          id: "sent",
          role: MESSAGE_ROLE.USER,
          parts: [
            { type: "text", text },
            { type: "file", mediaType: "image/gif", filename: "demo.gif", url },
          ],
        },
      ],
      { writing: false, readerId: undefined, toggles: NO_TOGGLES, now: 1, pullRequests: [] },
    );

    expect([...(card.wordPictures?.keys() ?? [])]).toEqual(["demo.gif"]);
    expect(line).toMatchObject({
      files: [],
      wordPictures: new Map([
        ["demo.gif", { key: "0", name: "demo.gif", url, pictureId: undefined }],
      ]),
    });
  });
});
