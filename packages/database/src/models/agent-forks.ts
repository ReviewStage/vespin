import { randomUUID } from "node:crypto";
import { AGENT_ARCHIVER } from "@repo/features/agent-wire";
import { TURN_OPEN, TURN_UNFINISHED, type TurnStatus } from "@repo/wire";
import { and, asc, eq, exists, inArray, isNull, lte, notExists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Struct } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseClient } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentQueue, queuedMessage } from "../schemas/agent-queue.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { conversations, messages, standingLine, turns } from "../schemas/storage.js";
import { unclaimedAt } from "./agent-queue-store.js";
import {
  type Agent,
  type AgentStoreEffect,
  readAgent,
  readAgentOfConversation,
} from "./agent-store.js";
import type { ConversationTarget } from "./writer.js";

const forkManager = alias(agentTable, "fork_manager");

type AgentColumns = typeof agentTable.$inferSelect;

const STARTS_WITHOUT = {
  automationId: null,
  automationRunId: null,
  automationOrigin: null,
  startedFrom: null,
  source: null,
  startedByAgentId: null,
  fromMessage: null,
  lastStep: null,
  compactedAt: null,
  publishedRead: null,
  saidAt: null,
  notice: null,
  face: null,
  managerRole: null,
  servesUserId: null,
  archivedAt: null,
  archivedBy: null,
  runnerTokenHash: null,
  runnerLaunch: 0,
  runnerLaunchedAt: null,
} satisfies Partial<AgentColumns>;

const RUNS_APART = [
  "id",
  "conversationId",
  "forkOf",
  "startedFrom",
  "createdAt",
  "archivedAt",
  "archivedBy",
  "machine",
  "deviceId",
  "sandboxProvider",
] as const satisfies readonly (keyof Agent)[];

const insertFork = Effect.fnUntraced(function* (manager: Agent, forkKey: string) {
  const db = yield* Database;
  const now = yield* DateTime.nowAsDate;
  const id = randomUUID();
  const conversationId = randomUUID();

  const [row] = yield* db
    .select({ agent: agentTable, kind: conversations.kind, runtime: conversations.runtime })
    .from(agentTable)
    .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
    .where(and(eq(agentTable.id, manager.id), isNull(agentTable.archivedAt)));

  if (row === undefined) return undefined;
  const { agent, kind, runtime } = row;

  yield* db.insert(conversations).values({
    id: conversationId,
    userId: agent.userId,
    kind,
    runtime,
    createdAt: now,
    lastActivityAt: now,
  });
  yield* db.insert(agentTable).values({
    ...agent,
    ...STARTS_WITHOUT,
    id,
    conversationId,
    forkOf: agent.id,
    forkKey,
    idempotencyKey: `fork:${id}`,
    createdAt: now,
  });

  const repositories = yield* db
    .select()
    .from(agentRepository)
    .where(eq(agentRepository.agentId, agent.id));

  if (repositories.length > 0) {
    yield* db
      .insert(agentRepository)
      .values(repositories.map((repository) => ({ ...repository, agentId: id })));
  }

  return id;
});

const lockManagerForks = Effect.fnUntraced(function* (conversationId: string) {
  const db = yield* Database;
  yield* db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .for("update");
});

export function forkUnder(manager: Agent, forkKey: string): AgentStoreEffect<Option.Option<Agent>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const db = yield* Database;
        yield* lockManagerForks(manager.conversationId);

        const [live] = yield* db
          .select({ id: agentTable.id, conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(
            and(
              eq(agentTable.forkOf, manager.id),
              eq(agentTable.forkKey, forkKey),
              isNull(agentTable.archivedAt),
            ),
          );

        if (live !== undefined) {
          yield* db
            .update(conversations)
            .set({ lastActivityAt: yield* DateTime.nowAsDate })
            .where(eq(conversations.id, live.conversationId));
        }

        const id = live?.id ?? (yield* insertFork(manager, forkKey));

        return id === undefined ? Option.none() : yield* readAgent(manager.userId, id);
      }),
    ),
  );
}

const turnsIn = (db: DatabaseClient, statuses: readonly TurnStatus[]) =>
  db
    .select({ id: turns.id })
    .from(turns)
    .where(
      and(
        eq(turns.conversationId, agentTable.conversationId),
        inArray(turns.status, [...statuses]),
      ),
    );

const siblingsOf = (fork: ForkOfManager) =>
  and(
    eq(agentTable.userId, fork.userId),
    eq(agentTable.forkOf, fork.forkOf),
    isNull(agentTable.archivedAt),
  );

interface ForkOfManager {
  readonly userId: string;
  readonly forkOf: string;
}

export function forksAtWork(fork: ForkOfManager): AgentStoreEffect<ReadonlySet<string>> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(and(siblingsOf(fork), exists(turnsIn(db, TURN_OPEN))));

    return new Set(rows.map(({ id }) => id));
  });
}

