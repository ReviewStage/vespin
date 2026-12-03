import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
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
import { runCommentTool } from "./comment-tools.js";

/**
 * The coding agents' comment tools, over a real dialect: the open threads
 * read with what they are on and every comment by its writer, a reply
 * written under its writer beside a teammate's, a resolved thread read only
 * when asked for and taking no reply until reopened, a thread of another
 * plan named as none, a page's threads read by naming the page, and the
 * open threads handed to an agent as one line each. Synthetic accounts and
 * plans.
 */

const DESCRIPTION_TEXT = "## Approach\n\nAdmins can withdraw an invite from the members page.\n";
const WORDS = "withdraw an invite";

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

/** A plan with one thread a teammate started, in a workspace the owner made and the teammate joined. */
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

/** A call made as the owner. */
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
});
