import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { expect, test } from "vitest";
import { heldLines } from "../composer-drafts.js";
import type { DescriptionCommentsControl } from "./description-comments-control.js";
import { type PendingComment, sendHeldLines } from "./page-review.js";

const line = (clientKey: string): PendingComment => ({
  clientKey,
  element: undefined,
  words: clientKey,
  attachments: [],
});

const startOf = ({ clientKey, words }: PendingComment): DescriptionCommentStart => ({
  id: clientKey,
  clientKey,
  page: { id: "page", version: 1 },
  words,
});

const threadOf = (id: string): DescriptionCommentThread => ({
  id,
  scope: DESCRIPTION_COMMENT_SCOPE.PAGE,
  quote: "",
  section: "",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [],
  createdAt: 0,
  updatedAt: 0,
  revision: 0,
});

function controlWith(
  start: (started: DescriptionCommentStart) => ReturnType<DescriptionCommentsControl["start"]>,
): DescriptionCommentsControl {
  return {
    taskId: "task",
    threads: [],
    read: true,
    failed: false,
    onRetry: () => undefined,
    notes: new Map(),
    start,
    act: () => Promise.resolve(true),
  };
}

test("a failed review keeps every line, and sending it again clears only the lines it sent", async () => {
  const lines = heldLines<PendingComment>();
  const elsewhere = line("elsewhere");
  const late = line("late");
  lines.set(() => [elsewhere, line("first"), line("second")]);
  const heldHere = () => lines.store.state.filter((comment) => comment !== elsewhere);

  const failed = await sendHeldLines({
    control: controlWith(async ({ clientKey }) =>
      clientKey === "summary" ? { note: "Refused" } : { thread: threadOf(clientKey) },
    ),
    held: heldHere(),
    summary: line("summary"),
    startOf,
    setLines: lines.set,
  });

  expect(failed).toBe(false);
  expect(lines.store.state).toEqual([
    elsewhere,
    { ...line("first"), landed: true },
    { ...line("second"), landed: true },
    line("summary"),
  ]);

  const started: string[] = [];

  const sent = await sendHeldLines({
    control: controlWith(async ({ clientKey }) => {
      started.push(clientKey);
      lines.set((now) => [...now, late]);

      return { thread: threadOf(clientKey) };
    }),
    held: heldHere(),
    summary: undefined,
    startOf,
    setLines: lines.set,
  });

  expect(sent).toBe(true);
  expect(started).toEqual(["summary"]);
  expect(lines.store.state).toEqual([elsewhere, late]);
});
