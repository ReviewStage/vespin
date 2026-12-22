import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import { and, asc, eq, exists, inArray, not, or, type SQL, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentFollower } from "../schemas/agent-follower.js";
import { automation } from "../schemas/automation.js";
import { conversationUsage } from "../schemas/conversation-usage.js";
import { inboxItem } from "../schemas/inbox.js";
import { managerMember } from "../schemas/manager-member.js";
import { nativeCallKey } from "../schemas/native-call-key.js";
import { runnerLine } from "../schemas/runner-line.js";
import { slackManagerApp } from "../schemas/slack-manager-app.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { taskFollower } from "../schemas/task-follower.js";
import { MANAGER_MEMBER_ROLE, VISIBILITY } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";
import { isWorkspaceMember, memberOfManager } from "./workspace-store.js";

export type ManagerMemberEffect<A, E = never> = Effect.Effect<
  A,
  StoreFailure | E,
  DatabaseServices
>;

export class ManagerNotMadePrivate extends Data.TaggedError("ManagerNotMadePrivate") {}

const MemberKeySchema = Schema.Struct({ managerId: Schema.String, userId: Schema.String });

const MemberRowSchema = Schema.Struct({
  userId: Schema.String,
  role: Schema.Literals(Object.values(MANAGER_MEMBER_ROLE)),
  addedAt: InstantColumnSchema,
});

export type ManagerMember = typeof MemberRowSchema.Type;

export interface ManagerDeparture {
  readonly managerId: string;
  readonly heirId: string | null;
}

const SHARED_MANAGER = and(
  eq(agentTable.kind, AGENT_KIND.MANAGER),
  sql`${agentTable.managerRole} is distinct from ${MANAGER_ROLE.CHIEF_OF_STAFF}`,
);

const PRIVATE_MANAGER = and(SHARED_MANAGER, eq(agentTable.visibility, VISIBILITY.PRIVATE));

export const lockPrivateManager = SqlSchema.findOneOption({
  Request: MemberKeySchema,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: agentTable.organizationId })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, managerId),
            PRIVATE_MANAGER,
            memberOfManager(userId, agentTable.id),
          ),
        )
        .for("update"),
    ),
});

const lockPrivateManagersOf = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            PRIVATE_MANAGER,
            memberOfManager(userId, agentTable.id),
          ),
        )
        .orderBy(asc(agentTable.id))
        .for("update"),
    ),
});

const findOwnedManagers = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            PRIVATE_MANAGER,
            eq(agentTable.userId, userId),
          ),
        ),
    ),
});

const findPublicManager = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    organizationId: Schema.String,
    starterId: Schema.String,
    onSlack: Schema.Boolean,
  }),
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          organizationId: agentTable.organizationId,
          starterId: agentTable.userId,
          onSlack: sql<boolean>`${exists(
            queryBuilder
              .select({ one: slackManagerApp.agentId })
              .from(slackManagerApp)
              .where(eq(slackManagerApp.agentId, agentTable.id)),
          )}`,
        })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, managerId),
            SHARED_MANAGER,
            eq(agentTable.visibility, VISIBILITY.PUBLIC),
          ),
        ),
    ),
});

const lockManager = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.id, managerId))
        .for("update"),
    ),
});

const findMembers = SqlSchema.findAll({
  Request: Schema.String,
  Result: MemberRowSchema,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          userId: managerMember.userId,
          role: managerMember.role,
          addedAt: managerMember.addedAt,
        })
        .from(managerMember)
        .where(eq(managerMember.agentId, managerId))
        .orderBy(asc(managerMember.addedAt), asc(managerMember.userId)),
    ),
});

const insertMember = SqlSchema.void({
  Request: Schema.Struct({
    ...MemberKeySchema.fields,
    role: Schema.Literals(Object.values(MANAGER_MEMBER_ROLE)),
    addedBy: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ managerId, userId, role, addedBy, now }) =>
    Database.use((db) =>
      db
        .insert(managerMember)
        .values({ agentId: managerId, userId, role, addedBy, addedAt: now })
        .onConflictDoNothing(),
    ),
});

const deleteMember = SqlSchema.findOneOption({
  Request: MemberKeySchema,
  Result: Schema.Struct({ role: MemberRowSchema.fields.role }),
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .delete(managerMember)
        .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId)))
        .returning({ role: managerMember.role }),
    ),
});

const updateOwner = SqlSchema.void({
  Request: MemberKeySchema,
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .update(managerMember)
        .set({ role: MANAGER_MEMBER_ROLE.OWNER })
        .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId))),
    ),
});

const updateManagerAccount = SqlSchema.findAll({
  Request: MemberKeySchema,
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          userId,
          payer: null,
          subscriptionId: null,
          runnerTokenHash: null,
          machine: AGENT_MACHINE.VERCEL,
          deviceId: null,
          targetDeviceId: null,
          sandboxProvider: null,
        })
        .where(eq(agentTable.id, managerId))
        .returning({ conversationId: agentTable.conversationId }),
    ),
});

