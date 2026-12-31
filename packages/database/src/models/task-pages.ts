import { randomUUID } from "node:crypto";
import {
  PAGE_OWNER,
  PAGE_SHOWER,
  type PageLine,
  type PageOwner,
  type PageShower,
  type PageVersion,
  type PageWrite,
  pageShowerSchema,
  pageWriteSchema,
} from "@repo/features/page-wire";
import {
  and,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  notExists,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { findRow, findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { descriptionCommentThread } from "../schemas/attachment.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { slackChatMessage } from "../schemas/slack-installation.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import type { TaskStoreEffect } from "./task-store.js";
import {
  pageReadableBy,
  pageRevisableIn,
  reachableAgentRow,
  reachableTask,
} from "./workspace-store.js";

export const PAGE_VERSION_RETENTION = {
  KEEP_SUPERSEDED: Duration.days(30),
  SLACK_POST_WITHIN: Duration.hours(1),
  PER_BATCH: 200,
} as const;

const OwnerSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(PAGE_OWNER.TASK), taskId: Schema.String }),
  Schema.Struct({ kind: Schema.Literal(PAGE_OWNER.AGENT), agentId: Schema.String }),
]);

const OwnerKeySchema = Schema.Struct({ userId: Schema.String, owner: OwnerSchema });

const PAGE_LINE_ROW_DECODERS = {
  shownBy: Schema.NullOr(pageShowerSchema),
};

const PAGE_LINE_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.at,
  shownBy: taskPageVersion.shownBy,
};

function ownedBy(owner: PageOwner): SQL {
  if (owner.kind === PAGE_OWNER.TASK) return eq(taskPageVersion.taskId, owner.taskId);

  return (
    and(isNull(taskPageVersion.taskId), eq(taskPageVersion.agentId, owner.agentId)) ?? sql`false`
  );
}

const HOME_LOCK = {
  NONE: "none",
  HELD: "held",
} as const;

type HomeLock = (typeof HOME_LOCK)[keyof typeof HOME_LOCK];

const lockTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, workspaceId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, workspaceId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

const findTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, workspaceId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, workspaceId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId)),
    ),
});

const lockAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ workspaceId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ workspaceId: agentTable.organizationId })
        .from(agentTable)
        .where(reachableAgentRow(userId, agentId))
        .for("key share"),
    ),
});

const findAgentWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ workspaceId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ workspaceId: agentTable.organizationId })
        .from(agentTable)
        .where(reachableAgentRow(userId, agentId)),
    ),
});

