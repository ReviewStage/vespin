import { describe, expect, it } from "vitest";
import type { AgentAttachment } from "./agent-wire.js";
import {
  COMPOSER_DRAFT_DEBOUNCE_MS,
  createComposerDraftSync,
  inboxDraftClearedFromCloud,
  inboxDraftFromCloud,
  withLocalAttachmentMarkers,
} from "./composer-draft-sync.js";
import type { ComposerDraftPutParams, ComposerDraftRemoveParams } from "./composer-draft-view.js";
import {
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftRow,
  composerDraftPlaceKey,
} from "./composer-draft-wire.js";
import { EMPTY_INBOX_DRAFT } from "./inbox-draft.js";
import { INBOX_REPLY } from "./inbox-wire.js";

const WORKSPACE_ID = "ws-1";

const AGENT_PLACE = {
  kind: COMPOSER_DRAFT_PLACE.AGENT,
  taskId: "task-1",
  agentId: "agent-1",
} as const;

const THREAD_PLACE = {
  kind: COMPOSER_DRAFT_PLACE.AGENT,
  taskId: null,
  agentId: "manager-1",
  thread: "thread-1",
} as const;

const INBOX_PLACE = {
  kind: COMPOSER_DRAFT_PLACE.INBOX,
  taskId: "task-1",
  agentId: "agent-1",
  itemId: "item-1",
} as const;

const PICTURE: AgentAttachment = {
  name: "Picture 1",
  mediaType: "image/png",
  data: "iVBORw0KGgo=",
};

function rowOf(
  overrides: Partial<ComposerDraftRow> & Pick<ComposerDraftRow, "place" | "placeKey">,
): ComposerDraftRow {
  return {
    id: overrides.placeKey,
    workspaceId: WORKSPACE_ID,
    text: "",
    choices: null,
    values: null,
    steps: null,
    press: null,
    revision: null,
    updatedAt: 1_000,
    ...overrides,
  };
}

function makeFakeClock(start = 1_000) {
  let time = start;
  let nextId = 1;
  const timers = new Map<number, { readonly at: number; readonly fn: () => void }>();

  return {
    now: () => time,
    setTime: (next: number) => {
      time = next;
    },
    schedule: (fn: () => void, ms: number) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, { at: time + ms, fn });

      return () => {
        timers.delete(id);
      };
    },
    advance: (ms: number) => {
      time += ms;

      for (const [id, entry] of [...timers]) {
        if (entry.at <= time) {
          timers.delete(id);
          entry.fn();
        }
      }
    },
  };
}

describe("composerDraftPlaceKey", () => {
  it("formats agent, thread, and inbox place keys consistently", () => {
    expect(composerDraftPlaceKey(AGENT_PLACE)).toBe("agent:agent-1");
    expect(composerDraftPlaceKey(THREAD_PLACE)).toBe("agent:manager-1:thread-1");
    expect(composerDraftPlaceKey(INBOX_PLACE)).toBe("inbox:item-1");
  });
});

describe("local attachment preservation", () => {
  it("keeps local attachments and their markers when applying or clearing cloud inbox drafts", () => {
    const remote = rowOf({
      place: INBOX_PLACE,
      placeKey: "inbox:item-1",
      text: "Updated from Mac",
      choices: ["Ship it"],
      values: [{ label: "Port", value: 3000 }],
      steps: [0, 1],
      press: INBOX_REPLY.DONE,
      updatedAt: 2_000,
    });

    const applied = inboxDraftFromCloud(remote, [PICTURE]);
    expect(applied.attachments).toEqual([PICTURE]);
    expect(applied.note).toBe("Updated from Mac [Picture 1] ");
    expect(applied.choices).toEqual(["Ship it"]);
    expect(applied.values).toEqual([{ label: "Port", value: 3000 }]);
    expect(applied.steps).toEqual([0, 1]);
    expect(applied.press).toBe(INBOX_REPLY.DONE);

    const cleared = inboxDraftClearedFromCloud([PICTURE]);
    expect(cleared.attachments).toEqual([PICTURE]);
    expect(cleared.note).toBe("[Picture 1] ");
    expect(cleared.choices).toEqual([]);
    expect(cleared.values).toEqual([]);
  });

  it("does not duplicate an existing local attachment marker", () => {
    expect(withLocalAttachmentMarkers("See [Picture 1] here", ["Picture 1"])).toBe(
      "See [Picture 1] here",
    );
  });
});