const findConversationTree = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (conversationId) =>
    SqlClient.SqlClient.use(
      (client) => client`
        with recursive tree(id) as (
          select ${conversationId}::uuid
          union
          select child.id from conversations child join tree on child.parent_conversation_id = tree.id
        )
        select id from tree`,
    ),
});

const updateConversationsAccount = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, ids: Schema.Array(Schema.String) }),
  execute: ({ userId, ids }) =>
    Database.use((db) =>
      Effect.all(
        [
          db
            .update(conversations)
            .set({ userId, runtimeSessionId: null })
            .where(inArray(conversations.id, [...ids])),
          ...[messages, turns, conversationUsage, nativeCallKey].map((table) =>
            db
              .update(table)
              .set({ userId })
              .where(inArray(table.conversationId, [...ids])),
          ),
        ],
        { discard: true },
      ),
    ),
});

const updateThreadsAccount = SqlSchema.void({
  Request: MemberKeySchema,
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db.update(inboxItem).set({ userId }).where(eq(inboxItem.agentId, managerId)),
    ),
});

const deleteRunnerLines = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) => db.delete(runnerLine).where(eq(runnerLine.agentId, managerId))),
});

const handedTo = Effect.fnUntraced(function* (
  managerId: string,
  heirId: string,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  yield* updateOwner({ managerId, userId: heirId });

  for (const { conversationId } of yield* updateManagerAccount({ managerId, userId: heirId })) {
    const tree = yield* findConversationTree(conversationId);
    yield* updateConversationsAccount({ userId: heirId, ids: tree.map(({ id }) => id) });
  }

  yield* updateThreadsAccount({ managerId, userId: heirId });
  yield* deleteRunnerLines(managerId);
});

function tasksUnder(managerId: string) {
  return queryBuilder.select({ id: task.id }).from(task).where(eq(task.managerAgentId, managerId));
}

function outsider(
  managerId: string,
  userId: typeof agentFollower.userId | typeof taskFollower.userId | typeof task.assigneeId,
): SQL {
  return not(
    exists(
      queryBuilder
        .select({ one: managerMember.userId })
        .from(managerMember)
        .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId))),
    ),
  );
}

const deleteOutsideFollowers = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .delete(agentFollower)
        .where(
          and(eq(agentFollower.agentId, managerId), outsider(managerId, agentFollower.userId)),
        ),
    ),
});

const deleteOutsideTaskFollowers = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .delete(taskFollower)
        .where(
          and(
            inArray(taskFollower.taskId, tasksUnder(managerId)),
            outsider(managerId, taskFollower.userId),
          ),
        ),
    ),
});

const clearOutsideAssignees = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ assigneeId: null })
        .where(
          and(
            eq(task.managerAgentId, managerId),
            sql`${task.assigneeId} is not null`,
            outsider(managerId, task.assigneeId),
          ),
        ),
    ),
});

const updateManagerPrivate = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ visibility: VISIBILITY.PRIVATE })
        .where(eq(agentTable.id, managerId)),
    ),
});

const updateTasksPrivate = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ visibility: VISIBILITY.PRIVATE })
        .where(eq(task.managerAgentId, managerId)),
    ),
});

const updateAutomationsPrivate = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({ privateManagerId: managerId })
        .where(
          inArray(
            automation.targetAgentId,
            queryBuilder
              .select({ id: agentTable.id })
              .from(agentTable)
              .where(
                or(eq(agentTable.id, managerId), inArray(agentTable.taskId, tasksUnder(managerId))),
              ),
          ),
        ),
    ),
});

const clearCrossingParents = SqlSchema.void({
  Request: Schema.Struct({ managerId: Schema.String, organizationId: Schema.String }),
  execute: ({ managerId, organizationId }) =>
    Database.use((db) => {
      const under = inArray(task.id, tasksUnder(managerId));
      const parentUnder = inArray(task.parentTaskId, tasksUnder(managerId));

      return db
        .update(task)
        .set({ parentTaskId: null })
        .where(
          and(
            eq(task.organizationId, organizationId),
            sql`${task.parentTaskId} is not null`,
            sql`(${under}) <> (${parentUnder})`,
          ),
        );
    }),
});

const deleteCrossingBlocks = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) => {
      const blocker = inArray(taskBlock.blockerTaskId, tasksUnder(managerId));
      const blocked = inArray(taskBlock.blockedTaskId, tasksUnder(managerId));

      return db.delete(taskBlock).where(sql`(${blocker}) <> (${blocked})`);
    }),
});

function outsidersLetGo(managerId: string): ManagerMemberEffect<void> {
  return Effect.all(
    [
      deleteOutsideFollowers(managerId),
      deleteOutsideTaskFollowers(managerId),
      clearOutsideAssignees(managerId),
    ],
    { discard: true },
  );
}

const departed = Effect.fnUntraced(function* (
  managerId: string,
  userId: string,
): Effect.fn.Return<ManagerDeparture, StoreFailure, DatabaseServices> {
  const left = yield* deleteMember({ managerId, userId });
  const [longest] = yield* findMembers(managerId);
  yield* outsidersLetGo(managerId);

  const owned = Option.isSome(left) && left.value.role === MANAGER_MEMBER_ROLE.OWNER;

  if (!owned || longest === undefined) return { managerId, heirId: null };
  yield* handedTo(managerId, longest.userId);

  return { managerId, heirId: longest.userId };
});

