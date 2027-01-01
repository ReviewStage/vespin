import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { expect, it } from "vitest";
import { commentMarks, commentReactParams, threadOfComment } from "./comment-reactions.js";

const DEAN = { userId: "user-dean", name: "Dean" };

const CHARLES = { userId: "user-charles", name: "Charles" };

const WAVE = { kind: "wave::skin-tone-4", emoji: "👋🏽" };

const entry = {
  kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
  writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: CHARLES },
  words: "Ship it.",
  at: 1,
} as const;

const thread: DescriptionCommentThread = {
  id: "thread",
  scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
  quote: "Goal",
  section: "",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [
    {
      ...entry,
      id: "reacted",
      reactions: [
        { ...WAVE, by: CHARLES },
        { ...WAVE, by: DEAN },
        { kind: "wave", emoji: "👋", by: CHARLES },
      ],
    },
    { ...entry, id: "plain" },
  ],
  createdAt: 1,
  updatedAt: 1,
  revision: 1,
};

it("counts a comment's reactions for its reader, each skin tone on its own", () => {
  expect(commentMarks(thread, "reacted", DEAN.userId)).toMatchObject({
    messageId: "reacted",
    reactions: [
      { ...WAVE, count: 2, reacted: true, by: ["Charles"] },
      { kind: "wave", emoji: "👋", count: 1, reacted: false, by: ["Charles"] },
    ],
  });
});

it("offers reactions on a comment that has none, and on no comment that is gone", () => {
  expect(commentMarks(thread, "plain", DEAN.userId)).toEqual({ messageId: "plain", reactions: [] });
  expect(commentMarks(thread, "deleted", DEAN.userId)).toBeUndefined();
  expect(commentMarks(undefined, "plain", DEAN.userId)).toBeUndefined();
});

it.each([true, false])("sends the emoji beside the act, so it draws at once: %s", (reacted) => {
  expect(commentReactParams("task", "thread", { messageId: "plain", reacted, ...WAVE })).toEqual({
    taskId: "task",
    threadId: "thread",
    action: {
      action: DESCRIPTION_COMMENT_ACTION.REACT,
      entry: "plain",
      kind: WAVE.kind,
      reacted,
    },
    emoji: WAVE.emoji,
  });
});

it("reacts to a picture's comment by its thread alone, with no task named", () => {
  const other = { ...thread, id: "other", entries: [{ ...entry, id: "elsewhere" }] };

  expect(threadOfComment([other, thread], "plain")?.id).toBe("thread");
  expect(threadOfComment([other], "plain")).toBeUndefined();
  expect(
    commentReactParams(undefined, "thread", { messageId: "plain", reacted: true, ...WAVE }),
  ).not.toHaveProperty("taskId");
});
