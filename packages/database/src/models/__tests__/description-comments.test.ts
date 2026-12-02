import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_REFUSAL,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentStartRequest,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  blobKeyOf,
  getTestDB,
  joinWorkspace,
  openWorkspace,
  storedAttachmentOf,
} from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { readDescriptionAttachment } from "../description-attachments.js";
import {
  actOnDescriptionCommentThread,
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
  type DescriptionCommentWriterRef,
  readDescriptionCommentFile,
  readDescriptionCommentThreads,
  startDescriptionCommentThread,
} from "../description-comments.js";
import { createTask, saveDescriptionText } from "../task-store.js";

/**
 * A description's comment threads over a real dialect: started and read by every
 * member of the plan's workspace and by nobody else, anchored to the words
 * they were started on, carried with those words through every save, left
 * with their quote where the words are deleted and anchored again where the
 * editor's undo reports them back, answered, resolved, and reopened by any
 * member, and a comment edited or deleted only by its writer. A comment's
 * files are kept with it, read by every member and nobody else, and go
 * with it. A thread on one of the task's pages is read with that page's
 * alone, never the description's.
 *
 * Synthetic accounts and plans throughout.
 */

const DESCRIPTION_TEXT =
  "## Goal\n\nAn admin invites a teammate by email, and the invite lands as a single-use link that expires in seven days.\n\n## Approach\n\nAdmins can withdraw an invite from the members page. A withdrawn link never grants access again.\n";

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

/** A plan with the text above, in a workspace the owner made and the teammate joined, and an account in neither. */
const openSharedTask = Effect.gen(function* () {
  const owner = yield* openAccount("Dean Stratakos");
  const teammate = yield* openAccount("Charles Pan");
  const outsider = yield* openAccount("Someone Else");
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  yield* saveDescriptionText(owner, taskId, DESCRIPTION_TEXT);

  return { owner, teammate, outsider, taskId };
});

/** A coding agent of the owner's, on the task. */
const openAgent = (owner: string, taskId: string) =>
  Effect.map(
    createAgent(owner, {
      taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: DESCRIPTION_TEXT,
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (created) => Option.getOrThrow(created).agent.id,
  );

const member = (userId: string): DescriptionCommentWriterRef => ({
  actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
  userId,
});

/** A thread started on the first place `words` stands in `text`. */
function startOn(
  text: string,
  words: string,
  comment: string,
): Omit<DescriptionCommentStartRequest, "attachments"> {
  const from = text.indexOf(words);
  assert.ok(from >= 0);

  return {
    clientKey: randomUUID(),
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: words,
    anchor: { from, to: from + words.length },
    text,
    words: comment,
  };
}

/** The thread an outcome answered, failing the test where it answered none. */
function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
  assert.equal(outcome.status, DESCRIPTION_COMMENT_OUTCOME.DONE);
  assert.ok("thread" in outcome.answer, JSON.stringify(outcome.answer));

  return outcome.answer.thread;
}

/** An outcome without the transaction its write committed in, which no two runs share. */
function withoutTxid(outcome: DescriptionCommentOutcome): DescriptionCommentOutcome {
  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) return outcome;
  const { txid: _txid, ...said } = outcome;

  return said;
}

/** The words a thread's anchor stands over in the text, or nothing where it stands nowhere. */
function anchoredIn(
  text: string,
  thread: DescriptionCommentThread | undefined,
): string | undefined {
  return thread?.anchor === undefined
    ? undefined
    : text.slice(thread.anchor.from, thread.anchor.to);
}

const readOne = (userId: string, taskId: string) =>
  Effect.map(
    readDescriptionCommentThreads(userId, taskId),
    (threads) => Option.getOrThrow(threads)[0],
  );