const findManagerServers = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    allowedServers: Schema.NullOr(Schema.Array(Schema.String)),
    memberCount: Schema.Number,
  }),
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          allowedServers: agentTable.allowedServers,
          memberCount: sql<number>`(select count(*)::int from ${managerMember} where ${eq(managerMember.agentId, agentTable.id)})`,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, managerId), PRIVATE_MANAGER)),
    ),
});

const updateAllowedServers = SqlSchema.findAll({
  Request: Schema.Struct({
    ...MemberKeySchema.fields,
    allowedServers: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ managerId, userId, allowedServers }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ allowedServers })
        .where(
          and(
            eq(agentTable.id, managerId),
            eq(agentTable.userId, userId),
            PRIVATE_MANAGER,
            memberOfManager(userId, agentTable.id),
          ),
        )
        .returning({ id: agentTable.id }),
    ),
});

export interface ManagerServers {
  readonly allowedServers: readonly string[];
  readonly shared: boolean;
}

export function readManagerServers(
  managerId: string,
): ManagerMemberEffect<Option.Option<ManagerServers>> {
  return Effect.map(
    findManagerServers(managerId),
    Option.map(({ allowedServers, memberCount }) => ({
      allowedServers: allowedServers ?? [],
      shared: memberCount !== 1,
    })),
  );
}

export function allowManagerServers(
  ownerId: string,
  managerId: string,
  servers: readonly string[],
): ManagerMemberEffect<boolean> {
  return Effect.map(
    updateAllowedServers({ managerId, userId: ownerId, allowedServers: [...new Set(servers)] }),
    (rows) => rows.length > 0,
  );
}

export function listManagerMembers(
  managerId: string,
): ManagerMemberEffect<readonly ManagerMember[]> {
  return findMembers(managerId);
}

export function managersOwnedBy(
  organizationId: string,
  userId: string,
): ManagerMemberEffect<readonly { readonly id: string }[]> {
  return findOwnedManagers({ organizationId, userId });
}

export function addManagerMember(
  userId: string,
  managerId: string,
  addedId: string,
): ManagerMemberEffect<Option.Option<readonly ManagerMember[]>> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockPrivateManager({ managerId, userId });

      if (Option.isNone(locked)) return Option.none();

      if (!(yield* isWorkspaceMember(addedId, locked.value.organizationId))) return Option.none();
      yield* insertMember({
        managerId,
        userId: addedId,
        role: MANAGER_MEMBER_ROLE.MEMBER,
        addedBy: userId,
        now: yield* DateTime.nowAsDate,
      });

      return Option.some(yield* findMembers(managerId));
    }),
  );
}

export function removeManagerMember(
  userId: string,
  managerId: string,
  removedId: string,
): ManagerMemberEffect<Option.Option<ManagerDeparture>> {
  return inTransaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* lockPrivateManager({ managerId, userId }))) return Option.none();

      return Option.some(yield* departed(managerId, removedId));
    }),
  );
}

export function leaveWorkspaceManagers(
  organizationId: string,
  userId: string,
): ManagerMemberEffect<readonly ManagerDeparture[]> {
  return inTransaction(
    Effect.flatMap(lockPrivateManagersOf({ organizationId, userId }), (managers) =>
      Effect.forEach(managers, ({ id }) => departed(id, userId)),
    ),
  );
}

export function managerToMakePrivate(
  managerId: string,
): ManagerMemberEffect<
  { readonly organizationId: string; readonly starterId: string },
  ManagerNotMadePrivate
> {
  return Effect.gen(function* () {
    const found = yield* findPublicManager(managerId);

    if (Option.isNone(found) || found.value.onSlack) return yield* new ManagerNotMadePrivate();
    const { organizationId, starterId } = found.value;

    if (!(yield* isWorkspaceMember(starterId, organizationId))) {
      return yield* new ManagerNotMadePrivate();
    }

    return { organizationId, starterId };
  });
}

export function makeManagerPrivate(
  adminId: string,
  managerId: string,
): ManagerMemberEffect<readonly ManagerMember[], ManagerNotMadePrivate> {
  return inTransaction(
    Effect.gen(function* () {
      yield* lockManager(managerId);
      const { organizationId, starterId } = yield* managerToMakePrivate(managerId);
      const seeded = { managerId, addedBy: adminId, now: yield* DateTime.nowAsDate };
      yield* insertMember({ ...seeded, userId: starterId, role: MANAGER_MEMBER_ROLE.OWNER });
      yield* insertMember({ ...seeded, userId: adminId, role: MANAGER_MEMBER_ROLE.MEMBER });
      yield* updateManagerPrivate(managerId);
      yield* updateTasksPrivate(managerId);
      yield* updateAutomationsPrivate(managerId);
      yield* clearCrossingParents({ managerId, organizationId });
      yield* deleteCrossingBlocks(managerId);
      yield* outsidersLetGo(managerId);

      return yield* findMembers(managerId);
    }),
  );
}
