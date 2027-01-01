import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { attachment, descriptionCommentThread } from "../../schemas/attachment.js";
import { claudeSessionSegment } from "../../schemas/claude-session-segment.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccounts, openWorkspace } from "../../testing/index.js";
import { markTargetUnread, readReadStates } from "../read-state.js";
import { purgeToolResults } from "../tool-result-purge.js";

const MAIL_PART = {
  type: "tool-gmail_remote",
  toolCallId: "call-1",
  state: "output-available",
  input: { remoteTool: "get_thread", parentCallId: "call-1", input: {} },
  output: "Subject: offer letter",
} as const;

const PURGED = "Deleted.";

const PURGE = {
  partTypes: [MAIL_PART.type],
  purgedPart: () => ({ ...MAIL_PART, output: PURGED }),
  sessionMarks: ["mcp__gmail__"],
  workspaceId: undefined,
} as const;

const ISSUE_PART = {
  type: "tool-linear_remote",
  toolCallId: "call-2",
  state: "output-available",
  input: { remoteTool: "get_issue", parentCallId: "call-2", input: {} },
  output: "STAG-1: fix the build",
} as const;

const conversationWithMail = (userId: string, sharedWithIssue = false) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [conversation] = yield* db
      .insert(conversations)
      .values({ userId, kind: CONVERSATION_KIND.AGENT })
      .returning({ id: conversations.id });

    const conversationId = conversation?.id ?? assert.fail("no conversation");

    const [picture] = yield* db
      .insert(attachment)
      .values({
        conversationId,
        contentType: CONVERSATION_MEDIA_TYPE.PNG,
        sha256: randomUUID(),
        width: 1,
        height: 1,
        byteCount: 1,
        blobKey: randomUUID(),
        createdAt: new Date(),
      })
      .returning({ id: attachment.id });

    const kept = {
      id: picture?.id ?? assert.fail("no picture"),
      mediaType: CONVERSATION_MEDIA_TYPE.PNG,
      width: 1,
      height: 1,
      byteCount: 1,
    };

    yield* db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ ...MAIL_PART, resultProviderMetadata: { app: { pictures: [kept] } } }],
      placedAt: new Date(),
    });

    if (sharedWithIssue) {
      yield* db.insert(messages).values({
        userId,
        conversationId,
        seq: 2,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [{ ...ISSUE_PART, resultProviderMetadata: { app: { pictures: [kept] } } }],
        placedAt: new Date(),
      });
    }

    yield* db.insert(claudeSessionSegment).values({
      conversationId,
      projectKey: "project",
      sessionId: randomUUID(),
      blobKey: `session-segments/${randomUUID()}`,
      byteCount: 100,
      asideByteCount: 0,
      opens: true,
      compacts: false,
      entryUuids: [],
      mcpPrefixes: ["mcp__gmail__"],
    });

    yield* db.execute(sql`
      insert into claude_session_entries (conversation_id, project_key, session_id, entry)
        values (${conversationId}, 'project', ${randomUUID()}, '{"name": "mcp__gmail__get_thread"}')`);

    return conversationId;
  });

const standing = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const lines = yield* db
      .select({ output: sql<string>`${messages.parts} -> 0 ->> 'output'` })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(messages.seq);

    const entries = yield* db
      .select({ id: claudeSessionSegment.id })
      .from(claudeSessionSegment)
      .where(eq(claudeSessionSegment.conversationId, conversationId));

    const former = yield* db
      .select({ id: sql<string>`former.id` })
      .from(sql`claude_session_entries former`)
      .where(sql`former.conversation_id = ${conversationId}`);

    const pictures = yield* db
      .select({ id: attachment.id })
      .from(attachment)
      .where(eq(attachment.conversationId, conversationId));

    return {
      outputs: lines.map((line) => line.output),
      entries: entries.length + former.length,
      pictures: pictures.length,
    };
  });

it.layer(getTestDB())("purging an integration's tool results", (it) => {
  it.effect(
    "one account's purge rewrites its own results and drops its own harness log, never another account's",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const owned = yield* conversationWithMail(owner);
        const others = yield* conversationWithMail(other);

        const purged = yield* purgeToolResults(owner, PURGE);

        assert.deepEqual(purged, { parts: 1, pictures: 1, sessions: 1 });
        assert.deepEqual(yield* standing(owned), { outputs: [PURGED], entries: 0, pictures: 0 });
        assert.deepEqual(yield* standing(others), {
          outputs: [MAIL_PART.output],
          entries: 2,
          pictures: 1,
        });
      }),
  );

  it.effect(
    "a comment thread's read marks go with the picture a purge drops, and stay with one it keeps",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const db = yield* Database;
        const workspaceId = yield* openWorkspace(owner);

        const markedOn = (conversationId: string) =>
          Effect.gen(function* () {
            const threadId = randomUUID();
            yield* db.insert(descriptionCommentThread).select(
              db
                .select({
                  id: sql<string>`${threadId}::uuid`.as("id"),
                  workspaceId: sql<string>`${workspaceId}::text`.as("workspace_id"),
                  attachmentId: attachment.id,
                  scope: sql<"media">`'media'`.as("scope"),
                  quote: sql<string>`''`.as("quote"),
                  section: sql<string>`''`.as("section"),
                  status: sql<"open">`'open'`.as("status"),
                  revision: sql<number>`1`.as("revision"),
                  createdAt: sql<Date>`now()`.as("created_at"),
                  updatedAt: sql<Date>`now()`.as("updated_at"),
                })
                .from(attachment)
                .where(eq(attachment.conversationId, conversationId)),
            );
            const on = { kind: READ_STATE_TARGET.COMMENT_THREAD, id: threadId } as const;
            yield* markTargetUnread(yield* memberDb(owner), on);

            return on;
          });

        const dropped = yield* markedOn(yield* conversationWithMail(owner));
        const kept = yield* markedOn(yield* conversationWithMail(owner, true));
        yield* purgeToolResults(owner, PURGE);

        const marks = yield* readReadStates(yield* memberDb(owner), [dropped, kept]);
        assert.deepEqual(
          marks.map(({ markedUnread }) => markedUnread),
          [false, true],
        );
      }),
  );

  it.effect("a picture another result still shows stays when the purged result drops it", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const shared = yield* conversationWithMail(owner, true);

      const purged = yield* purgeToolResults(owner, PURGE);

      assert.deepEqual(purged, { parts: 1, pictures: 0, sessions: 1 });
      assert.deepEqual(yield* standing(shared), {
        outputs: [PURGED, ISSUE_PART.output],
        entries: 0,
        pictures: 1,
      });
    }),
  );
});