const findNewestVersion = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, pageId: Schema.String }),
  Result: Schema.Struct({ version: Schema.Number }),
  execute: ({ userId, pageId }) =>
    Database.use((db) =>
      db
        .select({ version: taskPageVersion.version })
        .from(taskPageVersion)
        .where(and(eq(taskPageVersion.pageId, pageId), pageReadableBy(userId)))
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

const findRevisable = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    pageId: Schema.String,
  }),
  Result: Schema.Struct({
    version: Schema.Number,
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, workspaceId, pageId }) =>
    Database.use((db) =>
      db
        .select({
          version: taskPageVersion.version,
          taskId: taskPageVersion.taskId,
          agentId: taskPageVersion.agentId,
        })
        .from(taskPageVersion)
        .where(and(eq(taskPageVersion.pageId, pageId), pageRevisableIn(userId, workspaceId)))
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

const insertVersion = findRow({
  Request: Schema.Struct({
    workspaceId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
    pageId: Schema.String,
    version: Schema.Number,
    title: Schema.String,
    html: Schema.String,
    shownBy: pageShowerSchema,
    at: Schema.Date,
  }),
  decode: PAGE_LINE_ROW_DECODERS,
  execute: (row) =>
    Database.use((db) => db.insert(taskPageVersion).values(row).returning(PAGE_LINE_COLUMNS)),
});

const findVersion = findRowOption({
  Request: Schema.Struct({
    ...OwnerKeySchema.fields,
    pageId: Schema.String,
    version: Schema.Number,
  }),
  decode: PAGE_LINE_ROW_DECODERS,
  execute: ({ userId, owner, pageId, version }) =>
    Database.use((db) =>
      db
        .select({ ...PAGE_LINE_COLUMNS, html: taskPageVersion.html })
        .from(taskPageVersion)
        .where(
          and(
            ownedBy(owner),
            pageReadableBy(userId),
            eq(taskPageVersion.pageId, pageId),
            eq(taskPageVersion.version, version),
          ),
        )
        .limit(1),
    ),
});

const findPageById = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    pageId: Schema.String,
    version: Schema.NullOr(Schema.Number),
  }),
  decode: PAGE_LINE_ROW_DECODERS,
  execute: ({ userId, pageId, version }) =>
    Database.use((db) =>
      db
        .select({
          ...PAGE_LINE_COLUMNS,
          html: taskPageVersion.html,
          workspaceId: taskPageVersion.workspaceId,
          taskId: taskPageVersion.taskId,
          agentId: taskPageVersion.agentId,
        })
        .from(taskPageVersion)
        .where(
          and(
            eq(taskPageVersion.pageId, pageId),
            pageReadableBy(userId),
            version === null ? undefined : eq(taskPageVersion.version, version),
          ),
        )
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

function lineOf(row: RowOf<typeof insertVersion>): PageLine {
  return {
    id: row.pageId,
    title: row.title,
    version: row.version,
    at: row.at.getTime(),
    ...(row.shownBy === null ? undefined : { shownBy: row.shownBy }),
  };
}

function agentOf(shownBy: PageShower): string | null {
  return shownBy.kind === PAGE_SHOWER.AGENT ? shownBy.agentId : null;
}

function homeOf(columns: {
  readonly taskId: string | null;
  readonly agentId: string | null;
}): PageOwner | null {
  if (columns.taskId !== null) return { kind: PAGE_OWNER.TASK, taskId: columns.taskId };

  return columns.agentId === null ? null : { kind: PAGE_OWNER.AGENT, agentId: columns.agentId };
}

function columnsOf(home: PageOwner | null, shownBy: PageShower) {
  if (home === null) return { taskId: null, agentId: null };

  return home.kind === PAGE_OWNER.TASK
    ? { taskId: home.taskId, agentId: agentOf(shownBy) }
    : { taskId: null, agentId: home.agentId };
}

function homeWorkspace(userId: string, home: PageOwner, lock: HomeLock) {
  if (home.kind === PAGE_OWNER.AGENT) {
    const read = lock === HOME_LOCK.HELD ? lockAgent : findAgentWorkspace;

    return Effect.map(
      read({ userId, agentId: home.agentId }),
      Option.map((found) => found.workspaceId),
    );
  }

  const read = lock === HOME_LOCK.HELD ? lockTask : findTask;

  return Effect.map(
    read({ userId, taskId: home.taskId }),
    Option.map((found) => found.workspaceId),
  );
}

interface NextVersion {
  readonly version: number;
  readonly home: PageOwner | null;
}

function nextVersionOf(userId: string, workspaceId: string, pageId: string) {
  return Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    yield* client`select pg_advisory_xact_lock(hashtextextended(${pageId}, 0))`;
    const newest = yield* findRevisable({ userId, workspaceId, pageId });

    if (Option.isNone(newest)) return Option.none<NextVersion>();
    const home = homeOf(newest.value);

    if (home !== null && Option.isNone(yield* homeWorkspace(userId, home, HOME_LOCK.HELD))) {
      return Option.none<NextVersion>();
    }

    return Option.some<NextVersion>({ version: newest.value.version + 1, home });
  });
}

interface WrittenPage extends PageLine {
  readonly home: PageOwner | null;
}

export function writePage(
  userId: string,
  home: PageOwner,
  write: PageWrite,
  shownBy: PageShower,
): TaskStoreEffect<Option.Option<WrittenPage>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const admitted = yield* Schema.decodeUnknownEffect(pageWriteSchema)(write);
        const lock = admitted.pageId === undefined ? HOME_LOCK.HELD : HOME_LOCK.NONE;
        const workspace = yield* homeWorkspace(userId, home, lock);

        if (Option.isNone(workspace)) return Option.none<WrittenPage>();
        const workspaceId = workspace.value;
        const pageId = admitted.pageId ?? randomUUID();

        const next =
          admitted.pageId === undefined
            ? Option.some<NextVersion>({ version: 1, home })
            : yield* nextVersionOf(userId, workspaceId, pageId);

        if (Option.isNone(next)) return Option.none<WrittenPage>();
        const at = yield* DateTime.nowAsDate;

        const row = yield* insertVersion({
          workspaceId,
          ...columnsOf(next.value.home, shownBy),
          pageId,
          version: next.value.version,
          title: admitted.title,
          html: admitted.html,
          shownBy,
          at,
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

        return Option.some({ ...lineOf(row), home: next.value.home });
      }),
    ),
  );
}

