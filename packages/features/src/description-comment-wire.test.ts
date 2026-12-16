import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentsAnswerSchema,
} from "./description-comment-wire.js";

const OLDER_SERVICE_THREAD = {
  id: "8a3f0c1e-5b6d-4e2f-9a7b-1c2d3e4f5a6b",
  scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
  quote: "Rollout window",
  section: "Plan",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [],
  createdAt: 1_000,
  updatedAt: 1_000,
  revision: 1,
};

const readThreads = Schema.decodeUnknownSync(descriptionCommentsAnswerSchema);

const readCounts = Schema.decodeUnknownSync(descriptionCommentMediaCountsAnswerSchema);

describe("comment read state from the service", () => {
  it("reads a thread from a service that keeps no read state with no read fields", () => {
    const [thread] = readThreads({ threads: [OLDER_SERVICE_THREAD], cursor: "0" }).threads;

    expect(thread?.id).toBe(OLDER_SERVICE_THREAD.id);
    expect(thread?.readThrough).toBeUndefined();
    expect(thread?.markedUnread).toBeUndefined();
  });

  it("keeps a thread whose read fields it cannot read, without them", () => {
    const garbled = { ...OLDER_SERVICE_THREAD, readThrough: "soon", markedUnread: "yes" };
    const [thread] = readThreads({ threads: [garbled], cursor: "0" }).threads;

    expect(thread?.id).toBe(OLDER_SERVICE_THREAD.id);
    expect(thread?.readThrough).toBeUndefined();
    expect(thread?.markedUnread).toBeUndefined();
  });

  it("carries the reader's read state on a thread", () => {
    const marked = { ...OLDER_SERVICE_THREAD, readThrough: 2_000, markedUnread: true };
    const [thread] = readThreads({ threads: [marked], cursor: "0" }).threads;

    expect(thread?.readThrough).toBe(2_000);
    expect(thread?.markedUnread).toBe(true);
  });

  it("reads a count with an unread number it cannot read as having none", () => {
    const { counts } = readCounts({
      counts: {
        older: { open: 2, total: 3 },
        garbled: { open: 2, total: 3, unread: "many" },
        served: { open: 2, total: 3, unread: 1 },
      },
    });

    expect(counts.older?.unread).toBeUndefined();
    expect(counts.garbled).toEqual({ open: 2, total: 3 });
    expect(counts.served?.unread).toBe(1);
  });
});
