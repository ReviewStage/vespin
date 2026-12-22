import { describe, expect, it } from "vitest";
import { type AgentAttachment, base64Bytes } from "./agent-wire.js";
import {
  type AgentDraftPicks,
  agentDraftPicksOf,
  COMPOSER_DRAFT_DEBOUNCE_MS,
  COMPOSER_DRAFT_PUT_REFUSAL,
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
  it("sends a draft's pictures once, keeps them by id, resends a gone one, and lays in another device's", async () => {
    const clock = makeFakeClock(1_000);
    const applied: Array<readonly AgentAttachment[]> = [];
    const puts: ComposerDraftPutParams[] = [];
    const stored = new Map<string, AgentAttachment>();
    const fromPhone: AgentAttachment = { ...PICTURE, name: "Picture 2", data: "cGhvbmU=" };
    let made = 0;

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, _text, files) => applied.push(files),
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);

        if (params.files?.some((file) => "id" in file && !stored.has(file.id)) === true) {
          return COMPOSER_DRAFT_PUT_REFUSAL.FILES_GONE;
        }

        return {
          updatedAt: params.updatedAt,
          files: (params.files ?? []).map((file) => {
            if ("id" in file)
              return { id: file.id, name: "Picture", mediaType: "image/png", byteCount: 5 };
            made += 1;
            const id = `file-${made}`;
            stored.set(id, file);

            return { id, name: "Picture", mediaType: "image/png", byteCount: 5 };
          }),
        };
      },
      remove: async () => undefined,
      file: async ({ fileId }) => stored.get(fileId),
    });

    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Like this [Picture 1]", [PICTURE]);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();
    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Like this, please [Picture 1]", [PICTURE]);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();

    expect(puts.map((put) => put.files)).toEqual([[PICTURE], [{ id: "file-1" }]]);

    stored.delete("file-1");
    const third: AgentAttachment = { ...PICTURE, name: "Picture 3", data: "dGhpcmQ=" };
    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Like this [Picture 1] [Picture 3]", [
      PICTURE,
      third,
    ]);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();
    await settle();

    expect(puts.slice(2).map((put) => put.files)).toEqual([
      [{ id: "file-1" }, third],
      [PICTURE, third],
    ]);

    stored.set("phone-file", fromPhone);

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: composerDraftPlaceKey(AGENT_PLACE),
        text: "Like this [Picture 1] and [Picture 2]",
        files: [
          { id: "file-2", name: "Picture 1", mediaType: "image/png", byteCount: 5 },
          { id: "phone-file", name: "Picture 2", mediaType: "image/png", byteCount: 5 },
        ],
        updatedAt: clock.now() + 10_000,
      }),
    ]);
    await settle();

    expect(applied).toEqual([[PICTURE], [PICTURE, fromPhone]]);
  });

  it("after a relaunch, keeps the phone's own pictures, uploads unsynced ones, and retries a failed read", async () => {
    const clock = makeFakeClock(1_000);
    const applied: Array<readonly AgentAttachment[]> = [];
    const puts: ComposerDraftPutParams[] = [];
    const reads: string[] = [];
    const saved: AgentAttachment = { ...PICTURE };
    const unsynced: AgentAttachment = { ...PICTURE, name: "Picture 3", data: "bmV3" };
    const fromOther: AgentAttachment = { ...PICTURE, name: "Picture 2", data: "b3RoZXI=" };
    let readable = false;

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, _text, files) => applied.push(files),
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
      localFiles: () => [saved, unsynced],
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);

        return {
          updatedAt: params.updatedAt,
          files: (params.files ?? []).map((file) => ({
            id: "id" in file ? file.id : "file-3",
            name: "Picture",
            mediaType: "image/png",
            byteCount: 3,
          })),
        };
      },
      remove: async () => undefined,
      file: async ({ fileId }) => {
        reads.push(fileId);

        return readable ? fromOther : undefined;
      },
    });

    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    const savedFile = {
      id: "file-1",
      name: "Picture 1",
      mediaType: "image/png",
      byteCount: base64Bytes(PICTURE.data),
    };

    const otherFile = { id: "file-2", name: "Picture 2", mediaType: "image/png", byteCount: 5 };

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: composerDraftPlaceKey(AGENT_PLACE),
        text: "Like [Picture 1] [Picture 2]",
        files: [savedFile, otherFile],
        updatedAt: 900,
      }),
    ]);
    await settle();

    expect(applied).toEqual([[saved, unsynced]]);
    expect(reads).toEqual(["file-2"]);

    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();

    expect(puts.map((put) => put.files)).toEqual([[{ id: "file-1" }, unsynced, { id: "file-2" }]]);

    readable = true;

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: composerDraftPlaceKey(AGENT_PLACE),
        text: puts[0]?.text ?? "",
        files: [
          savedFile,
          { id: "file-3", name: "Picture 3", mediaType: "image/png", byteCount: 2 },
          otherFile,
        ],
        updatedAt: puts[0]?.updatedAt ?? 0,
      }),
    ]);
    await settle();

    expect(reads).toEqual(["file-2", "file-2"]);
    expect(applied.at(-1)).toEqual([saved, unsynced, fromOther]);
  });

  it("keeps another device's unread pictures through a refused put and an erased text", async () => {
    const clock = makeFakeClock(1_000);
    const puts: ComposerDraftPutParams[] = [];
    const removes: ComposerDraftRemoveParams[] = [];
    const stored = new Set(["kept-a"]);
    const mine: AgentAttachment = { ...PICTURE };

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: () => undefined,
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);

        if (params.files?.some((file) => "id" in file && !stored.has(file.id)) === true) {
          return COMPOSER_DRAFT_PUT_REFUSAL.FILES_GONE;
        }

        return {
          updatedAt: params.updatedAt,
          files: (params.files ?? []).map((file) => {
            const id = "id" in file ? file.id : "file-1";
            stored.add(id);

            return { id, name: "Picture", mediaType: "image/png", byteCount: 8 };
          }),
        };
      },
      remove: async (params) => {
        removes.push(params);
      },
      file: () => new Promise(() => undefined),
    });

    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Mine [Picture 1]", [mine]);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: composerDraftPlaceKey(AGENT_PLACE),
        text: "Mine [Picture 1] [Picture 2]",
        files: [
          { id: "file-1", name: "Picture 1", mediaType: "image/png", byteCount: 8 },
          { id: "kept-a", name: "Picture 2", mediaType: "image/png", byteCount: 5 },
        ],
        updatedAt: clock.now() + 10_000,
      }),
    ]);

    stored.delete("file-1");
    clock.advance(20_000);
    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Edited [Picture 1] [Picture 2]", [mine]);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();
    await settle();

    expect(puts.slice(1).map((put) => put.files)).toEqual([
      [{ id: "file-1" }, { id: "kept-a" }],
      [mine, { id: "kept-a" }],
    ]);

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "", []);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();

    expect(removes).toEqual([]);
    expect(puts.at(-1)?.files).toEqual([{ id: "kept-a" }]);
  });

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

  it("carries a thread ask's picks and revision to the cloud and back, since the ask box and the thread box share its place", async () => {
    const clock = makeFakeClock(1_000);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const puts: ComposerDraftPutParams[] = [];
    const applied: Array<AgentDraftPicks | undefined> = [];

    const stored: AgentDraftPicks = {
      picks: { ...EMPTY_INBOX_DRAFT, choices: ["Friday"] },
      revision: 3,
    };

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, _text, _files, row) => applied.push(agentDraftPicksOf(row)),
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
      threadPicks: (agentId, thread) =>
        agentId === THREAD_PLACE.agentId && thread === THREAD_PLACE.thread ? stored : undefined,
    });

    sync.setTransport({
      put: async (params) => {
        puts.push(params);
      },
      remove: async () => undefined,
    });

    sync.noteAgentDraft(WORKSPACE_ID, THREAD_PLACE, "", [], stored);
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();
    sync.noteAgentDraft(WORKSPACE_ID, THREAD_PLACE, "Ship it Friday");
    clock.advance(COMPOSER_DRAFT_DEBOUNCE_MS);
    await settle();

    expect(puts.map(({ text, choices, revision }) => ({ text, choices, revision }))).toEqual([
      { text: "", choices: ["Friday"], revision: 3 },
      { text: "Ship it Friday", choices: ["Friday"], revision: 3 },
    ]);

    sync.reconcile([
      rowOf({
        place: THREAD_PLACE,
        placeKey: "agent:manager-1:thread-1",
        text: "Ship it",
        choices: ["Monday"],
        revision: 4,
        updatedAt: 9_000,
      }),
    ]);

    expect(applied).toEqual([
      {
        picks: { choices: ["Monday"], values: [], steps: undefined, press: undefined },
        revision: 4,
      },
    ]);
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
    expect(sync.clearAgentDraftOnSend(AGENT_PLACE)).toEqual({
      placeKey: "agent:agent-1",
      updatedAt: 3_100,
    });
    expect(removes).toEqual([]);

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

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