export function readPageVersion(
  db: MemberDatabase,
  owner: PageOwner,
  pageId: string,
  version: number,
): TaskStoreEffect<Option.Option<PageVersion>> {
  return Effect.map(
    findVersion({ userId: db.userId, owner, pageId, version }),
    Option.map((row) => ({ ...lineOf(row), html: row.html })),
  );
}

export interface FoundPage {
  readonly workspaceId: string;
  readonly taskId: string | null;
  readonly home: PageOwner | null;
  readonly page: PageVersion;
  readonly newestVersion: number;
}

export function readPageById(
  db: MemberDatabase,
  pageId: string,
  version: number | undefined,
): TaskStoreEffect<Option.Option<FoundPage>> {
  return Effect.gen(function* () {
    const found = yield* findPageById({ userId: db.userId, pageId, version: version ?? null });

    if (Option.isNone(found)) return Option.none();
    const { workspaceId, taskId, agentId, html, ...line } = found.value;
    const newest = yield* findNewestVersion({ userId: db.userId, pageId });

    return Option.some({
      workspaceId,
      taskId,
      home: homeOf({ taskId, agentId }),
      page: { ...lineOf(line), html },
      newestVersion: Option.match(newest, {
        onNone: () => line.version,
        onSome: (row) => row.version,
      }),
    });
  });
}

const deletePrunableVersions = SqlSchema.findAll({
  Request: Schema.Struct({ supersededBefore: Schema.Date, most: Schema.Int }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ supersededBefore, most }) =>
    Database.use((db) => {
      const old = alias(taskPageVersion, "old");
      const newer = alias(taskPageVersion, "newer");

      const supersededBy = (moment: SQL) =>
        db
          .select({ id: newer.id })
          .from(newer)
          .where(
            and(eq(newer.pageId, old.pageId), gt(newer.version, old.version), lt(newer.at, moment)),
          );

      const commentedOn = db
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(
          and(
            eq(descriptionCommentThread.pageId, old.pageId),
            eq(descriptionCommentThread.pageVersion, old.version),
          ),
        );

      const offeredInAsk = db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .crossJoinLateral(
          sql`jsonb_path_query(${inboxMessage.ask}, '$.options[*].media[*]') as media`,
        )
        .where(
          sql`media ->> 'pageId' = ${old.pageId}::text and (media ->> 'version')::int = ${old.version}`,
        );

      const slackPostWindow = sql`${Duration.toSeconds(PAGE_VERSION_RETENTION.SLACK_POST_WITHIN)} * interval '1 second'`;

      const linkedInSlack = db
        .select({ chatId: slackChatMessage.chatId })
        .from(slackChatMessage)
        .innerJoin(
          inboxMessage,
          and(
            eq(inboxMessage.agentId, slackChatMessage.agentId),
            eq(inboxMessage.chatId, slackChatMessage.chatId),
          ),
        )
        .where(
          and(
            sql`${inboxMessage.text} like '%' || ${old.pageId}::text || '%'`,
            gte(slackChatMessage.createdAt, old.at),
            notExists(supersededBy(sql`${slackChatMessage.createdAt} - ${slackPostWindow}`)),
          ),
        );

      const prunable = db
        .select({ id: old.id })
        .from(old)
        .where(
          and(
            exists(supersededBy(sql`${supersededBefore.toISOString()}::timestamptz`)),
            notExists(commentedOn),
            notExists(offeredInAsk),
            notExists(linkedInSlack),
          ),
        )
        .limit(most);

      return db
        .delete(taskPageVersion)
        .where(inArray(taskPageVersion.id, prunable))
        .returning({ id: taskPageVersion.id });
    }),
});

export function prunePageVersions(now: Date): TaskStoreEffect<number> {
  return Effect.map(
    deletePrunableVersions({
      supersededBefore: new Date(
        now.getTime() - Duration.toMillis(PAGE_VERSION_RETENTION.KEEP_SUPERSEDED),
      ),
      most: PAGE_VERSION_RETENTION.PER_BATCH,
    }),
    (rows) => rows.length,
  );
}
