import assert from "node:assert/strict";
import { test } from "vitest";
import { inboxRowOf } from "./inbox-digest.js";
import { nodOnOpen } from "./inbox-list-model.js";
import { INBOX_STATUS, type InboxItem } from "./inbox-wire.js";

const READER = "user-dana";

/** A notice posted to the reader, which asks nothing, at `revision`. */
function notice(revision: number): InboxItem {
  return {
    id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
    agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    key: "deploy-note",
    revision,
    version: 1,
    title: "The preview is up",
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    startedBy: { userId: READER, name: "Dana" },
    thread: [],
    postedAt: 1,
    updatedAt: 1,
  };
}

const EMPTY = { note: "", attachments: [] };

test("opening a notice acknowledges it once a revision, and never over words in its box", () => {
  const first = nodOnOpen(undefined, inboxRowOf(notice(3)), READER, EMPTY);
  assert.equal(first.nods, true);

  const again = nodOnOpen(first.opened, inboxRowOf(notice(3)), READER, EMPTY);
  assert.equal(again.nods, false);

  const drafted = nodOnOpen(again.opened, inboxRowOf(notice(4)), READER, {
    note: "Looks good, but",
    attachments: [],
  });

  assert.equal(drafted.nods, false);
  assert.equal(nodOnOpen(drafted.opened, inboxRowOf(notice(4)), READER, EMPTY).nods, false);
});
