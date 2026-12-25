import { describe, expect, it } from "vitest";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import {
  filesLost,
  keptUndelivered,
  undeliveredFromKept,
  withUndeliveredFiles,
} from "./inbox-undelivered.js";
import { INBOX_REPLY } from "./inbox-wire.js";
import {
  EMPTY_UNSENT_SENDS,
  UNSENT_SEND_KIND,
  UNSENT_SEND_STATE,
  unsentSendsOf,
} from "./unsent-sends.js";

const ASK_ID = "8b3a2f10-4c5d-4e6f-8a9b-0c1d2e3f4a5b";

const whyOf = (failure: string) => `refused:${failure}`;

describe("unsentSendsOf", () => {
  it("returns EMPTY_UNSENT_SENDS when there are no queued, refused, or undelivered sends", () => {
    expect(unsentSendsOf({ queued: [], refused: [], undelivered: [], refusedWhy: whyOf })).toBe(
      EMPTY_UNSENT_SENDS,
    );
  });

  it("distinguishes queued sends from failed sends and counts Catch up answers separately", () => {
    const summary = unsentSendsOf({
      queued: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "queued-catch-up",
          itemId: "item-1",
          taskId: "task-1",
          text: "Ship it",
          answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED, choices: ["Yes"] },
          at: 200,
        },
        {
          kind: UNSENT_SEND_KIND.CHAT_SEND,
          key: "queued-chat",
          agentId: "agent-1",
          text: "Check status",
          at: 100,
        },
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "queued-reply",
          itemId: "item-2",
          taskId: null,
          text: "Follow-up",
          at: 300,
        },
      ],
      refused: [
        {
          kind: UNSENT_SEND_KIND.CHAT_SEND,
          key: "failed-chat",
          agentId: "agent-2",
          text: "Not permitted",
          at: 150,
          failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
        },
      ],
      undelivered: [
        {
          key: "failed-inbox",
          itemId: "item-3",
          taskId: "task-3",
          text: "With file",
          attachments: [],
          files: 1,
          at: 250,
          why: "Couldn't send",
        },
      ],
      refusedWhy: whyOf,
    });

    expect(summary.queuedCount).toBe(3);
    expect(summary.failedCount).toBe(2);
    expect(summary.totalCount).toBe(5);
    expect(summary.queuedInboxCount).toBe(2);
    expect(summary.queuedCatchUpCount).toBe(1);
    expect(summary.queued.map((send) => [send.key, send.state])).toEqual([
      ["queued-chat", UNSENT_SEND_STATE.QUEUED],
      ["queued-catch-up", UNSENT_SEND_STATE.QUEUED],
      ["queued-reply", UNSENT_SEND_STATE.QUEUED],
    ]);
    expect(summary.failed.map((send) => [send.key, send.state, send.why])).toEqual([
      ["failed-inbox", UNSENT_SEND_STATE.FAILED, "Couldn't send"],
      ["failed-chat", UNSENT_SEND_STATE.FAILED, `refused:${AGENT_CALL_FAILURE.NOT_PERMITTED}`],
    ]);
    expect(summary.failed[0]).toMatchObject({
      kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
      files: 1,
      filesLost: true,
    });
  });

  it("never lists a key as failed while it is still queued, and deduplicates undelivered over refused", () => {
    const summary = unsentSendsOf({
      queued: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "still-queued",
          itemId: "item-1",
          taskId: "task-1",
          text: "Waiting",
          at: 100,
        },
      ],
      refused: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "still-queued",
          itemId: "item-1",
          taskId: "task-1",
          text: "Waiting",
          at: 100,
          failure: AGENT_CALL_FAILURE.UNANSWERED,
        },
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "shared-failed",
          itemId: "item-2",
          taskId: "task-2",
          text: "Denied",
          at: 200,
          failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
        },
      ],
      undelivered: [
        {
          key: "still-queued",
          itemId: "item-1",
          taskId: "task-1",
          text: "Waiting",
          attachments: [],
          files: 0,
          at: 100,
          why: "No answer",
        },
        {
          key: "shared-failed",
          itemId: "item-2",
          taskId: "task-2",
          text: "Denied",
          attachments: [],
          files: 2,
          at: 200,
          why: "Permission denied",
        },
      ],
      refusedWhy: whyOf,
    });

    expect(summary.queued.map((send) => send.key)).toEqual(["still-queued"]);
    expect(summary.failed).toHaveLength(1);
    expect(summary.failed[0]).toMatchObject({
      key: "shared-failed",
      state: UNSENT_SEND_STATE.FAILED,
      why: "Permission denied",
      files: 2,
      filesLost: true,
    });
  });

  it("restores kept attachments onto an undelivered reply so filesLost clears for retry", () => {
    const photo = { name: "photo.jpg", mediaType: "image/jpeg", data: "aGVsbG8=" } as const;

    const original = {
      key: "failed-with-photo",
      itemId: "item-photo",
      taskId: "task-photo",
      text: "See attached",
      attachments: [photo],
      files: 1,
      at: 300,
      why: "No answer came back",
    };

    const relaunched = undeliveredFromKept(keptUndelivered(original));
    expect(filesLost(relaunched)).toBe(true);

    const restored = withUndeliveredFiles(relaunched, [photo]);
    expect(filesLost(restored)).toBe(false);
    expect(restored.attachments).toEqual([photo]);
    expect(withUndeliveredFiles(restored, [photo])).toBe(restored);

    const summary = unsentSendsOf({
      queued: [],
      undelivered: [restored],
      refusedWhy: whyOf,
    });

    expect(summary.failed[0]).toMatchObject({
      key: "failed-with-photo",
      files: 1,
      filesLost: false,
    });
  });

  it("carries attachment counts onto queued and refused file-only Inbox replies", () => {
    const file = { name: "shot.png", mediaType: "image/png", data: "AAAA" } as const;

    const summary = unsentSendsOf({
      queued: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "queued-file-only",
          itemId: "item-1",
          taskId: "task-1",
          text: "",
          attachments: [file],
          at: 100,
        },
      ],
      refused: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "refused-file-only",
          itemId: "item-2",
          taskId: "task-2",
          text: "",
          attachments: [file, file],
          at: 200,
          failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
        },
      ],
      refusedWhy: whyOf,
    });

    expect(summary.queued[0]).toMatchObject({
      key: "queued-file-only",
      files: 1,
      filesLost: false,
    });
    expect(summary.failed[0]).toMatchObject({
      key: "refused-file-only",
      files: 2,
      filesLost: false,
    });
  });
});
