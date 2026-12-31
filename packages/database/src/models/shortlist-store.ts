import { AGENT_KIND } from "@repo/features/agent-wire";
import { pinPositionsInOrder } from "@repo/features/pin-order";
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  not,
  notInArray,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { Array as Arr, Data, DateTime, Effect, Option, Schema } from "effect";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID, TXID_RETURNING } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { shortlistItem, shortlistItemLink, shortlistItemManager } from "../schemas/shortlist.js";
import { task } from "../schemas/task.js";
import { SHORTLIST_SUBJECT, type ShortlistState } from "../shortlist-vocabulary.js";
import {
  agentVisibleTo,
  itemVisibleTo,
  reachesWorkspace,
  taskReachableBy,
  workspaceReachableBy,
} from "./workspace-store.js";

type ShortlistEffect<A, E = never> = Effect.Effect<A, E | StoreFailure, DatabaseServices>;

type ShortlistSubject =
  | { readonly kind: typeof SHORTLIST_SUBJECT.TASK; readonly taskId: string }
  | { readonly kind: typeof SHORTLIST_SUBJECT.AGENT; readonly agentId: string }
  | {
      readonly kind: typeof SHORTLIST_SUBJECT.PULL_REQUEST;
      readonly repository: string;
      readonly number: number;
    }
  | { readonly kind: typeof SHORTLIST_SUBJECT.THREAD; readonly messageId: string };

interface ShortlistLink {
  readonly id: string;
  readonly subject: ShortlistSubject;
}

export type ShortlistItem = RowOf<typeof findItems> & {
  readonly managerIds: readonly string[];
  readonly links: readonly ShortlistLink[];
};

export interface ShortlistItemChanges {
  readonly title?: string;
  readonly note?: string | null;
  readonly state?: ShortlistState;
  readonly position?: string | null;
  readonly managerIds?: readonly string[];
  readonly links?: readonly ShortlistSubject[];
  readonly byAgentId?: string;
}

export interface NewShortlistItem extends ShortlistItemChanges {
  readonly workspaceId: string;
  readonly title: string;
}

export interface ShortlistItemWritten {
  readonly id: string;
  readonly txid: string;
}

export class ShortlistSubjectUnreached extends Data.TaggedError("ShortlistSubjectUnreached") {}

const NO_SUBJECT_COLUMNS = {
  taskId: null,
  agentId: null,
  repository: null,
  pullRequestNumber: null,
  inboxMessageId: null,
};

function subjectColumns(subject: ShortlistSubject) {
  switch (subject.kind) {
    case SHORTLIST_SUBJECT.TASK:
      return { ...NO_SUBJECT_COLUMNS, taskId: subject.taskId };
    case SHORTLIST_SUBJECT.AGENT:
      return { ...NO_SUBJECT_COLUMNS, agentId: subject.agentId };
    case SHORTLIST_SUBJECT.PULL_REQUEST:
      return {
        ...NO_SUBJECT_COLUMNS,
        repository: subject.repository.toLowerCase(),
        pullRequestNumber: subject.number,
      };
    case SHORTLIST_SUBJECT.THREAD:
      return { ...NO_SUBJECT_COLUMNS, inboxMessageId: subject.messageId };
  }
}

const SubjectColumnsSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(SHORTLIST_SUBJECT.TASK), taskId: Schema.String }),
  Schema.Struct({ kind: Schema.Literal(SHORTLIST_SUBJECT.AGENT), agentId: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal(SHORTLIST_SUBJECT.PULL_REQUEST),
    repository: Schema.String,
    number: Schema.Number,
  }),
  Schema.Struct({ kind: Schema.Literal(SHORTLIST_SUBJECT.THREAD), messageId: Schema.String }),
]);

type Workspace = string | SQLWrapper;

function managersSeenBy(userId: string, workspace: Workspace, ...where: readonly SQL[]) {
  return queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(
      and(
        ...where,
        eq(agentTable.kind, AGENT_KIND.MANAGER),
        eq(agentTable.organizationId, workspace),
        agentVisibleTo(userId),
      ),
    );
}

