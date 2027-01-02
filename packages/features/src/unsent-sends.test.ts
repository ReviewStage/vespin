import { describe, expect, it } from "vitest";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import {
  filesLost,
  keptUndelivered,
  undeliveredFromKept,
  withUndeliveredFiles,
} from "./inbox-undelivered.js";
import { type RefusedSendInput, UNSENT_SEND_KIND, unsentSendsOf } from "./unsent-sends.js";

const _ASK_ID = "8b3a2f10-4c5d-4e6f-8a9b-0c1d2e3f4a5b";

const whyOf = ({ failure }: RefusedSendInput) => `refused:${failure}`;

describe("unsentSendsOf", () => {
  it("lists undelivered and refused sends newest first, an undelivered one over a refused one under its key", () => {
    const summary = unsentSendsOf({
      refused: [
        {
          kind: UNSENT_SEND_KIND.CHAT_SEND,
          key: "failed-chat",
          agentId: "agent-2",
          text: "Not permitted",
          at: 150,
          failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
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

    expect(summary.map((send) => [send.key, send.why])).toEqual([
      ["shared-failed", "Permission denied"],
      ["failed-chat", `refused:${AGENT_CALL_FAILURE.NOT_PERMITTED}`],
    ]);
    expect(summary[0]).toMatchObject({ files: 2, filesLost: true });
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
      why: "Could not connect. Check your internet connection.",
    };

    const relaunched = undeliveredFromKept(keptUndelivered(original));
    expect(filesLost(relaunched)).toBe(true);

    const restored = withUndeliveredFiles(relaunched, [photo]);
    expect(filesLost(restored)).toBe(false);
    expect(restored.attachments).toEqual([photo]);
    expect(withUndeliveredFiles(restored, [photo])).toBe(restored);

    const summary = unsentSendsOf({
      undelivered: [restored],
      refusedWhy: whyOf,
    });

    expect(summary[0]).toMatchObject({
      key: "failed-with-photo",
      files: 1,
      filesLost: false,
    });
  });

  it("carries attachment counts onto refused file-only Inbox replies", () => {
    const file = { name: "shot.png", mediaType: "image/png", data: "AAAA" } as const;

    const summary = unsentSendsOf({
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

    expect(summary[0]).toMatchObject({ key: "refused-file-only", files: 2, filesLost: false });
  });
});
