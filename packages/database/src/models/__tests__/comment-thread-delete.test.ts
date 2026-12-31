import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { attachment } from "../../schemas/attachment.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { readState } from "../../schemas/read-state.js";
import { INBOX_ATTACHMENT_KIND } from "../../storage-vocabulary.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { deletingCommentThreads, threadsOnInboxMessage } from "../comment-thread-delete.js";
import { DESCRIPTION_COMMENT_OUTCOME } from "../comment-thread-writes.js";
import { actOnCommentThread, markCommentThread } from "../comment-threads.js";
import { deleteConversations } from "../conversation-delete.js";
import { startMediaCommentThread } from "../media-comments.js";
import { deleteTaskCommitted } from "../task-store.js";

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const manager = yield* openManagerAgent(owner, workspace);

  return { owner, teammate, workspace, manager };
});

type Team = Effect.Success<typeof openTeam>;

const pictureOn = (columns: Partial<typeof attachment.$inferInsert>) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(attachment).values({
        id,
        contentType: CONVERSATION_MEDIA_TYPE.PNG,
        sha256: id,
        width: 1,
        height: 1,
        byteCount: 1,
        blobKey: `attachments/${id}`,
        createdAt: new Date(),
        ...columns,
      }),
    );

    return id;
  });

const pictureInInbox = (team: Team) =>
  Effect.gen(function* () {
    const itemId = yield* openInboxItem(team.owner, team.workspace, null, team.manager.id, false);
    const clientKey = randomUUID();

    yield* Database.use((db) =>
      db.update(inboxMessage).set({ clientKey }).where(eq(inboxMessage.itemId, itemId)),
    );

    const [message] = yield* Database.use((db) =>
      db.select({ id: inboxMessage.id }).from(inboxMessage).where(eq(inboxMessage.itemId, itemId)),
    );

    const picture = yield* pictureOn({
      inboxItemId: itemId,
      inboxMessageId: message?.id ?? "",
      kind: INBOX_ATTACHMENT_KIND.MESSAGE,
      name: "shot.png",
      position: 0,
    });

    return { picture, itemId, clientKey };
  });

const threadReadByBoth = ({ owner, teammate }: Team, picture: string) =>
  Effect.gen(function* () {
    const started = yield* startMediaCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: owner },
      { clientKey: randomUUID(), media: { id: picture }, words: "Crop it." },
    );

    if (started.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in started.answer)) {
      return yield* Effect.die(started);
    }

    const { id } = started.answer.thread;
    yield* markCommentThread(yield* memberDb(teammate), id, READ_MARK.UNREAD);

    return id;
  });

const readersOf = (threadId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ userId: readState.userId })
        .from(readState)
        .where(
          and(
            eq(readState.targetKind, READ_STATE_TARGET.COMMENT_THREAD),
            eq(readState.targetId, threadId),
          ),
        ),
    ),
    (rows) => rows.map(({ userId }) => userId).toSorted(),
  );

const forgotten = <A, E, R>(team: Team, picture: string, remove: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const readers = [team.owner, team.teammate].toSorted();
    const beside = yield* pictureOn({ conversationId: team.manager.conversationId });
    const standing = yield* threadReadByBoth(team, beside);
    const threadId = yield* threadReadByBoth(team, picture);
    expect(yield* readersOf(threadId)).toEqual(readers);

    yield* remove;

    expect(yield* readersOf(threadId)).toEqual([]);
    expect(yield* readersOf(standing)).toEqual(readers);
  });

const removeAgent = (team: Team, agentId: string) =>
  Effect.flatMap(memberDb(team.owner), (db) =>
    deleteAgent(db, agentId, {
      standsStopped: () => Effect.succeed(true),
      beforeDelete: () => Effect.void,
    }),
  );

const deleteMessage = ({ itemId, clientKey }: Parameters<typeof threadsOnInboxMessage>[0]) =>
  Database.use((db) =>
    db
      .delete(inboxMessage)
      .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
  );

it.layer(getTestDB())("a deleted comment thread's read marks", (it) => {
  it.effect("go for every reader with the thread itself, and no other thread's do", () =>
    Effect.gen(function* () {
      const team = yield* openTeam;
      const picture = yield* pictureOn({ conversationId: team.manager.conversationId });
      const threadId = yield* threadReadByBoth(team, picture);
      const kept = yield* threadReadByBoth(team, picture);

      yield* actOnCommentThread(
        { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: team.owner },
        threadId,
        { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD },
      );

      expect(yield* readersOf(threadId)).toEqual([]);
      expect(yield* readersOf(kept)).toEqual([team.owner, team.teammate].toSorted());
    }),
  );

  it.effect("go with the task its picture stands on", () =>
    Effect.gen(function* () {
      const team = yield* openTeam;

      const { id: taskId } = yield* createTask(team.owner, {
        organizationId: team.workspace,
        name: "Invites",
      });

      const picture = yield* pictureOn({ taskId, organizationId: team.workspace });

      yield* forgotten(
        team,
        picture,
        Effect.flatMap(memberDb(team.owner), (db) => deleteTaskCommitted(db, taskId)),
      );
    }),
  );

  it.effect("go with the agent whose conversation or Inbox item held the picture", () =>
    Effect.gen(function* () {
      const team = yield* openTeam;

      const inConversation = yield* openManagerAgent(team.owner, team.workspace);
      yield* forgotten(
        team,
        yield* pictureOn({ conversationId: inConversation.conversationId }),
        removeAgent(team, inConversation.id),
      );

      const inInbox = yield* openManagerAgent(team.owner, team.workspace);
      const { picture } = yield* pictureInInbox({ ...team, manager: inInbox });
      yield* forgotten(team, picture, removeAgent(team, inInbox.id));

      const ofItem = yield* openManagerAgent(team.owner, team.workspace);
      const held = yield* pictureInInbox({ ...team, manager: ofItem });
      yield* forgotten(team, held.picture, deleteConversations([ofItem.conversationId]));

      const unstarted = yield* openManagerAgent(team.owner, team.workspace);
      const posted = yield* pictureInInbox({ ...team, manager: unstarted });
      yield* forgotten(team, posted.picture, discardAgent(team.owner, unstarted.id));
    }),
  );

  it.effect("go with the Inbox message that carried the picture, and stay where it does", () =>
    Effect.gen(function* () {
      const team = yield* openTeam;
      const message = yield* pictureInInbox(team);
      const on = threadsOnInboxMessage(message);

      const threadId = yield* threadReadByBoth(team, message.picture);
      yield* deletingCommentThreads(on, Effect.void);
      expect(yield* readersOf(threadId)).toEqual([team.owner, team.teammate].toSorted());

      yield* forgotten(team, message.picture, deletingCommentThreads(on, deleteMessage(message)));
      expect(yield* readersOf(threadId)).toEqual([]);
    }),
  );
});
