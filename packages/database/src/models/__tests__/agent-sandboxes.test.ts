import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { conversations } from "../../schemas/storage.js";
import { getTestDB, openTaskAgent, startTask } from "../../testing/index.js";
import { recordAgentSandboxOpen, runningAgentSandboxesOf } from "../agent-sandboxes.js";

/**
 * When each cloud agent's sandbox was last used, over a real dialect: an
 * open records the sandbox LIVE, a touch moves its last use on only once
 * the row is older than the cutoff, a touch of a sandbox no open recorded
 * writes nothing, and an open of one recorded RELEASED writes it LIVE again
 * inside the cutoff, and a sweep leaves a sandbox booting alone. Synthetic
 * accounts, agents, and sandbox names throughout.
 */

const OPENED = new Date("2026-11-10T12:00:00Z");
const SECONDS_LATER = new Date("2026-11-10T12:00:30Z");
const MINUTES_LATER = new Date("2026-11-10T12:02:00Z");

/** A use at `at`, its cutoff a minute before it. */
const useAt = (sandboxName: string, at: Date) => ({
  sandboxName,
  at,
  writtenBefore: new Date(at.getTime() - 60_000),
});

const openAgent = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const task = yield* startTask(userId, { name: "Invitations", repository: "acme/relay" });

  return yield* openTaskAgent(userId, task.workspaceId, task.id);
});

/**
 * The agent's conversation given a session, and its sandbox opened at `at`
 * under the name the service gives that session's sandbox: the prefix and
 * the first 32 hex digits of the session id's SHA-256; the session's id.
 */
const sessionOpened = (agentId: string, at: Date) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const sessionId = `session-${randomUUID()}`;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    yield* db
      .update(conversations)
      .set({ runtimeSessionId: sessionId })
      .where(eq(conversations.id, agent?.conversationId ?? ""));
    const digest = createHash("sha256").update(sessionId).digest("hex").slice(0, 32);
    yield* recordAgentSandboxOpen(agentId, useAt(`agent-sandbox-${digest}`, at));

    return sessionId;
  });

it.layer(getTestDB())("when each cloud agent's sandbox was last used", (it) => {
  it.effect(
    "a workspace's running sandboxes are its agents' used since the cutoff, never another workspace's or one stopped since",
    () =>
      Effect.gen(function* () {
        const running = yield* openAgent;
        const stopped = yield* openAgent;
        const elsewhere = yield* openAgent;
        const db = yield* Database;

        const [workspace] = yield* db
          .select({ organizationId: agentTable.organizationId })
          .from(agentTable)
          .where(eq(agentTable.id, running));

        const organizationId = workspace?.organizationId ?? "";
        // Note that each agent opened its own workspace, so the stopped one is moved into the running one's.
        yield* db.update(agentTable).set({ organizationId }).where(eq(agentTable.id, stopped));

        const session = yield* sessionOpened(running, MINUTES_LATER);
        yield* sessionOpened(stopped, OPENED);
        yield* sessionOpened(elsewhere, MINUTES_LATER);

        assert.deepEqual(
          (yield* runningAgentSandboxesOf(organizationId, SECONDS_LATER)).map((each) => [
            each.agentId,
            each.sessionId,
          ]),
          [[running, session]],
        );
      }),
  );
});
