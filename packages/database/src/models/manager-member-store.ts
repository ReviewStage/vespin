import { AGENT_KIND, AGENT_MACHINE, type AgentKind, MANAGER_ROLE } from "@repo/features/agent-wire";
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
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import { agentFollower } from "../schemas/agent-follower.js";
import { member } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { conversationUsage } from "../schemas/conversation-usage.js";
import { inboxItem } from "../schemas/inbox.js";
import { managerMember } from "../schemas/manager-member.js";
import { nativeCallKey } from "../schemas/native-call-key.js";
import { runnerLine } from "../schemas/runner-line.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskFollower } from "../schemas/task-follower.js";
import { MANAGER_MEMBER_ROLE, VISIBILITY } from "../storage-vocabulary.js";
import { agentReachableBy, isWorkspaceMember, memberOfManager } from "./workspace-store.js";

export type ManagerMemberEffect<A, E = never> = Effect.Effect<
  A,
  StoreFailure | E,
  DatabaseServices
>;

export class ManagerNotMadePublic extends Data.TaggedError("ManagerNotMadePublic") {}

export class ManagerNotMadePrivate extends Data.TaggedError("ManagerNotMadePrivate") {}

const MemberKeySchema = Schema.Struct({ managerId: Schema.String, userId: Schema.String });

export type ManagerMember = RowOf<typeof findMembers>;

export interface ManagerDeparture {
  readonly managerId: string;
  readonly heirId: string | null;
}

export const SHARED_MANAGER = and(
  eq(agentTable.kind, AGENT_KIND.MANAGER),
  sql`${agentTable.managerRole} is distinct from ${MANAGER_ROLE.CHIEF_OF_STAFF}`,
);

const PUBLIC_MANAGER = and(SHARED_MANAGER, eq(agentTable.visibility, VISIBILITY.PUBLIC));

const PRIVATE_MANAGER = and(SHARED_MANAGER, eq(agentTable.visibility, VISIBILITY.PRIVATE));

export const lockReachedManager = SqlSchema.findOneOption({
  Request: MemberKeySchema,
  Result: Schema.Struct({
    organizationId: Schema.String,
    ownerId: Schema.String,
    visibility: Schema.Literals(Object.values(VISIBILITY)),
  }),
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: agentTable.organizationId,
          ownerId: agentTable.userId,
          visibility: agentTable.visibility,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, managerId), SHARED_MANAGER, agentReachableBy(userId)))
        .for("update"),
    ),
});

const findPublicOwner = findRowOption({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({ userId: agentTable.userId, addedAt: agentTable.createdAt })
        .from(agentTable)
        .innerJoin(
          member,
          and(
            eq(member.organizationId, agentTable.organizationId),
            eq(member.userId, agentTable.userId),
          ),
        )
        .where(and(eq(agentTable.id, managerId), PUBLIC_MANAGER)),
    ),
});

const deletePublicMemberships = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db.delete(managerMember).where(
        and(
          eq(managerMember.userId, userId),
          inArray(
            managerMember.agentId,
            queryBuilder
              .select({ id: agentTable.id })
              .from(agentTable)
              .where(and(eq(agentTable.organizationId, organizationId), PUBLIC_MANAGER)),
          ),
        ),
      ),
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
  }),
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          organizationId: agentTable.organizationId,
          starterId: agentTable.userId,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, managerId), PUBLIC_MANAGER)),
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

const findMembers = findRows({
  Request: Schema.String,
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

const deleteMember = findRowOption({
  Request: MemberKeySchema,
  execute: ({ managerId, userId }) =>
    Database.use((db) =>
      db
        .delete(managerMember)
        .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId)))
        .returning({ role: managerMember.role }),
    ),
});