export function longestWaitingFork(fork: ForkOfManager): AgentStoreEffect<Option.Option<Agent>> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const [waiting] = yield* db
      .select({ id: agentTable.id })
      .from(agentTable)
      .innerJoin(queuedMessage, eq(queuedMessage.agentId, agentTable.id))
      .leftJoin(agentQueue, eq(agentQueue.agentId, agentTable.id))
      .where(
        and(
          siblingsOf(fork),
          unclaimedAt(yield* DateTime.nowAsDate),
          isNull(agentQueue.pausedBecause),
          notExists(turnsIn(db, TURN_UNFINISHED)),
        ),
      )
      .orderBy(asc(queuedMessage.createdAt))
      .limit(1);

    return waiting === undefined ? Option.none() : yield* readAgent(fork.userId, waiting.id);
  });
}

const RETIRED_REASON = "Idle";

export function retireIdleFork(
  fork: { readonly userId: string; readonly agentId: string },
  quietSince: Date,
): AgentStoreEffect<boolean> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const db = yield* Database;

        const [manager] = yield* db
          .select({ conversationId: forkManager.conversationId })
          .from(agentTable)
          .innerJoin(forkManager, eq(forkManager.id, agentTable.forkOf))
          .where(and(eq(agentTable.id, fork.agentId), eq(agentTable.userId, fork.userId)));

        if (manager === undefined) return false;
        yield* lockManagerForks(manager.conversationId);

        const retired = yield* db
          .update(agentTable)
          .set({
            archivedAt: yield* DateTime.nowAsDate,
            archivedBy: { by: AGENT_ARCHIVER.APP, userId: fork.userId, reason: RETIRED_REASON },
          })
          .where(
            and(
              eq(agentTable.id, fork.agentId),
              eq(agentTable.userId, fork.userId),
              isNull(agentTable.archivedAt),
              exists(
                db
                  .select({ id: conversations.id })
                  .from(conversations)
                  .where(
                    and(
                      eq(conversations.id, agentTable.conversationId),
                      lte(conversations.lastActivityAt, quietSince),
                    ),
                  ),
              ),
              notExists(turnsIn(db, TURN_UNFINISHED)),
              notExists(
                db
                  .select({ id: queuedMessage.id })
                  .from(queuedMessage)
                  .where(eq(queuedMessage.agentId, agentTable.id)),
              ),
            ),
          )
          .returning({ id: agentTable.id });

        return retired.length > 0;
      }),
    ),
  );
}

export function forkHearing(
  manager: Agent,
  line: { readonly forkKey: string; readonly clientId: string },
): AgentStoreEffect<Option.Option<Agent>> {
  return Effect.gen(function* () {
    const db = yield* Database;

    const [holder] = yield* db
      .select({ id: agentTable.id })
      .from(agentTable)
      .innerJoin(messages, eq(messages.conversationId, agentTable.conversationId))
      .where(
        and(
          eq(agentTable.userId, manager.userId),
          or(eq(agentTable.id, manager.id), eq(agentTable.forkOf, manager.id)),
          eq(messages.clientId, line.clientId),
          standingLine(messages),
        ),
      )
      .limit(1);

    return holder === undefined
      ? yield* forkUnder(manager, line.forkKey)
      : yield* readAgent(manager.userId, holder.id);
  });
}

export function isFork<Forked extends Pick<Agent, "forkOf">>(
  agent: Forked,
): agent is Forked & { readonly forkOf: string } {
  return agent.forkOf !== null && agent.forkOf !== undefined;
}

export function managerIdOf(agent: Pick<Agent, "id" | "forkOf">): string {
  return agent.forkOf ?? agent.id;
}

export function asManager(agent: Agent): Agent {
  return { ...agent, id: managerIdOf(agent) };
}

export function runnerAgentOf(target: ConversationTarget): AgentStoreEffect<Option.Option<Agent>> {
  return Effect.gen(function* () {
    const own = yield* readAgentOfConversation(target.userId, target.conversationId);

    if (Option.isNone(own)) return own;
    const fork = own.value;

    if (!isFork(fork)) return own;

    return Option.map(yield* readAgent(target.userId, fork.forkOf), (manager) => ({
      ...manager,
      ...Struct.pick(fork, RUNS_APART),
    }));
  });
}

export function actingAgentOf(target: {
  readonly userId: string;
  readonly conversationId: string;
}): AgentStoreEffect<Option.Option<Agent>> {
  const { userId, conversationId } = target;

  return Effect.gen(function* () {
    const own = yield* readAgentOfConversation(userId, conversationId);
    const forkOf = Option.getOrUndefined(own)?.forkOf ?? null;

    if (forkOf === null) return own;

    return Option.map(yield* readAgent(userId, forkOf), (manager) => ({
      ...manager,
      conversationId,
    }));
  });
}

export function savedSessionsHome(
  target: ConversationTarget,
): AgentStoreEffect<ConversationTarget> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ conversationId: forkManager.conversationId })
        .from(agentTable)
        .innerJoin(
          forkManager,
          and(eq(forkManager.id, agentTable.forkOf), eq(forkManager.userId, target.userId)),
        )
        .where(
          and(
            eq(agentTable.conversationId, target.conversationId),
            eq(agentTable.userId, target.userId),
          ),
        ),
    ),
    ([home]) => ({ ...target, ...home }),
  );
}