function agentsSeenBy(userId: string, workspace: Workspace, ...where: readonly SQL[]) {
  return queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(and(...where, eq(agentTable.organizationId, workspace), agentVisibleTo(userId)));
}

function tasksSeenBy(userId: string, workspace: Workspace, ...where: readonly SQL[]) {
  return queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(...where, eq(task.organizationId, workspace), taskReachableBy(userId)));
}

function threadsSeenBy(userId: string, workspace: Workspace, ...where: readonly SQL[]) {
  const inManagerChat = and(
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    eq(agentTable.organizationId, workspace),
    agentVisibleTo(userId),
  );

  const onInboxItem = and(eq(inboxItem.organizationId, workspace), itemVisibleTo(userId));

  return queryBuilder
    .select({ id: inboxMessage.id })
    .from(inboxMessage)
    .leftJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
    .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
    .where(and(...where, or(inManagerChat, onInboxItem)));
}

function tagSeenBy(userId: string, workspace: Workspace): SQL {
  return exists(
    managersSeenBy(userId, workspace, eq(agentTable.id, shortlistItemManager.managerAgentId)),
  );
}

function linkSeenBy(userId: string, workspace: Workspace): SQL | undefined {
  return or(
    eq(shortlistItemLink.subjectKind, SHORTLIST_SUBJECT.PULL_REQUEST),
    exists(tasksSeenBy(userId, workspace, eq(task.id, shortlistItemLink.taskId))),
    exists(agentsSeenBy(userId, workspace, eq(agentTable.id, shortlistItemLink.agentId))),
    exists(threadsSeenBy(userId, workspace, eq(inboxMessage.id, shortlistItemLink.inboxMessageId))),
  );
}

function tagged(where?: SQL): SQL {
  return exists(
    queryBuilder
      .select({ one: shortlistItemManager.managerAgentId })
      .from(shortlistItemManager)
      .where(and(eq(shortlistItemManager.shortlistItemId, shortlistItem.id), where)),
  );
}

function shortlistItemReadableBy(userId: string): SQL | undefined {
  return and(
    workspaceReachableBy(userId, shortlistItem.organizationId),
    or(not(tagged()), tagged(tagSeenBy(userId, shortlistItem.organizationId))),
  );
}

const ReadSchema = Schema.Struct({
  userId: Schema.String,
  workspaceId: Schema.UndefinedOr(Schema.String),
  managerId: Schema.UndefinedOr(Schema.String),
  id: Schema.UndefinedOr(Schema.String),
});

function itemsRead({ userId, workspaceId, managerId, id }: typeof ReadSchema.Type) {
  return and(
    shortlistItemReadableBy(userId),
    workspaceId === undefined ? undefined : eq(shortlistItem.organizationId, workspaceId),
    id === undefined ? undefined : eq(shortlistItem.id, id),
    managerId === undefined
      ? undefined
      : tagged(
          and(
            eq(shortlistItemManager.managerAgentId, managerId),
            tagSeenBy(userId, shortlistItem.organizationId),
          ),
        ),
  );
}

const findItems = findRows({
  Request: ReadSchema,
  execute: (read) =>
    Database.use((db) =>
      db
        .select({
          id: shortlistItem.id,
          workspaceId: shortlistItem.organizationId,
          title: shortlistItem.title,
          note: shortlistItem.note,
          state: shortlistItem.state,
          position: shortlistItem.position,
          createdAt: shortlistItem.createdAt,
          updatedAt: shortlistItem.updatedAt,
        })
        .from(shortlistItem)
        .where(itemsRead(read))
        .orderBy(asc(shortlistItem.createdAt), asc(shortlistItem.id)),
    ),
});

const findTags = findRows({
  Request: ReadSchema,
  execute: (read) =>
    Database.use((db) =>
      db
        .select({
          itemId: shortlistItemManager.shortlistItemId,
          managerId: shortlistItemManager.managerAgentId,
        })
        .from(shortlistItemManager)
        .innerJoin(shortlistItem, eq(shortlistItem.id, shortlistItemManager.shortlistItemId))
        .where(and(itemsRead(read), tagSeenBy(read.userId, shortlistItem.organizationId)))
        .orderBy(asc(shortlistItemManager.managerAgentId)),
    ),
});