const updateRole = SqlSchema.void({
  Request: Schema.Struct({
    ...MemberKeySchema.fields,
    role: Schema.Literals(Object.values(MANAGER_MEMBER_ROLE)),
  }),
  execute: ({ managerId, userId, role }) =>
    Database.use((db) =>
      db
        .update(managerMember)
        .set({ role })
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
  yield* updateRole({ managerId, userId: heirId, role: MANAGER_MEMBER_ROLE.OWNER });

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
  Request: Schema.Struct({
    managerId: Schema.String,
    standingServers: Schema.Array(Schema.String),
  }),
  execute: ({ managerId, standingServers }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          visibility: VISIBILITY.PRIVATE,
          allowedServers: sql`coalesce(${agentTable.allowedServers}, ${JSON.stringify(standingServers)}::jsonb)`,
        })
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

const updateManagerPublic = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      Effect.all(
        [
          db
            .update(agentTable)
            .set({
              visibility: VISIBILITY.PUBLIC,
              allowedServers: sql`coalesce(${agentTable.allowedServers}, '[]'::jsonb)`,
            })
            .where(eq(agentTable.id, managerId)),
          db
            .update(task)
            .set({ visibility: VISIBILITY.PUBLIC })
            .where(eq(task.managerAgentId, managerId)),
          db
            .update(automation)
            .set({ privateManagerId: null })
            .where(eq(automation.privateManagerId, managerId)),
        ],
        { discard: true },
      ),
    ),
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

const SERVERS_RESULT = Schema.Struct({
  allowedServers: Schema.NullOr(Schema.Array(Schema.String)),
  visibility: Schema.Literals(Object.values(VISIBILITY)),
  ownerId: Schema.String,
});

const findManagerServers = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SERVERS_RESULT,
  execute: (managerId) =>
    Database.use((db) =>
      db
        .select({
          allowedServers: agentTable.allowedServers,
          visibility: agentTable.visibility,
          ownerId: agentTable.userId,
        })
        .from(agentTable)
        .where(and(eq(agentTable.id, managerId), SHARED_MANAGER)),
    ),
});

const findTaskManagerServers = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SERVERS_RESULT,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          allowedServers: agentTable.allowedServers,
          visibility: agentTable.visibility,
          ownerId: agentTable.userId,
        })
        .from(task)
        .innerJoin(agentTable, eq(agentTable.id, task.managerAgentId))
        .where(and(eq(task.id, taskId), SHARED_MANAGER)),
    ),
});

const serversChosen = ({
  allowedServers,
  visibility,
}: typeof SERVERS_RESULT.Type): Option.Option<readonly string[]> =>
  visibility === VISIBILITY.PRIVATE
    ? Option.some(allowedServers ?? [])
    : Option.fromNullishOr(allowedServers);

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
            SHARED_MANAGER,
            agentReachableBy(userId),
          ),
        )
        .returning({ id: agentTable.id }),
    ),
});

export function readManagerServers(
  managerId: string,
): ManagerMemberEffect<Option.Option<readonly string[]>> {
  return Effect.map(findManagerServers(managerId), Option.flatMap(serversChosen));
}

export function readServersOverAgent(
  callerId: string,
  agent: {
    readonly id: string;
    readonly kind: AgentKind;
    readonly taskId: string | null;
  },
): ManagerMemberEffect<Option.Option<readonly string[]>> {
  if (agent.kind === AGENT_KIND.MANAGER) return readManagerServers(agent.id);

  if (agent.taskId === null) return Effect.succeedNone;

  return Effect.map(findTaskManagerServers(agent.taskId), (found) =>
    found.pipe(
      Option.filter(
        ({ visibility, ownerId }) => visibility === VISIBILITY.PRIVATE || ownerId === callerId,
      ),
      Option.flatMap(serversChosen),
    ),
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

export function listManagerPeople(
  managerId: string,
): ManagerMemberEffect<readonly ManagerMember[]> {
  return Effect.gen(function* () {
    const members = yield* findMembers(managerId);
    const owner = yield* findPublicOwner(managerId);

    return Option.match(owner, {
      onNone: () => members,
      onSome: (found) => [{ ...found, role: MANAGER_MEMBER_ROLE.OWNER }, ...members],
    });
  });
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
      const locked = yield* lockReachedManager({ managerId, userId });

      if (Option.isNone(locked)) return Option.none();

      if (!(yield* isWorkspaceMember(addedId, locked.value.organizationId))) return Option.none();

      if (addedId === locked.value.ownerId) return Option.some(yield* listManagerPeople(managerId));
      yield* insertMember({
        managerId,
        userId: addedId,
        role: MANAGER_MEMBER_ROLE.MEMBER,
        addedBy: userId,
        now: yield* DateTime.nowAsDate,
      });

      return Option.some(yield* listManagerPeople(managerId));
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
      const locked = yield* lockReachedManager({ managerId, userId });

      if (Option.isNone(locked)) return Option.none();

      if (locked.value.visibility === VISIBILITY.PUBLIC) {
        yield* deleteMember({ managerId, userId: removedId });

        return Option.some({ managerId, heirId: null });
      }

      return Option.some(yield* departed(managerId, removedId));
    }),
  );
}