it.layer(getTestDB())("a description's comment threads", (it) => {
  it.effect(
    "a thread a teammate started reads for every member, naming its writer, and as no plan for anyone else",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, taskId } = yield* openSharedTask;

        const started = threadOf(
          yield* startDescriptionCommentThread(
            member(teammate),
            taskId,
            startOn(DESCRIPTION_TEXT, "seven days", "Should this be a setting?"),
          ),
        );

        const read = yield* readOne(owner, taskId);
        assert.equal(read?.id, started.id);
        assert.equal(anchoredIn(DESCRIPTION_TEXT, read), "seven days");
        assert.equal(read?.section, "Goal");
        assert.equal(read?.status, DESCRIPTION_COMMENT_STATUS.OPEN);
        assert.deepEqual(
          read?.entries.map((entry) => [entry.kind, entry.writer.by?.name, entry.words]),
          [[DESCRIPTION_COMMENT_ENTRY.COMMENT, "Charles Pan", "Should this be a setting?"]],
        );
        assert.ok(Option.isNone(yield* readDescriptionCommentThreads(outsider, taskId)));
        assert.equal(
          (yield* startDescriptionCommentThread(
            member(outsider),
            taskId,
            startOn(DESCRIPTION_TEXT, "teammate", "Hi"),
          )).status,
          DESCRIPTION_COMMENT_OUTCOME.NO_TASK,
        );
      }),
  );

  it.effect(
    "any member resolves and reopens a thread, each said in it, and only a comment's writer edits or deletes it",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, taskId } = yield* openSharedTask;

        const started = threadOf(
          yield* startDescriptionCommentThread(
            member(teammate),
            taskId,
            startOn(DESCRIPTION_TEXT, "email", "Or a link?"),
          ),
        );

        const [comment] = started.entries;
        assert.ok(comment);

        const replied = threadOf(
          yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "Email, for v1.",
          }),
        );

        const resolved = threadOf(
          yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.RESOLVE,
          }),
        );

        const reopened = threadOf(
          yield* actOnDescriptionCommentThread(member(teammate), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.REOPEN,
          }),
        );

        assert.equal(replied.entries.length, 2);
        assert.equal(resolved.status, DESCRIPTION_COMMENT_STATUS.RESOLVED);
        assert.equal(reopened.status, DESCRIPTION_COMMENT_STATUS.OPEN);
        assert.deepEqual(
          reopened.entries.map((entry) => [entry.kind, entry.writer.by?.name]),
          [
            [DESCRIPTION_COMMENT_ENTRY.COMMENT, "Charles Pan"],
            [DESCRIPTION_COMMENT_ENTRY.COMMENT, "Dean Stratakos"],
            [DESCRIPTION_COMMENT_ENTRY.RESOLVED, "Dean Stratakos"],
            [DESCRIPTION_COMMENT_ENTRY.REOPENED, "Charles Pan"],
          ],
        );
        assert.deepEqual(
          yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.EDIT,
            entry: comment.id,
            words: "Mine now",
          }),
          {
            status: DESCRIPTION_COMMENT_OUTCOME.DONE,
            answer: { refused: DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS },
          },
        );

        const edited = threadOf(
          yield* actOnDescriptionCommentThread(member(teammate), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.EDIT,
            entry: comment.id,
            words: "Or a link, too?",
          }),
        );

        assert.equal(edited.entries[0]?.words, "Or a link, too?");
        assert.ok(edited.entries[0]?.editedAt !== undefined);
      }),
  );

  it.effect(
    "only a thread's starter deletes it whole, and any member deletes one an agent started",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, taskId } = yield* openSharedTask;

        const agentId = yield* openAgent(owner, taskId);

        const deleteWhole = (writer: DescriptionCommentWriterRef, threadId: string) =>
          actOnDescriptionCommentThread(writer, taskId, threadId, {
            action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD,
          });

        const theirs = threadOf(
          yield* startDescriptionCommentThread(
            member(teammate),
            taskId,
            startOn(DESCRIPTION_TEXT, "email", "Mine"),
          ),
        );

        const agents = threadOf(
          yield* startDescriptionCommentThread(
            { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, userId: owner, agentId },
            taskId,
            startOn(DESCRIPTION_TEXT, "invite", "From the agent"),
          ),
        );

        assert.deepEqual(yield* deleteWhole(member(owner), theirs.id), {
          status: DESCRIPTION_COMMENT_OUTCOME.DONE,
          answer: { refused: DESCRIPTION_COMMENT_REFUSAL.NOT_YOURS },
        });
        assert.deepEqual(
          Option.getOrThrow(yield* readDescriptionCommentThreads(owner, taskId))
            .map((each) => each.id)
            .sort(),
          [theirs.id, agents.id].sort(),
          "the refused delete left the thread standing",
        );
        assert.deepEqual(withoutTxid(yield* deleteWhole(member(teammate), theirs.id)), {
          status: DESCRIPTION_COMMENT_OUTCOME.DONE,
          answer: { deleted: theirs.id },
        });
        assert.deepEqual(withoutTxid(yield* deleteWhole(member(owner), agents.id)), {
          status: DESCRIPTION_COMMENT_OUTCOME.DONE,
          answer: { deleted: agents.id },
        });
      }),
  );

  it.effect(
    "a comment's files are named on its entry in order, read by every member and nobody else, and go with the comment",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, taskId } = yield* openSharedTask;
        const notes = new TextEncoder().encode("expiry: 7 days\n");

        const started = threadOf(
          yield* startDescriptionCommentThread(member(teammate), taskId, {
            ...startOn(DESCRIPTION_TEXT, "seven days", "See the attached."),
            attachments: [
              {
                name: "expiry.txt",
                mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
                stored: storedAttachmentOf(notes.length),
              },
              {
                name: "flow.pdf",
                mediaType: AGENT_ATTACHMENT_TYPE.PDF,
                stored: storedAttachmentOf(9),
              },
            ],
          }),
        );

        const reply = threadOf(
          yield* actOnDescriptionCommentThread(member(owner), taskId, started.id, {
            action: DESCRIPTION_COMMENT_ACTION.REPLY,
            clientKey: randomUUID(),
            words: "No files here.",
          }),
        );

        const read = yield* readOne(owner, taskId);
        const [first, second] = read?.entries ?? [];
        assert.deepEqual(
          first?.files?.map((file) => [file.name, file.mediaType]),
          [
            ["expiry.txt", AGENT_ATTACHMENT_TYPE.TEXT],
            ["flow.pdf", AGENT_ATTACHMENT_TYPE.PDF],
          ],
        );
        assert.equal(second?.files, undefined);
        const fileId = first?.files?.[0]?.attachmentId;
        assert.ok(fileId !== undefined);

        const kept = Option.getOrThrow(yield* readDescriptionCommentFile(owner, taskId, fileId));
        assert.equal(kept.contentType, AGENT_ATTACHMENT_TYPE.TEXT);
        assert.equal(blobKeyOf(kept.body), `attachments/${fileId}`);
        assert.ok(Option.isNone(yield* readDescriptionCommentFile(outsider, taskId, fileId)));
        // A comment's file is no picture of the description's.
        assert.ok(Option.isNone(yield* readDescriptionAttachment(owner, taskId, fileId)));

        assert.deepEqual(
          withoutTxid(
            yield* actOnDescriptionCommentThread(member(teammate), taskId, reply.id, {
              action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD,
            }),
          ),
          { status: DESCRIPTION_COMMENT_OUTCOME.DONE, answer: { deleted: reply.id } },
        );
        assert.ok(Option.isNone(yield* readDescriptionCommentFile(owner, taskId, fileId)));
      }),
  );
});