const findLinks = findRows({
  Request: ReadSchema,
  decode: { subject: SubjectColumnsSchema },
  execute: (read) =>
    Database.use((db) =>
      db
        .select({
          id: shortlistItemLink.id,
          itemId: shortlistItemLink.shortlistItemId,
          subject: {
            kind: shortlistItemLink.subjectKind,
            taskId: shortlistItemLink.taskId,
            agentId: shortlistItemLink.agentId,
            repository: shortlistItemLink.repository,
            number: shortlistItemLink.pullRequestNumber,
            messageId: shortlistItemLink.inboxMessageId,
          },
        })
        .from(shortlistItemLink)
        .innerJoin(shortlistItem, eq(shortlistItem.id, shortlistItemLink.shortlistItemId))
        .where(and(itemsRead(read), linkSeenBy(read.userId, shortlistItem.organizationId)))
        .orderBy(sql`${shortlistItemLink.position} collate "C"`, asc(shortlistItemLink.id)),
    ),
});

function readItems(read: typeof ReadSchema.Type): ShortlistEffect<readonly ShortlistItem[]> {
  return Effect.gen(function* () {
    const items = yield* findItems(read);
    const tags = Arr.groupBy(yield* findTags(read), ({ itemId }) => itemId);
    const links = Arr.groupBy(yield* findLinks(read), ({ itemId }) => itemId);

    return items.map((item) => ({
      ...item,
      managerIds: (tags[item.id] ?? []).map(({ managerId }) => managerId),
      links: (links[item.id] ?? []).map(({ id, subject }) => ({ id, subject })),
    }));
  });
}

export function listShortlist(
  { userId }: MemberDatabase,
  workspaceId: string,
  managerId?: string,
): ShortlistEffect<readonly ShortlistItem[]> {
  return readItems({ userId, workspaceId, managerId, id: undefined });
}

export function readShortlistItem(
  { userId }: MemberDatabase,
  id: string,
): ShortlistEffect<Option.Option<ShortlistItem>> {
  return Effect.map(
    readItems({ userId, id, workspaceId: undefined, managerId: undefined }),
    ([item]) => Option.fromUndefinedOr(item),
  );
}

type Seen = ReturnType<typeof managersSeenBy | typeof tasksSeenBy | typeof threadsSeenBy>;

function everySeen(
  ids: readonly string[],
  seen: (among: string[]) => Seen,
): ShortlistEffect<void, ShortlistSubjectUnreached> {
  const among = [...new Set(ids)];

  if (among.length === 0) return Effect.void;

  return Effect.gen(function* () {
    const rows = yield* Database.use((db) =>
      db.select({ id: sql<string>`id` }).from(seen(among).as("seen")),
    );

    if (rows.length !== among.length) return yield* new ShortlistSubjectUnreached();
  });
}

function subjectsSeen(
  userId: string,
  workspaceId: string,
  { managerIds = [], links = [] }: ShortlistItemChanges,
): ShortlistEffect<void, ShortlistSubjectUnreached> {
  const idsOf = (key: "taskId" | "agentId" | "inboxMessageId") =>
    links.map((link) => subjectColumns(link)[key]).filter((id) => id !== null);

  return Effect.gen(function* () {
    yield* everySeen(managerIds, (ids) =>
      managersSeenBy(userId, workspaceId, inArray(agentTable.id, ids)),
    );
    yield* everySeen(idsOf("taskId"), (ids) =>
      tasksSeenBy(userId, workspaceId, inArray(task.id, ids)),
    );
    yield* everySeen(idsOf("agentId"), (ids) =>
      agentsSeenBy(userId, workspaceId, inArray(agentTable.id, ids)),
    );
    yield* everySeen(idsOf("inboxMessageId"), (ids) =>
      threadsSeenBy(userId, workspaceId, inArray(inboxMessage.id, ids)),
    );
  });
}

