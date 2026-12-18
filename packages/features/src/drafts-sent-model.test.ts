import { describe, expect, it } from "vitest";
import { AGENT_KIND } from "./agent-wire.js";
import { COMPOSER_DRAFT_PLACE, type ComposerDraftRow } from "./composer-draft-wire.js";
import {
  DRAFTS_SENT_WORDS,
  DRAFTS_TAB,
  draftHasContent,
  draftPickSummary,
  draftPlaceTitle,
  INBOX_OPENING,
  inboxOpening,
  initialDraftsTab,
  type ListedComposerDraft,
  mergeWorkspaceDrafts,
  sentDestination,
  sentPlaceTitle,
  sentPreviewText,
  sortComposerDrafts,
  unsentAgentId,
  unsentCanRetry,
  unsentPlaceTitle,
  unsentPreviewText,
  unsentStatusLine,
  workspaceUnsentSends,
} from "./drafts-sent-model.js";
import { UNDELIVERED_FILES_LOST, UNDELIVERED_WORDS } from "./inbox-undelivered.js";
import { INBOX_REPLY, INBOX_STATUS } from "./inbox-wire.js";
import { LINK_DESTINATION } from "./link-grammar.js";
import { SENT_PLACE, type SentRow } from "./sent-wire.js";
import { UNSENT_SEND_KIND, UNSENT_SEND_STATE, type UnsentSend } from "./unsent-sends.js";

const AGENT_1 = "11111111-1111-4111-8111-111111111111";
const AGENT_2 = "22222222-2222-4222-8222-222222222222";
const WORKSPACE_1 = "workspace-1";

function sentRow(overrides: Partial<SentRow> = {}): SentRow {
  return {
    id: "sent-1",
    place: SENT_PLACE.TRANSCRIPT,
    text: "Ship it",
    sentAt: 1000,
    agentId: AGENT_1,
    agentTitle: "Builder",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: null,
    threadRoot: null,
    ...overrides,
  };
}