export function leaveWorkspaceManagers(
  organizationId: string,
  userId: string,
): ManagerMemberEffect<readonly ManagerDeparture[]> {
  return inTransaction(
    Effect.gen(function* () {
      yield* deletePublicMemberships({ organizationId, userId });
      const managers = yield* lockPrivateManagersOf({ organizationId, userId });

      return yield* Effect.forEach(managers, ({ id }) => departed(id, userId));
    }),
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

    if (Option.isNone(found)) return yield* new ManagerNotMadePrivate();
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
  standingServers: readonly string[],
): ManagerMemberEffect<readonly ManagerMember[], ManagerNotMadePrivate> {
  return inTransaction(
    Effect.gen(function* () {
      yield* lockManager(managerId);
      const { starterId } = yield* managerToMakePrivate(managerId);
      const seeded = { managerId, addedBy: adminId, now: yield* DateTime.nowAsDate };
      yield* insertMember({ ...seeded, userId: starterId, role: MANAGER_MEMBER_ROLE.OWNER });
      yield* insertMember({ ...seeded, userId: adminId, role: MANAGER_MEMBER_ROLE.MEMBER });
      yield* updateManagerPrivate({ managerId, standingServers });
      yield* updateTasksPrivate(managerId);
      yield* updateAutomationsPrivate(managerId);

      return yield* findMembers(managerId);
    }),
  );
}

export function makeManagerPublic(
  userId: string,
  managerId: string,
): ManagerMemberEffect<readonly ManagerMember[], ManagerNotMadePublic> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockReachedManager({ managerId, userId });

      if (Option.isNone(locked)) return yield* new ManagerNotMadePublic();

      if (locked.value.visibility === VISIBILITY.PRIVATE) {
        yield* updateManagerPublic(managerId);
        yield* deleteMember({ managerId, userId: locked.value.ownerId });
      }

      return yield* listManagerPeople(managerId);
    }),
  );
}

export function handOverManager(
  ownerId: string,
  managerId: string,
  heirId: string,
): ManagerMemberEffect<Option.Option<readonly ManagerMember[]>> {
  return inTransaction(
    Effect.gen(function* () {
      const locked = yield* lockReachedManager({ managerId, userId: ownerId });

      if (Option.isNone(locked) || locked.value.ownerId !== ownerId) return Option.none();
      const members = yield* findMembers(managerId);

      if (heirId === ownerId || !members.some(({ userId }) => userId === heirId)) {
        return Option.none();
      }

      const role = MANAGER_MEMBER_ROLE.MEMBER;

      if (locked.value.visibility === VISIBILITY.PRIVATE) {
        yield* updateRole({ managerId, userId: ownerId, role });
      } else {
        const now = yield* DateTime.nowAsDate;
        yield* deleteMember({ managerId, userId: heirId });
        yield* insertMember({ managerId, userId: ownerId, role, addedBy: ownerId, now });
      }

      yield* handedTo(managerId, heirId);

      return Option.some(yield* listManagerPeople(managerId));
    }),
  );
}
