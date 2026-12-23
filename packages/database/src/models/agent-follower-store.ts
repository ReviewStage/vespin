import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { and, asc, eq, exists, isNull, ne, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { CURRENT_TXID, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { agentFollower } from "../schemas/agent-follower.js";
import { member } from "../schemas/auth.js";
import { InstantColumnSchema } from "./columns.js";
import { agentVisibleTo } from "./workspace-store.js";

export type AgentFollowerEffect<A, E = never> = Effect.Effect<
  A,
  StoreFailure | E,
  DatabaseServices
>;

export class AgentFollowerIsOwner extends Data.TaggedError("AgentFollowerIsOwner") {}

export interface AgentFollower {
  readonly userId: string;
  readonly owner: boolean;
  readonly machines: boolean;
  readonly followedAt: number;
}

export interface AgentFollowersWritten {
  readonly followers: readonly AgentFollower[];
  readonly txid?: string;
}

const KeySchema = Schema.Struct({ agentId: Schema.String, userId: Schema.String });

const FollowerRowSchema = Schema.Struct({
  userId: Schema.String,
  machines: Schema.Boolean,
  followedAt: InstantColumnSchema,
});

const ReachedRowSchema = Schema.Struct({
  id: Schema.String,
  ownerId: Schema.String,
  ownerIsMember: Schema.Boolean,
  managerRole: Schema.NullOr(Schema.Literals(Object.values(MANAGER_ROLE))),
  startedAt: InstantColumnSchema,
});

type ReachedAgent = typeof ReachedRowSchema.Type;

function memberOfAgentWorkspace(
  userId: string | typeof agentFollower.userId | typeof agentTable.userId,
) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, agentTable.organizationId))),
  );
}

const findReachableAgent = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: ReachedRowSchema,
  execute: ({ agentId, userId }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          ownerId: agentTable.userId,
          ownerIsMember: sql<boolean>`${memberOfAgentWorkspace(agentTable.userId)}`,
          managerRole: agentTable.managerRole,
          startedAt: agentTable.createdAt,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), isNull(agentTable.taskId), agentVisibleTo(userId)))
        .limit(1),
    ),
});

const findFollowerMembership = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), memberOfAgentWorkspace(userId)))
        .limit(1),
    ),
});

const findFollowers = SqlSchema.findAll({
  Request: Schema.String,
  Result: FollowerRowSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({
          userId: agentFollower.userId,
          machines: agentFollower.machines,
          followedAt: agentFollower.createdAt,
        })
        .from(agentFollower)
        .innerJoin(agentTable, eq(agentTable.id, agentFollower.agentId))
        .where(
          and(
            eq(agentFollower.agentId, agentId),
            ne(agentFollower.userId, agentTable.userId),
            memberOfAgentWorkspace(agentFollower.userId),
          ),
        )
        .orderBy(asc(agentFollower.createdAt), asc(agentFollower.userId)),
    ),
});

const insertFollower = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ agentId, userId, machines, now }) =>
    Database.use((db) =>
      db
        .insert(agentFollower)
        .values({ agentId, userId, machines, createdAt: now })
        .onConflictDoNothing()
        .returning({ txid: CURRENT_TXID }),
    ),
});

const updateMachines = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean }),
  Result: TxidRowSchema,
  execute: ({ agentId, userId, machines }) =>
    Database.use((db) =>
      db
        .update(agentFollower)
        .set({ machines })
        .where(
          and(
            eq(agentFollower.agentId, agentId),
            eq(agentFollower.userId, userId),
            sql`${agentFollower.machines} is distinct from ${machines}`,
          ),
        )
        .returning({ txid: CURRENT_TXID }),
    ),
});

const deleteFollower = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: TxidRowSchema,
  execute: ({ agentId, userId }) =>
    Database.use((db) =>
      db
        .delete(agentFollower)
        .where(and(eq(agentFollower.agentId, agentId), eq(agentFollower.userId, userId)))
        .returning({ txid: CURRENT_TXID }),
    ),
});

function followersOf(agent: ReachedAgent): AgentFollowerEffect<readonly AgentFollower[]> {
  return Effect.map(findFollowers(agent.id), (rows) => {
    const others = rows.map((row) => ({
      userId: row.userId,
      owner: false,
      machines: row.machines,
      followedAt: row.followedAt.getTime(),
    }));

    if (!agent.ownerIsMember) return others;

    const owner = {
      userId: agent.ownerId,
      owner: true,
      machines: true,
      followedAt: agent.startedAt.getTime(),
    };

    return [owner, ...others];
  });
}

function writtenOf(
  agent: ReachedAgent,
  written: Option.Option<{ readonly txid: string }>,
): AgentFollowerEffect<AgentFollowersWritten> {
  return Effect.map(followersOf(agent), (followers) =>
    Option.match(written, {
      onNone: () => ({ followers }),
      onSome: ({ txid }) => ({ followers, txid }),
    }),
  );
}

export function listAgentFollowers(
  userId: string,
  agentId: string,
): AgentFollowerEffect<Option.Option<readonly AgentFollower[]>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableAgent({ agentId, userId });

    if (Option.isNone(reached)) return Option.none();

    return Option.some(yield* followersOf(reached.value));
  });
}

export function followAgent(
  userId: string,
  write: { readonly agentId: string; readonly followerId: string; readonly machines: boolean },
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>> {
  const { agentId, followerId, machines } = write;

  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ agentId, userId });

      if (Option.isNone(reached) || reached.value.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) {
        return Option.none();
      }

      if (Option.isNone(yield* findFollowerMembership({ agentId, userId: followerId }))) {
        return Option.none();
      }

      if (reached.value.ownerId === followerId) {
        return Option.some(yield* writtenOf(reached.value, Option.none()));
      }

      const now = yield* DateTime.nowAsDate;
      const written = yield* insertFollower({ agentId, userId: followerId, machines, now });

      return Option.some(yield* writtenOf(reached.value, written));
    }),
  );
}

export function unfollowAgent(
  userId: string,
  agentId: string,
  followerId: string = userId,
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>, AgentFollowerIsOwner> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ agentId, userId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.ownerId === followerId) return yield* new AgentFollowerIsOwner();
      const written = yield* deleteFollower({ agentId, userId: followerId });

      return Option.some(yield* writtenOf(reached.value, written));
    }),
  );
}

export function setAgentFollowerMachines(
  userId: string,
  agentId: string,
  machines: boolean,
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>, AgentFollowerIsOwner> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ agentId, userId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.ownerId === userId) return yield* new AgentFollowerIsOwner();
      const written = yield* updateMachines({ agentId, userId, machines });
      const after = yield* writtenOf(reached.value, written);

      if (!after.followers.some((follower) => follower.userId === userId)) return Option.none();

      return Option.some(after);
    }),
  );
}