function writeSubjects(
  userId: string,
  workspaceId: string,
  itemId: string,
  changes: ShortlistItemChanges,
): ShortlistEffect<void, ShortlistSubjectUnreached> {
  const { managerIds, links } = changes;

  return Effect.gen(function* () {
    yield* subjectsSeen(userId, workspaceId, changes);

    if (managerIds !== undefined) {
      yield* Database.use((db) =>
        db
          .delete(shortlistItemManager)
          .where(
            and(
              eq(shortlistItemManager.shortlistItemId, itemId),
              notInArray(shortlistItemManager.managerAgentId, [...managerIds]),
              tagSeenBy(userId, workspaceId),
            ),
          ),
      );
    }

    if (managerIds !== undefined && managerIds.length > 0) {
      yield* Database.use((db) =>
        db
          .insert(shortlistItemManager)
          .values(managerIds.map((managerAgentId) => ({ shortlistItemId: itemId, managerAgentId })))
          .onConflictDoNothing(),
      );
    }

    if (links !== undefined) {
      yield* Database.use((db) =>
        db
          .delete(shortlistItemLink)
          .where(
            and(eq(shortlistItemLink.shortlistItemId, itemId), linkSeenBy(userId, workspaceId)),
          ),
      );
    }

    if (links !== undefined && links.length > 0) {
      const positions = pinPositionsInOrder(links.length);
      yield* Database.use((db) =>
        db
          .insert(shortlistItemLink)
          .values(
            links.map((link, at) => ({
              shortlistItemId: itemId,
              subjectKind: link.kind,
              position: positions[at],
              ...subjectColumns(link),
            })),
          )
          .onConflictDoNothing(),
      );
    }
  });
}

export function createShortlistItem(
  db: MemberDatabase,
  item: NewShortlistItem,
): ShortlistEffect<Option.Option<ShortlistItemWritten>, ShortlistSubjectUnreached> {
  return inTransaction(
    Effect.gen(function* () {
      if (!(yield* reachesWorkspace(db, item.workspaceId))) return Option.none();
      const now = yield* DateTime.nowAsDate;
      const { byAgentId } = item;
      const byUserId = byAgentId === undefined ? db.userId : null;

      const [written] = yield* Database.use((client) =>
        client
          .insert(shortlistItem)
          .values({
            organizationId: item.workspaceId,
            title: item.title,
            note: item.note,
            state: item.state,
            position: item.position,
            createdByUserId: byUserId,
            createdByAgentId: byAgentId,
            updatedByUserId: byUserId,
            updatedByAgentId: byAgentId,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: shortlistItem.id, txid: CURRENT_TXID }),
      );

      if (written === undefined) return Option.none();
      yield* writeSubjects(db.userId, item.workspaceId, written.id, item);

      return Option.some(written);
    }),
  );
}

export function updateShortlistItem(
  db: MemberDatabase,
  id: string,
  changes: ShortlistItemChanges,
): ShortlistEffect<Option.Option<ShortlistItemWritten>, ShortlistSubjectUnreached> {
  return inTransaction(
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;

      const [written] = yield* Database.use((client) =>
        client
          .update(shortlistItem)
          .set({
            title: changes.title,
            note: changes.note,
            state: changes.state,
            position: changes.position,
            updatedByUserId: changes.byAgentId === undefined ? db.userId : null,
            updatedByAgentId: changes.byAgentId ?? null,
            updatedAt: now,
          })
          .where(and(eq(shortlistItem.id, id), shortlistItemReadableBy(db.userId)))
          .returning({
            id: shortlistItem.id,
            workspaceId: shortlistItem.organizationId,
            txid: CURRENT_TXID,
          }),
      );

      if (written === undefined) return Option.none();
      yield* writeSubjects(db.userId, written.workspaceId, id, changes);

      return Option.some({ id, txid: written.txid });
    }),
  );
}

export function removeShortlistItem(
  { userId }: MemberDatabase,
  id: string,
): ShortlistEffect<string | undefined> {
  return Effect.map(
    Database.use((db) =>
      db
        .delete(shortlistItem)
        .where(and(eq(shortlistItem.id, id), shortlistItemReadableBy(userId)))
        .returning(TXID_RETURNING),
    ),
    ([removed]) => removed?.txid,
  );
}