function cloudRow(overrides: Partial<ComposerDraftRow> = {}): ComposerDraftRow {
  return {
    id: "draft-1",
    workspaceId: WORKSPACE_1,
    placeKey: `agent:${AGENT_1}`,
    place: { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId: AGENT_1 },
    text: "Unsent note",
    choices: null,
    values: null,
    steps: null,
    press: null,
    revision: null,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("sentDestination", () => {
  it("routes transcript messages to the message id on the agent or task", () => {
    expect(sentDestination(sentRow({ id: "msg-1", taskId: "task-1" }), true)).toEqual({
      kind: LINK_DESTINATION.MESSAGE,
      taskId: "task-1",
      agentId: AGENT_1,
      messageId: "msg-1",
    });
  });

  it("routes chat messages to threadRoot when present, otherwise chatId, otherwise agent", () => {
    expect(
      sentDestination(
        sentRow({ place: SENT_PLACE.CHAT, chatId: "chat-1", threadRoot: "root-1" }),
        true,
      ),
    ).toEqual({
      kind: LINK_DESTINATION.MESSAGE,
      agentId: AGENT_1,
      messageId: "root-1",
    });

    expect(
      sentDestination(
        sentRow({ place: SENT_PLACE.CHAT, chatId: "chat-1", threadRoot: null }),
        true,
      ),
    ).toEqual({
      kind: LINK_DESTINATION.MESSAGE,
      agentId: AGENT_1,
      messageId: "chat-1",
    });

    expect(
      sentDestination(sentRow({ place: SENT_PLACE.CHAT, chatId: null, threadRoot: null }), true),
    ).toEqual({
      kind: LINK_DESTINATION.AGENT,
      agentId: AGENT_1,
    });
  });

  it("routes inbox item replies to threadRoot, manager agent, inbox item, or agent when inbox is off", () => {
    expect(
      sentDestination(
        sentRow({ place: SENT_PLACE.ITEM, itemId: "item-1", threadRoot: "root-1" }),
        true,
      ),
    ).toEqual({
      kind: LINK_DESTINATION.MESSAGE,
      agentId: AGENT_1,
      messageId: "root-1",
    });

    expect(
      sentDestination(sentRow({ place: SENT_PLACE.ITEM, itemId: "item-1" }), true, true),
    ).toEqual({
      kind: LINK_DESTINATION.AGENT,
      agentId: AGENT_1,
    });

    expect(
      sentDestination(
        sentRow({ place: SENT_PLACE.ITEM, itemId: "item-1", taskId: "task-1" }),
        true,
        false,
      ),
    ).toEqual({
      kind: LINK_DESTINATION.INBOX_ITEM,
      taskId: "task-1",
      itemId: "item-1",
    });

    expect(
      sentDestination(sentRow({ place: SENT_PLACE.ITEM, itemId: "item-1" }), false, false),
    ).toEqual({
      kind: LINK_DESTINATION.AGENT,
      agentId: AGENT_1,
    });
  });
});

describe("inboxOpening", () => {
  const manager = { kind: AGENT_KIND.MANAGER, taskId: null };
  const coder = { taskId: "task-1" };

  it("opens a held Manager ask in its chat", () => {
    expect(inboxOpening({ agentId: AGENT_1, key: "a1b2c3d4" }, manager)).toEqual({
      kind: INBOX_OPENING.CHAT,
      agentId: AGENT_1,
      message: "a1b2c3d4",
    });
  });

  it("asks where a Manager's or an unknown agent's thread stands rather than opening it as an Inbox thread", () => {
    expect(inboxOpening(undefined, manager)).toEqual({ kind: INBOX_OPENING.HOME });
    expect(inboxOpening(undefined, undefined)).toEqual({ kind: INBOX_OPENING.HOME });
  });

  it("opens a thread the phone does not hold at its Manager's chat once its home is read", () => {
    const askedHome = { agentId: AGENT_1, taskId: null, messageId: "a1b2c3d4" };
    const postedHome = { agentId: AGENT_1, taskId: null };

    expect(inboxOpening(undefined, undefined, askedHome)).toEqual({
      kind: INBOX_OPENING.CHAT,
      agentId: AGENT_1,
      message: "a1b2c3d4",
    });
    expect(inboxOpening(undefined, manager, postedHome)).toEqual({
      kind: INBOX_OPENING.AGENT,
      agentId: AGENT_1,
    });
    expect(inboxOpening(undefined, undefined, postedHome)).toEqual({
      kind: INBOX_OPENING.AGENT,
      agentId: AGENT_1,
    });
    expect(inboxOpening(undefined, undefined, { agentId: AGENT_2, taskId: "task-1" })).toEqual({
      kind: INBOX_OPENING.THREAD,
    });
    expect(inboxOpening(undefined, coder, { agentId: AGENT_2, taskId: "task-1" })).toEqual({
      kind: INBOX_OPENING.THREAD,
    });
  });

  it("opens a coding agent's thread as an Inbox thread", () => {
    expect(inboxOpening(undefined, coder)).toEqual({ kind: INBOX_OPENING.THREAD });
    expect(inboxOpening({ agentId: AGENT_2, key: "thread-key" }, coder)).toEqual({
      kind: INBOX_OPENING.THREAD,
    });
    expect(inboxOpening({ agentId: AGENT_2, key: "a1b2c3d4" }, coder)).toEqual({
      kind: INBOX_OPENING.THREAD,
    });
  });
});

describe("sentPlaceTitle and sentPreviewText", () => {
  it("labels item replies by title or Reply, and threaded chats as Thread", () => {
    expect(sentPlaceTitle(sentRow({ place: SENT_PLACE.ITEM, itemTitle: "Approve deploy" }))).toBe(
      "Approve deploy",
    );
    expect(sentPlaceTitle(sentRow({ place: SENT_PLACE.ITEM, itemTitle: null }))).toBe(
      DRAFTS_SENT_WORDS.REPLY,
    );
    expect(sentPlaceTitle(sentRow({ place: SENT_PLACE.CHAT, threadRoot: "root-1" }))).toBe(
      DRAFTS_SENT_WORDS.THREAD,
    );
    expect(sentPlaceTitle(sentRow({ place: SENT_PLACE.TRANSCRIPT }))).toBeUndefined();
  });

  it("falls back from text to answers or files for sent preview", () => {
    expect(sentPreviewText(sentRow({ text: "Hello" }))).toBe("Hello");
    expect(
      sentPreviewText(
        sentRow({
          text: "   ",
          answers: {
            ask: "ask-1",
            reply: INBOX_REPLY.ANSWERED,
            choices: ["Yes"],
            values: [{ label: "Env", value: "prod" }],
            steps: [0, 1],
          },
        }),
      ),
    ).toBe("Yes · Env: prod · 2 checked");
    expect(
      sentPreviewText(
        sentRow({
          text: "",
          files: [{ name: "shot.png", mediaType: "image/png" }],
        }),
      ),
    ).toBe("shot.png");
    expect(
      sentPreviewText(
        sentRow({
          text: "",
          files: [
            { name: "a.png", mediaType: "image/png" },
            { name: "b.png", mediaType: "image/png" },
          ],
        }),
      ),
    ).toBe("2 files");
  });
});

describe("draft helpers and mergeWorkspaceDrafts", () => {
  it("formats pick summaries and titles", () => {
    expect(
      draftPickSummary({
        choices: ["Ship now"],
        values: [
          { label: "Target", value: "main" },
          { label: "Empty", value: "   " },
        ],
        steps: [0],
        press: INBOX_REPLY.ANSWERED,
      }),
    ).toEqual(["Ship now", "Target: main", "1 checked"]);

    expect(
      draftPlaceTitle(
        { kind: COMPOSER_DRAFT_PLACE.INBOX, taskId: null, agentId: AGENT_1, itemId: "item-1" },
        "Pick region",
      ),
    ).toBe("Pick region");

    expect(
      draftPlaceTitle({
        kind: COMPOSER_DRAFT_PLACE.AGENT,
        taskId: null,
        agentId: AGENT_1,
        thread: "root-1",
      }),
    ).toBe(DRAFTS_SENT_WORDS.THREAD);
  });

  it("merges cloud and local drafts, filters by workspace/agent/inbox, honors clears, and sorts newest first", () => {
    const local: readonly ListedComposerDraft[] = [
      {
        placeKey: `agent:${AGENT_1}`,
        place: { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId: AGENT_1 },
        text: "Newer local text",
        attachmentCount: 1,
        choices: [],
        values: [],
        updatedAt: 3000,
      },
    ];

    const cloud: readonly ComposerDraftRow[] = [
      cloudRow({ text: "Stale cloud text", updatedAt: 1000 }),
      cloudRow({
        id: "draft-2",
        placeKey: `inbox:item-1`,
        place: {
          kind: COMPOSER_DRAFT_PLACE.INBOX,
          taskId: null,
          agentId: AGENT_2,
          itemId: "item-1",
        },
        text: "Inbox reply draft",
        updatedAt: 2000,
      }),
      cloudRow({
        id: "draft-cleared",
        placeKey: `agent:${AGENT_2}:thread-1`,
        place: {
          kind: COMPOSER_DRAFT_PLACE.AGENT,
          taskId: null,
          agentId: AGENT_2,
          thread: "thread-1",
        },
        text: "Deleted locally",
        updatedAt: 1500,
      }),
      cloudRow({
        id: "draft-other-ws",
        workspaceId: "workspace-other",
        placeKey: `agent:${AGENT_2}`,
        place: { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId: AGENT_2 },
        text: "Other workspace",
        updatedAt: 5000,
      }),
    ];

    const merged = mergeWorkspaceDrafts({
      workspaceId: WORKSPACE_1,
      cloud,
      local,
      clearedLocal: new Map([[`agent:${AGENT_2}:thread-1`, 2500]]),
      agentIds: new Set([AGENT_1, AGENT_2]),
      inboxOn: true,
    });

    expect(merged.map((d) => [d.placeKey, d.text, d.attachmentCount])).toEqual([
      [`agent:${AGENT_1}`, "Newer local text", 1],
      ["inbox:item-1", "Inbox reply draft", 0],
    ]);

    const withoutInbox = mergeWorkspaceDrafts({
      workspaceId: WORKSPACE_1,
      cloud,
      local,
      agentIds: new Set([AGENT_1, AGENT_2]),
      inboxOn: false,
    });

    expect(withoutInbox.map((d) => d.placeKey)).toEqual([
      `agent:${AGENT_1}`,
      `agent:${AGENT_2}:thread-1`,
    ]);
  });

  it("checks draft content and sorts stably by updatedAt descending", () => {
    expect(
      draftHasContent({
        text: "  ",
        attachmentCount: 0,
        choices: [],
        values: [],
      }),
    ).toBe(false);

    expect(
      draftHasContent({
        text: "",
        attachmentCount: 1,
        choices: [],
        values: [],
      }),
    ).toBe(true);

    expect(
      sortComposerDrafts([
        { placeKey: "b", updatedAt: 100 },
        { placeKey: "a", updatedAt: 100 },
        { placeKey: "c", updatedAt: 200 },
      ]).map((d) => d.placeKey),
    ).toEqual(["c", "a", "b"]);
  });

  it("hides pick-only inbox drafts whose item moved past the draft revision or closed, while keeping worded drafts without their lapsed picks", () => {
    const lapsedRevision = cloudRow({
      id: "draft-lapsed-rev",
      placeKey: "inbox:item-lapsed",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-lapsed",
      },
      text: "",
      choices: ["Ship tonight"],
      revision: 1,
      updatedAt: 2000,
    });

    const resolvedItem = cloudRow({
      id: "draft-resolved",
      placeKey: "inbox:item-resolved",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-resolved",
      },
      text: "",
      choices: ["Approve"],
      revision: 2,
      updatedAt: 2100,
    });

    const activePick = cloudRow({
      id: "draft-active",
      placeKey: "inbox:item-open",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-open",
      },
      text: "",
      choices: ["Continue"],
      revision: 3,
      updatedAt: 2200,
    });

    const wordedWithLapsedPick = cloudRow({
      id: "draft-worded",
      placeKey: "inbox:item-worded",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-worded",
      },
      text: "Still typing a note",
      choices: ["Old option"],
      revision: 1,
      updatedAt: 2300,
    });

    const revisionlessPickOnly = cloudRow({
      id: "draft-legacy-pick",
      placeKey: "inbox:item-legacy-pick",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-legacy-pick",
      },
      text: "",
      choices: ["Old iOS pick"],
      revision: null,
      updatedAt: 2400,
    });

    const revisionlessWorded = cloudRow({
      id: "draft-legacy-worded",
      placeKey: "inbox:item-legacy-worded",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-legacy-worded",
      },
      text: "Legacy note",
      choices: ["Old iOS pick"],
      revision: null,
      updatedAt: 2500,
    });

    const items = new Map([
      ["item-lapsed", { revision: 2, status: INBOX_STATUS.OPEN }],
      ["item-resolved", { revision: 2, status: INBOX_STATUS.CLOSED }],
      ["item-open", { revision: 3, status: INBOX_STATUS.OPEN }],
      ["item-worded", { revision: 4, status: INBOX_STATUS.OPEN }],
      ["item-legacy-pick", { revision: 2, status: INBOX_STATUS.OPEN }],
      ["item-legacy-worded", { revision: 2, status: INBOX_STATUS.OPEN }],
    ]);

    const merged = mergeWorkspaceDrafts({
      workspaceId: WORKSPACE_1,
      cloud: [
        lapsedRevision,
        resolvedItem,
        activePick,
        wordedWithLapsedPick,
        revisionlessPickOnly,
        revisionlessWorded,
      ],
      local: [],
      agentIds: new Set([AGENT_1]),
      inboxOn: true,
      inboxItemOf: (place) => items.get(place.itemId),
    });

    expect(merged.map((d) => [d.placeKey, d.text, d.choices])).toEqual([
      ["inbox:item-legacy-worded", "Legacy note", []],
      ["inbox:item-worded", "Still typing a note", []],
      ["inbox:item-open", "", ["Continue"]],
    ]);
  });

  it("lists only the picks a box would open on: an open ask's at its revision, never a settled or missing ask's", () => {
    const threadPlace = (thread: string) =>
      ({ kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId: AGENT_1, thread }) as const;

    const missingAsk = cloudRow({
      id: "draft-missing",
      placeKey: "inbox:item-missing",
      place: {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: null,
        agentId: AGENT_1,
        itemId: "item-missing",
      },
      text: "",
      choices: ["1 checked"],
      revision: 1,
      updatedAt: 3000,
    });

    const settledThread = cloudRow({
      id: "draft-settled-thread",
      placeKey: `agent:${AGENT_1}:thread-settled`,
      place: threadPlace("thread-settled"),
      text: "",
      choices: ["Ship it"],
      revision: 2,
      updatedAt: 3100,
    });

    const openThread = cloudRow({
      id: "draft-open-thread",
      placeKey: `agent:${AGENT_1}:thread-open`,
      place: threadPlace("thread-open"),
      text: "Plain text, please",
      choices: ["Rendered markdown"],
      revision: 5,
      updatedAt: 3200,
    });

    const asks = new Map([
      ["thread-settled", { revision: 3, status: INBOX_STATUS.ANSWERED }],
      ["thread-open", { revision: 5, status: INBOX_STATUS.OPEN }],
    ]);

    const merged = mergeWorkspaceDrafts({
      workspaceId: WORKSPACE_1,
      cloud: [missingAsk, settledThread, openThread],
      local: [],
      agentIds: new Set([AGENT_1]),
      inboxOn: true,
      inboxItemOf: () => undefined,
      threadAskOf: (place) => (place.thread === undefined ? undefined : asks.get(place.thread)),
    });

    expect(merged.map((d) => [d.placeKey, d.text, d.choices])).toEqual([
      [`agent:${AGENT_1}:thread-open`, "Plain text, please", ["Rendered markdown"]],
    ]);
  });
});

