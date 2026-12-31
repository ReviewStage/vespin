import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_ITEMS_READ, type InboxThreadLiveAnswer } from "@repo/features/inbox-live";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { Effect, Schema } from "effect";
import { expect, it } from "vitest";
import { threadsLaid, threadsOwed } from "./inbox-threads-laid.js";
import type { LiveFailure, SyncStanding } from "./live-follow.js";

const OWED = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";

function rowsOf(revision: number, ...ids: readonly string[]) {
  const shared = {
    agentId: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
    revision,
    version: INBOX_WIRE_VERSION,
    status: INBOX_STATUS.OPEN,
    updatedAt: 1,
    unread: false,
    waitsOn: "user-dana",
  };

  return Schema.decodeUnknownSync(INBOX_ITEMS_READ.rows)({
    stamps: ids.map((id) => ({ ...shared, id, taskId: null, messages: 2 })),
    items: ids.map((id) => ({
      ...shared,
      id,
      key: "push-access",
      title: "Push to the release branch?",
      needsReply: true,
      postedAt: 1,
      startedBy: "user-dana",
      startedByName: null,
      answeredBy: null,
      answeredByName: null,
      closedReason: null,
      closedBy: null,
      closedByName: null,
      openAskMessageId: null,
      settledAt: null,
    })),
    messages: [],
    files: [],
  });
}

const DELTA: SyncStanding = { past: "1", next: "2", gone: [] };
const FIRST_PAGE: SyncStanding = { past: "", next: "", gone: [], paged: true };

it.each([
  { answer: "an answer of no sync id", standing: undefined, sent: [OTHER], laid: [OTHER] },
  {
    answer: "a whole answer",
    standing: { past: undefined, next: "2", gone: [] },
    sent: [OTHER],
    laid: [OTHER],
  },
  { answer: "a first page", standing: FIRST_PAGE, sent: [OTHER], laid: [OTHER] },
  {
    answer: "a last page",
    standing: { ...FIRST_PAGE, next: "2", carried: new Set([OTHER]) },
    sent: [OTHER],
    laid: [OTHER],
  },
  { answer: "a delta of nothing", standing: DELTA, sent: [], laid: [OWED] },
  { answer: "a delta of another item", standing: DELTA, sent: [OTHER], laid: [OWED, OTHER] },
  { answer: "a delta of the same item", standing: DELTA, sent: [OWED], laid: [OWED] },
  {
    answer: "a delta the item is gone in",
    standing: { ...DELTA, gone: [OWED] },
    sent: [],
    laid: [],
  },
] satisfies readonly {
  answer: string;
  standing: SyncStanding | undefined;
  sent: readonly string[];
  laid: readonly string[];
}[])("an item whose thread is still owed is laid with $answer as $laid", (each) => {
  const owed = threadsOwed();
  owed.left(rowsOf(1, OWED), [OWED]);

  const { stamps, items } = owed.joined(rowsOf(2, ...each.sent), each.standing);
  const revision = (id: string) => (each.sent.includes(id) ? 2 : 1);

  expect(items.map((row) => [row.id, row.revision])).toEqual(
    each.laid.map((id) => [id, revision(id)]),
  );
  expect(stamps.map((row) => [row.id, row.revision])).toEqual(
    each.laid.map((id) => [id, revision(id)]),
  );

  owed.left({ stamps, items, messages: [], files: [] }, []);
  expect(owed.none()).toBe(true);
});

const NO_ROWS = {
  capability: LIVE_POLL_URL,
  queryFingerprint: LIVE_POLL_URL,
  expiresAt: 0,
  rows: [],
};

const NO_ITEM: InboxThreadLiveAnswer = {
  url: LIVE_POLL_URL,
  queries: { items: NO_ROWS, messages: NO_ROWS, files: NO_ROWS },
};

it.each([
  { read: "no answer", answer: { failure: AGENT_CALL_FAILURE.UNANSWERED }, missed: [OWED] },
  { read: "a refusal as not found", answer: { failure: AGENT_CALL_FAILURE.NOT_FOUND }, missed: [] },
  { read: "an answer without the item", answer: NO_ITEM, missed: [] },
] satisfies readonly {
  read: string;
  answer: InboxThreadLiveAnswer | LiveFailure;
  missed: readonly string[];
}[])("a short thread whose read gets $read is left owed as $missed", async ({ answer, missed }) => {
  const laid = await Effect.runPromise(
    threadsLaid(
      rowsOf(1, OWED),
      DELTA,
      () => undefined,
      () => Effect.succeed(answer),
    ),
  );

  expect(laid.missed).toEqual(missed);
  expect(laid.items.map((item) => item.id)).toEqual([OWED]);
});
