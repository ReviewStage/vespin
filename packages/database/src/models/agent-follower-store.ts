import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { and, asc, eq, exists, isNull, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { follower } from "../schemas/follower.js";
import { FOLLOWER_TARGET } from "../storage-vocabulary.js";
import {
  deleteFollower,
  followerOf,
  insertFollower,
  updateFollowerMachines,
} from "./follower-rows.js";
import { agentReadableBy } from "./workspace-store.js";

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
}

export interface AgentFollowersWritten {
  readonly followers: readonly AgentFollower[];
  readonly txid?: string;
}

const KeySchema = Schema.Struct({ agentId: Schema.String, userId: Schema.String });

type ReachedAgent = RowOf<typeof findReachableAgent>;

function memberOfAgentWorkspace(
  userId: string | typeof follower.userId | typeof agentTable.userId,
) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, agentTable.organizationId))),
  );
}

const findReachableAgent = findRowOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  execute: ({ db, agentId }) =>
    db
      .selectAgents(
        {
          id: agentTable.id,
          ownerId: agentTable.userId,
          ownerIsMember: sql<boolean>`${memberOfAgentWorkspace(agentTable.userId)}`,
          managerRole: agentTable.managerRole,
        },
        and(eq(agentTable.id, agentId), isNull(agentTable.taskId)),
      )
      .limit(1),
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
        .limit(1)
        .for("key share"),
    ),
});

const findFollowers = findRows({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({
          userId: follower.userId,
          machines: follower.machines,
        })
        .from(follower)
        .innerJoin(agentTable, followerOf(FOLLOWER_TARGET.AGENT, agentTable.id))
        .where(
          and(
            eq(agentTable.id, agentId),
            sql`${follower.userId} is distinct from ${agentTable.userId}`,
            memberOfAgentWorkspace(follower.userId),
            agentReadableBy(follower.userId),
          ),
        )
        .orderBy(asc(follower.createdAt), asc(follower.userId)),
    ),
});

function agentKey(agentId: string, userId: string) {
  return { targetKind: FOLLOWER_TARGET.AGENT, targetId: agentId, userId };
}

function followersOf(agent: ReachedAgent): AgentFollowerEffect<readonly AgentFollower[]> {
  return Effect.map(findFollowers(agent.id), (rows) => {
    const others = rows.map((row) => ({
      userId: row.userId,
      owner: false,
      machines: row.machines,
    }));

    if (agent.ownerId === null || !agent.ownerIsMember) return others;

    const owner = {
      userId: agent.ownerId,
      owner: true,
      machines: true,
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

export function followAgent(
  db: MemberDatabase,
  write: { readonly agentId: string; readonly followerId: string; readonly machines: boolean },
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>> {
  const { agentId, followerId, machines } = write;

  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ db, agentId });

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

      const written = yield* insertFollower({
        ...agentKey(agentId, followerId),
        machines,
        now,
      });

      return Option.some(yield* writtenOf(reached.value, written));
    }),
  );
}

export function unfollowAgent(
  db: MemberDatabase,
  agentId: string,
  followerId: string = db.userId,
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>, AgentFollowerIsOwner> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ db, agentId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.ownerId === followerId) return yield* new AgentFollowerIsOwner();
      const written = yield* deleteFollower(agentKey(agentId, followerId));

      return Option.some(yield* writtenOf(reached.value, written));
    }),
  );
}

export function setAgentFollowerMachines(
  db: MemberDatabase,
  agentId: string,
  machines: boolean,
): AgentFollowerEffect<Option.Option<AgentFollowersWritten>, AgentFollowerIsOwner> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* findReachableAgent({ db, agentId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.ownerId === db.userId) return yield* new AgentFollowerIsOwner();

      const written = yield* updateFollowerMachines({
        ...agentKey(agentId, db.userId),
        machines,
      });

      const after = yield* writtenOf(reached.value, written);

      if (!after.followers.some((follower) => follower.userId === db.userId)) return Option.none();

      return Option.some(after);
    }),
  );
}