describe("unsent sends helpers", () => {
  it("defaults to Unsent when failed sends exist and Drafts otherwise", () => {
    expect(initialDraftsTab(0)).toBe(DRAFTS_TAB.DRAFTS);
    expect(initialDraftsTab(2)).toBe(DRAFTS_TAB.UNSENT);
  });

  it("formats unsent place titles, previews, status lines, and retry eligibility", () => {
    const queuedInbox: UnsentSend = {
      kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
      key: "q-inbox",
      state: UNSENT_SEND_STATE.QUEUED,
      itemId: "item-1",
      taskId: null,
      text: "",
      answers: {
        ask: "ask-1",
        reply: INBOX_REPLY.ANSWERED,
        choices: ["Approve"],
        steps: [0, 1],
      },
      files: 0,
      filesLost: false,
      at: 1000,
    };

    const failedFilesLost: UnsentSend = {
      kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
      key: "f-files",
      state: UNSENT_SEND_STATE.FAILED,
      itemId: "item-2",
      taskId: "task-1",
      text: "  ",
      files: 2,
      filesLost: true,
      at: 2000,
      why: "No answer",
    };

    const failedChat: UnsentSend = {
      kind: UNSENT_SEND_KIND.CHAT_SEND,
      key: "f-chat",
      state: UNSENT_SEND_STATE.FAILED,
      agentId: AGENT_1,
      threadRoot: "root-1",
      text: "Check the deploy",
      at: 3000,
    };

    expect(unsentPlaceTitle(queuedInbox, "Deploy approval")).toBe("Deploy approval");
    expect(unsentPlaceTitle(queuedInbox)).toBe(DRAFTS_SENT_WORDS.REPLY);
    expect(unsentPlaceTitle(failedChat)).toBe(DRAFTS_SENT_WORDS.THREAD);
    expect(unsentPlaceTitle({ ...failedChat, threadRoot: undefined })).toBeUndefined();

    expect(unsentPreviewText(queuedInbox)).toBe("Approve, 2 checked");
    expect(unsentPreviewText(failedFilesLost)).toBe("2 files");
    expect(unsentPreviewText(failedChat)).toBe("Check the deploy");

    expect(unsentStatusLine(queuedInbox)).toBeUndefined();
    expect(unsentStatusLine(failedFilesLost)).toBe(UNDELIVERED_FILES_LOST);
    expect(unsentStatusLine(failedChat)).toBe(UNDELIVERED_WORDS.NOT_DELIVERED);
    expect(unsentStatusLine({ ...failedChat, why: "You can't do this on this agent." })).toBe(
      UNDELIVERED_WORDS.NOT_DELIVERED,
    );

    expect(unsentCanRetry(queuedInbox)).toBe(false);
    expect(unsentCanRetry(failedFilesLost)).toBe(false);
    expect(unsentCanRetry(failedChat)).toBe(true);

    expect(unsentAgentId(failedChat, AGENT_2)).toBe(AGENT_1);
    expect(unsentAgentId(queuedInbox, AGENT_2)).toBe(AGENT_2);
    expect(unsentAgentId(queuedInbox)).toBeUndefined();
  });

  it("filters unsent sends by workspace while keeping sends whose workspace is not yet known", () => {
    const sends: readonly UnsentSend[] = [
      {
        kind: UNSENT_SEND_KIND.CHAT_SEND,
        key: "ws-1",
        state: UNSENT_SEND_STATE.FAILED,
        agentId: AGENT_1,
        text: "Mine",
        at: 1000,
      },
      {
        kind: UNSENT_SEND_KIND.CHAT_SEND,
        key: "ws-2",
        state: UNSENT_SEND_STATE.FAILED,
        agentId: AGENT_2,
        text: "Other",
        at: 2000,
      },
      {
        kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
        key: "ws-unknown",
        state: UNSENT_SEND_STATE.QUEUED,
        itemId: "item-unknown",
        taskId: null,
        text: "Unloaded",
        files: 0,
        filesLost: false,
        at: 3000,
      },
    ];

    const workspaces = new Map([
      ["ws-1", WORKSPACE_1],
      ["ws-2", "workspace-2"],
    ]);

    expect(
      workspaceUnsentSends(sends, WORKSPACE_1, (send) => workspaces.get(send.key)).map(
        (send) => send.key,
      ),
    ).toEqual(["ws-1", "ws-unknown"]);
  });
});
