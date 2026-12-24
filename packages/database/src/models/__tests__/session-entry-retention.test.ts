import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Duration, Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import {
  claudeBrokenSessions,
  claudeSessionBlob,
  claudeSessionEntries,
} from "../../schemas/claude-session-entry.js";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "../../testing/index.js";
import {
  appendSessionEntries,
  holdsSession,
  loadSessionEntryPage,
  markSessionBroken,
  type SessionEntry,
} from "../claude-session-entries.js";
import {
  countSessionEntriesPastRetention,
  sessionEntryRetentionBatches,
} from "../session-entry-retention.js";

const NOW = new Date("2026-12-23T12:00:00Z");

const daysAgo = (days: number) => new Date(NOW.getTime() - Duration.toMillis(Duration.days(days)));

const eligible = (limit = 1_000) => countSessionEntriesPastRetention(daysAgo(14), limit);

const deletedAll = Effect.gen(function* () {
  const batch = yield* sessionEntryRetentionBatches(daysAgo(14));
  let deleted = 0;
  let rows = 0;

  do {
    rows = yield* batch(1);
    expect(rows).toBeLessThanOrEqual(1);
    deleted += rows;
  } while (rows > 0);

  return deleted;
});

const PROJECT = "-workspace-repository";

const said = (uuid: string, parentUuid: string | null = "before"): SessionEntry => ({
  type: "user",
  uuid,
  parentUuid,
  message: { role: "user", content: uuid },
});

const COMPACTED: SessionEntry = {
  type: "system",
  subtype: "compact_boundary",
  uuid: "compaction",
  compactMetadata: { preservedMessages: { uuids: ["kept"] } },
};

const TITLE: SessionEntry = { type: "ai-title", aiTitle: "Invitations" };

const openAgent = (values: Partial<typeof agentTable.$inferInsert>) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));
    yield* Database.use((db) =>
      db.update(agentTable).set(values).where(eq(agentTable.conversationId, conversationId)),
    );

    return { userId, conversationId };
  });

type Agent = Effect.Success<ReturnType<typeof openAgent>>;

const append = (
  agent: Agent,
  key: { readonly sessionId: string; readonly subpath?: string },
  entries: readonly SessionEntry[],
  blobKeys: readonly string[] = [],
) =>
  appendSessionEntries(
    agent.userId,
    agent.conversationId,
    { projectKey: PROJECT, ...key },
    entries.map((entry) => ({ entry, blobKeys, blobBytes: 0 })),
  );

const written = (agent: Agent, at: Date) =>
  Database.use((db) =>
    db
      .update(claudeSessionEntries)
      .set({ createdAt: at })
      .where(eq(claudeSessionEntries.conversationId, agent.conversationId)),
  );

const rowsOf = (agent: Agent) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ id: claudeSessionEntries.id })
        .from(claudeSessionEntries)
        .where(eq(claudeSessionEntries.conversationId, agent.conversationId)),
    ),
    (rows) => rows.length,
  );

const resumed = (agent: Agent, sessionId: string, subpath?: string) =>
  Effect.map(
    loadSessionEntryPage(
      agent.userId,
      agent.conversationId,
      { projectKey: PROJECT, sessionId, subpath },
      null,
      { fromLatestCompaction: true },
    ),
    (page) => page.entries.map((stored) => stored.entry),
  );

const compactedSession = (agent: Agent, compactedAt: Date) =>
  Effect.gen(function* () {
    const sessionId = randomUUID();
    yield* append(agent, { sessionId }, [
      said("opening", null),
      TITLE,
      said("dropped-1"),
      said("dropped-2"),
      said("kept"),
      COMPACTED,
      said("after"),
    ]);
    yield* append(agent, { sessionId, subpath: "subagents/agent-1" }, [said("subagent")]);
    yield* written(agent, compactedAt);

    return sessionId;
  });

it.layer(getTestDB())("the session entry retention sweep", (it) => {
  it.effect(
    "deletes an agent's whole transcript 14 days after it is archived, and counts the same rows first",
    () =>
      Effect.gen(function* () {
        const past = yield* openAgent({ archivedAt: daysAgo(15) });
        const recent = yield* openAgent({ archivedAt: daysAgo(13) });
        const live = yield* openAgent({ archivedAt: null });
        const sessionId = randomUUID();
        const blobKey = `session-entries/${randomUUID()}`;

        for (const agent of [past, recent, live]) {
          yield* append(agent, { sessionId }, [said("opening", null), said("next")], [blobKey]);
          yield* written(agent, daysAgo(30));
        }

        yield* append(past, { sessionId: randomUUID() }, [said("opening", null)]);
        yield* markSessionBroken(past.userId, past.conversationId, sessionId);

        expect(yield* eligible()).toBe(3);
        expect(yield* rowsOf(past)).toBe(3);
        expect(yield* eligible(1)).toBe(1);
        expect(yield* deletedAll).toBe(3);

        expect(yield* Effect.all([past, recent, live].map(rowsOf))).toEqual([0, 2, 2]);
        expect(yield* holdsSession(past.userId, past.conversationId, sessionId)).toBe(false);
        expect(yield* holdsSession(recent.userId, recent.conversationId, sessionId)).toBe(true);
        expect(
          yield* Database.use((db) =>
            db
              .select()
              .from(claudeBrokenSessions)
              .where(eq(claudeBrokenSessions.conversationId, past.conversationId)),
          ),
        ).toEqual([]);
        expect(
          yield* Database.use((db) =>
            db
              .select({ refs: claudeSessionBlob.refs })
              .from(claudeSessionBlob)
              .where(eq(claudeSessionBlob.key, blobKey)),
          ),
        ).toEqual([{ refs: 4 }]);
        expect(yield* eligible()).toBe(0);
      }),
  );

  it.effect(
    "deletes what a live session compacted away over 14 days ago, and the session resumes exactly as before",
    () =>
      Effect.gen(function* () {
        const past = yield* openAgent({ compactedAt: daysAgo(15) });
        const recent = yield* openAgent({ compactedAt: daysAgo(13) });
        const pastSession = yield* compactedSession(past, daysAgo(15));
        yield* compactedSession(recent, daysAgo(13));
        const before = yield* resumed(past, pastSession);

        expect(before).toEqual([TITLE, said("kept"), COMPACTED, said("after")]);
        expect(yield* eligible()).toBe(2);
        expect(yield* deletedAll).toBe(2);

        expect(yield* Effect.all([past, recent].map(rowsOf))).toEqual([6, 8]);
        expect(yield* resumed(past, pastSession)).toEqual(before);
        expect(yield* resumed(past, pastSession, "subagents/agent-1")).toEqual([said("subagent")]);
        expect(yield* holdsSession(past.userId, past.conversationId, pastSession)).toBe(true);
      }),
  );
});