describe("composer-draft-sync race and healing guards", () => {
  it("serializes remove after an in-flight put on the same place so send never loses to an older put", async () => {
    const clock = makeFakeClock(1_000);
    const events: string[] = [];
    let releasePut: (() => void) | undefined;

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: () => undefined,
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async (params) => {
        events.push(`put:start:${params.updatedAt}`);
        await new Promise<void>((resolve) => {
          releasePut = resolve;
        });
        events.push(`put:end:${params.updatedAt}`);
      },
      remove: async (params) => {
        events.push(`remove:${params.updatedAt}`);
      },
    });

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Draft before send");
    sync.flushAgentDraft(AGENT_PLACE.agentId, undefined);
    expect(events).toEqual(["put:start:1000"]);

    clock.setTime(1_100);
    sync.clearAgentDraft(WORKSPACE_ID, AGENT_PLACE);
    expect(events).toEqual(["put:start:1000"]);

    releasePut?.();
    await flushMicrotasks();

    expect(events).toEqual(["put:start:1000", "put:end:1000", "remove:1100"]);
  });

  it("removes a lapsed draft only as this device read it, so another device's newer words stay", async () => {
    const clock = makeFakeClock(9_000);
    const applied: string[] = [];
    const removes: ComposerDraftRemoveParams[] = [];

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, text) => applied.push(text),
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async () => undefined,
      remove: async (params) => {
        removes.push(params);
      },
    });

    const placeKey = composerDraftPlaceKey(THREAD_PLACE);

    const picked = rowOf({
      place: THREAD_PLACE,
      placeKey,
      choices: ["Friday"],
      revision: 1,
      updatedAt: 5_000,
    });

    sync.reconcile([picked]);
    sync.lapseAgentDraft(WORKSPACE_ID, THREAD_PLACE);
    await flushMicrotasks();
    expect(removes).toEqual([{ workspaceId: WORKSPACE_ID, placeKey, updatedAt: 5_000 }]);

    sync.reconcile([{ ...picked, text: "Typed on the laptop", updatedAt: 5_001 }]);
    expect(applied).toEqual(["", "Typed on the laptop"]);
  });

  it("removes a stale cloud draft seen on reconcile after send, including pre-load sends and failed removes", async () => {
    const clock = makeFakeClock(2_000);
    const appliedAgents: string[] = [];
    const appliedInboxes: string[] = [];
    const removes: ComposerDraftRemoveParams[] = [];
    let failNextRemove = false;

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: (_agentId, _thread, text) => appliedAgents.push(text),
      onClearAgent: () => undefined,
      onApplyInbox: (itemId) => appliedInboxes.push(itemId),
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async () => undefined,
      remove: async (params) => {
        removes.push(params);

        if (failNextRemove) {
          failNextRemove = false;
          throw new Error("network");
        }
      },
    });

    sync.clearAgentDraft(WORKSPACE_ID, AGENT_PLACE);
    expect(removes).toEqual([]);

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: "agent:agent-1",
        text: "Old draft from desktop",
        updatedAt: 1_500,
      }),
    ]);

    expect(appliedAgents).toEqual([]);
    expect(removes).toEqual([
      {
        workspaceId: WORKSPACE_ID,
        placeKey: "agent:agent-1",
        updatedAt: 2_000,
      },
    ]);

    clock.setTime(3_000);
    sync.noteInboxDraft(
      WORKSPACE_ID,
      INBOX_PLACE,
      { ...EMPTY_INBOX_DRAFT, note: "Replying", choices: ["Ship"] },
      7,
    );
    sync.flushInboxDraft(INBOX_PLACE.itemId);

    failNextRemove = true;
    clock.setTime(3_100);
    sync.clearInboxDraft(WORKSPACE_ID, INBOX_PLACE);
    await flushMicrotasks();
    expect(removes).toHaveLength(2);

    sync.reconcile([
      rowOf({
        place: INBOX_PLACE,
        placeKey: "inbox:item-1",
        text: "Replying",
        choices: ["Ship"],
        revision: 7,
        updatedAt: 3_000,
      }),
    ]);
    await flushMicrotasks();

    expect(appliedInboxes).toEqual([]);
    expect(removes).toHaveLength(3);
    expect(removes[2]).toEqual({
      workspaceId: WORKSPACE_ID,
      placeKey: "inbox:item-1",
      updatedAt: 3_100,
    });
  });

  it("drops queued writes across reset so a prior account's draft never runs on the next account's transport", async () => {
    const clock = makeFakeClock(1_000);
    let releaseFirst: (() => void) | undefined;
    const nextAccountCalls: string[] = [];

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: () => undefined,
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async () => {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      },
      remove: async () => undefined,
    });

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Account A draft");
    sync.flushAgentDraft(AGENT_PLACE.agentId, undefined);
    clock.setTime(1_100);
    sync.clearAgentDraft(WORKSPACE_ID, AGENT_PLACE);

    sync.reset();
    sync.setTransport({
      put: async (params) => {
        nextAccountCalls.push(`put:${params.placeKey}`);
      },
      remove: async (params) => {
        nextAccountCalls.push(`remove:${params.placeKey}`);
      },
    });

    releaseFirst?.();
    await flushMicrotasks();

    expect(nextAccountCalls).toEqual([]);
  });

  it("does not delete a fresh draft's equal-timestamp echo after observing an empty snapshot", async () => {
    const clock = makeFakeClock(1_000);
    const removes: ComposerDraftRemoveParams[] = [];
    let releasePut: (() => void) | undefined;

    const sync = createComposerDraftSync({
      now: clock.now,
      schedule: clock.schedule,
      onApplyAgent: () => undefined,
      onClearAgent: () => undefined,
      onApplyInbox: () => undefined,
      onClearInbox: () => undefined,
    });

    sync.setTransport({
      put: async () => {
        await new Promise<void>((resolve) => {
          releasePut = resolve;
        });
      },
      remove: async (params) => {
        removes.push(params);
      },
    });

    sync.noteAgentDraft(WORKSPACE_ID, AGENT_PLACE, "Replacement draft");
    sync.flushAgentDraft(AGENT_PLACE.agentId, undefined);

    sync.reconcile([]);

    releasePut?.();
    await flushMicrotasks();

    sync.reconcile([
      rowOf({
        place: AGENT_PLACE,
        placeKey: "agent:agent-1",
        text: "Replacement draft",
        updatedAt: 1_000,
      }),
    ]);

    expect(removes).toEqual([]);
  });
});
