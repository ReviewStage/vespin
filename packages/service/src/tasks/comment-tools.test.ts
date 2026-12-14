import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { startDescriptionCommentThread } from "@repo/database/models/description-comments";
import { createTask, saveDescriptionText } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
} from "@repo/features/description-comment-wire";
import { unparsedWire } from "@repo/wire";
import { Effect } from "effect";
import { ACTION_RESULT_STATUS } from "../core.js";
import { commentAskMessage } from "./comment-ask.js";
import { runCommentTool } from "./comment-tools.js";

const DESCRIPTION_TEXT = "## Approach\n\nAdmins can withdraw an invite from the members page.\n";
const WORDS = "withdraw an invite";

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const openThreadedTask = Effect.gen(function* () {
  const owner = yield* openAccount("Dean Stratakos");
  const teammate = yield* openAccount("Charles Pan");
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  yield* saveDescriptionText(owner, taskId, DESCRIPTION_TEXT);
  const from = DESCRIPTION_TEXT.indexOf(WORDS);

  const started = yield* startDescriptionCommentThread(
    { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
    taskId,
    {
      clientKey: randomUUID(),
      scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
      quote: WORDS,
      anchor: { from, to: from + WORDS.length },
      text: DESCRIPTION_TEXT,
      words: "Is this in v1?",
    },
  );

  assert.ok("answer" in started && "thread" in started.answer);

  return { owner, workspace, taskId, thread: started.answer.thread };
});

const asOwner = (owner: string, taskId: string) => ({
  taskId,
  writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: owner } as const,
});

it.layer(getTestDB())("the comment tools", (it) => {
  it.effect(
    "a resolved thread takes no reply until it is reopened, and a thread of another plan reads as none",
    () =>
      Effect.gen(function* () {
        const { owner, taskId, thread } = yield* openThreadedTask;
        const other = yield* openThreadedTask;
        const writer = asOwner(owner, taskId);
        yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, resolved: true }),
        );

        const refused = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, words: "Still here." }),
        );

        yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, resolved: false }),
        );

        const taken = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, words: "Still here." }),
        );

        const elsewhere = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: other.thread.id, resolved: true }),
        );

        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
        assert.equal(taken.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(elsewhere.status, ACTION_RESULT_STATUS.REJECTED);
      }),
  );

  it.effect(
    "read_comments, reply_to_comment, update_comment, and commentAskMessage handle media threads with region and video timestamp",
    () =>
      Effect.gen(function* () {
        const { owner, taskId, thread: descriptionThread } = yield* openThreadedTask;
        const writer = asOwner(owner, taskId);
        const mediaId = `video-${randomUUID()}`;

        const started = yield* startDescriptionCommentThread(writer.writer, taskId, {
          clientKey: randomUUID(),
          media: {
            id: mediaId,
            region: { x: 0.125, y: 0.25, width: 0.5, height: 0.25 },
            timestampMs: 65_250,
          },
          quote: "walkthrough.mp4",
          words: "Does the modal flicker here?",
        });

        assert.ok("answer" in started && "thread" in started.answer);
        const mediaThread = started.answer.thread;

        const descriptionRead = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, status: "open" }),
        );

        expect(descriptionRead).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [{ thread: descriptionThread.id }],
        });

        const mediaRead = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, media: mediaId, status: "open" }),
        );

        expect(mediaRead).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [
            {
              thread: mediaThread.id,
              mediaId,
              mediaRegion: { x: 0.125, y: 0.25, width: 0.5, height: 0.25 },
              mediaTimestampMs: 65_250,
              on: "walkthrough.mp4",
            },
          ],
        });

        const ambiguous = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, page: randomUUID(), media: mediaId, status: "open" }),
        );

        expect(ambiguous.status).toBe(ACTION_RESULT_STATUS.REJECTED);

        const replied = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: mediaThread.id, words: "Fixed the transition." }),
        );

        expect(replied).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          thread: mediaThread.id,
          mediaId,
          mediaTimestampMs: 65_250,
        });

        const resolved = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: mediaThread.id, resolved: true }),
        );

        expect(resolved).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          thread: mediaThread.id,
          state: "resolved",
        });

        const askText = commentAskMessage({
          taskId,
          taskName: "Invites",
          thread: mediaThread,
          sender: "Dean Stratakos",
        });

        expect(askText).toContain(`media "${mediaId}"`);
        expect(askText).toContain("at 1:05.250 (65250 ms)");
        expect(askText).toContain("normalized box (x=0.125, y=0.25, width=0.5, height=0.25)");
        expect(askText).toContain("Does the modal flicker here?");
      }),
  );
});