describe("createComposerDraftSync", () => {
  it("applies newer remote drafts and ignores stale remote rows", () => {
    const clock = makeFakeClock(2_000);
    const appliedAgents: Array<{ agentId: string; thread: string | undefined; text: string }> = [];
    const appliedInboxes: Array<{ itemId: string; row: ComposerDraftRow }> = [];
    const puts: ComposerDraftPutParams[] = [];
    const removes: ComposerDraftRemoveParams[] = [];

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (agentId, thread, text) => appliedAgents.push({ agentId, thread, text }),
      onClearAgent: () => undefined,
      onApplyInbox: (itemId, row) => appliedInboxes.push({ itemId, row }),
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);
      },
      remove: async (params) => {
        removes.push(params);
      },
    });

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Local iOS edit");

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: "agent:agent-1",
        text: "Stale desktop edit",
        updatedAt: 1_500,
      }),
    ]);

    expect(appliedAgents).toEqual([]);

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: "agent:agent-1",
        text: "Newer desktop edit",
        updatedAt: 2_500,
      }),
      rowOf({
        place: INBOX_PLACE,
        placeKey: "inbox:item-1",
        text: "Picked option",
        choices: ["Option A"],
        updatedAt: 2_600,
      }),
    ]);

    expect(appliedAgents).toEqual([
      { agentId: "agent-1", thread: undefined, text: "Newer desktop edit" },
    ]);
    expect(
      appliedInboxes.map((entry) => [entry.itemId, entry.row.text, entry.row.choices]),
    ).toEqual([["item-1", "Picked option", ["Option A"]]]);

    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    expect(puts).toEqual([]);
    expect(removes).toEqual([]);
  });

  it("debounces edits, flushes on blur/background, and removes on send without stale resurrection", () => {
    const clock = makeFakeClock(1_000);
    const clearedAgents: Array<{ agentId: string; thread: string | undefined }> = [];
    const clearedInboxes: string[] = [];
    const appliedAgents: string[] = [];
    const puts: ComposerDraftPutParams[] = [];
    const removes: ComposerDraftRemoveParams[] = [];

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, text) => appliedAgents.push(text),
      onClearAgent: (agentId, thread) => clearedAgents.push({ agentId, thread }),
      onApplyInbox: () => undefined,
      onClearInbox: (itemId) => clearedInboxes.push(itemId),
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);
      },
      remove: async (params) => {
        removes.push(params);
      },
    });

    sync.noteAgentDraft(WORKSPACE_ID, THREAD_PLACE, "First");
    clock.advance(500);
    sync.noteAgentDraft(WORKSPACE_ID, THREAD_PLACE, "First updated");
    expect(puts).toEqual([]);

    sync.flushAgentDraft(THREAD_PLACE.agentId, THREAD_PLACE.thread);
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({
      workspaceId: WORKSPACE_ID,
      placeKey: "agent:manager-1:thread-1",
      text: "First updated",
      updatedAt: 1_500,
    });

    sync.noteInboxDraft(WORKSPACE_ID, INBOX_PLACE, {
      ...EMPTY_INBOX_DRAFT,
      note: "Looks good",
      choices: ["Approve"],
      attachments: [PICTURE],
    });
    sync.flushAll();
    expect(puts).toHaveLength(2);
    expect(puts[1]).toMatchObject({
      workspaceId: WORKSPACE_ID,
      placeKey: "inbox:item-1",
      text: "Looks good",
      choices: ["Approve"],
    });

    sync.reconcile([]);
    expect(clearedAgents).toEqual([{ agentId: "manager-1", thread: "thread-1" }]);
    expect(clearedInboxes).toEqual(["item-1"]);

    clock.setTime(3_000);
    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Sending now");
    clock.setTime(3_100);
    sync.clearAgentDraftOnSend(WORKSPACE_ID, AGENT_PLACE);

    expect(removes).toEqual([
      {
        workspaceId: WORKSPACE_ID,
        placeKey: "agent:agent-1",
        updatedAt: 3_100,
      },
    ]);

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: "agent:agent-1",
        text: "Sending now",
        updatedAt: 3_000,
      }),
    ]);

    expect(appliedAgents).toEqual([]);
  });
});
