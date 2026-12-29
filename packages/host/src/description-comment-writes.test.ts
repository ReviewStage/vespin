import type { CommentThreadRow } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentReaction,
} from "@repo/features/description-comment-wire";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { COMMENT_THREAD } from "./description-comment-reads.js";
import { descriptionCommentWrites } from "./description-comment-writes.js";

const DEAN = { userId: "user-dean", name: "Dean" };

const CHARLES = { userId: "user-charles", name: "Charles" };

const WAVE = { kind: "wave::skin-tone-4", emoji: "👋🏽" };

function rowWith(reactions?: readonly DescriptionCommentReaction[]): CommentThreadRow {
  return {
    id: "thread",
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Goal",
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: "entry",
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: CHARLES },
        words: "Ship it.",
        ...(reactions === undefined ? undefined : { reactions }),
        at: 1,
      },
    ],
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  };
}

const { acted } = descriptionCommentWrites({
  start: () => Effect.die("No thread is started here."),
  act: () => Effect.die("Nothing is sent here."),
  mark: () => Effect.die("Nothing is marked here."),
  member: () => DEAN,
  now: () => 2,
});

function pressed(row: CommentThreadRow, reacted: boolean) {
  const change = acted.change({
    threadId: row.id,
    action: { action: DESCRIPTION_COMMENT_ACTION.REACT, entry: "entry", kind: WAVE.kind, reacted },
    emoji: WAVE.emoji,
  });

  return COMMENT_THREAD.drawn(change, row) ?? row;
}

const HIS = { ...WAVE, by: CHARLES };

const MINE = { ...WAVE, by: DEAN };

test.each([
  { was: undefined, reacted: true, now: [MINE] },
  { was: [HIS], reacted: true, now: [HIS, MINE] },
  { was: [MINE], reacted: true, now: [MINE] },
  { was: [HIS, MINE], reacted: false, now: [HIS] },
  { was: [MINE], reacted: false, now: undefined },
])("a pressed reaction draws at once, once per member and emoji", ({ was, reacted, now }) => {
  expect(pressed(rowWith(was), reacted)).toEqual(rowWith(now));
});
