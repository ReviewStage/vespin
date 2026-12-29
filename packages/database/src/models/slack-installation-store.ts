import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { SLACK_UNSENT, type SlackUnsent } from "@repo/features/manager-chat-live";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { INTEGRATION_ROW_STATUS } from "../integration-vocabulary.js";
import { member, user } from "../schemas/auth.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { integrationConnection } from "../schemas/integration.js";
import { accountPreference } from "../schemas/preferences.js";
import {
  slackAgentThread,
  slackChatMessage,
  slackHeardMessage,
  slackInstallation,
  slackMember,
} from "../schemas/slack-installation.js";
import { SLACK_THREAD_ORIGIN, type SlackThreadOrigin } from "../storage-vocabulary.js";
import {
  type KeyRing,
  openSlackBotToken as openSealedBotToken,
  openSlackMemberToken as openSealedMemberToken,
  sealSlackBotToken,
  sealSlackMemberToken,
} from "./provider-key-seal.js";
import type { TaskStoreEffect } from "./task-store.js";

function txidOf(rows: readonly { readonly txid: string }[]): Option.Option<string> {
  return Option.map(Option.fromNullishOr(rows[0]), (row) => row.txid);
}

export interface SlackInstallationToLink {
  readonly organizationId: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly teamUrl: string;
  readonly userId: string;
}

export type SlackInstallation = RowOf<typeof findInstallation>;

const SlackBotFieldsSchema = Schema.Struct({
  botUserId: Schema.String,
  botId: Schema.String,
  appId: Schema.String,
  scopes: Schema.Array(Schema.String),
  enterpriseId: Schema.NullOr(Schema.String),
  isEnterpriseInstall: Schema.Boolean,
});

export interface SlackBotToSave extends Schema.Schema.Type<typeof SlackBotFieldsSchema> {
  readonly organizationId: string;
  readonly teamId: string;
  readonly token: Redacted.Redacted<string>;
}

export interface SlackBot extends Schema.Schema.Type<typeof SlackBotFieldsSchema> {
  readonly teamId: string;
  readonly token: Redacted.Redacted<string>;
}

const SLACK_BOT_ROW_DECODERS = {
  scopes: Schema.Array(Schema.String),
};

export type SlackMemberLookup = RowOf<typeof findMember>;

const upsertNotifications = SqlSchema.findOne({
  Request: Schema.Struct({ userId: Schema.String, on: Schema.Boolean }),
  Result: TxidRowSchema,
  execute: ({ userId, on }) =>
    Database.use((db) =>
      db
        .insert(accountPreference)
        .values({ userId, slackNotifications: on })
        .onConflictDoUpdate({
          target: accountPreference.userId,
          set: { slackNotifications: on },
        })
        .returning(TXID_RETURNING),
    ),
});

const deleteOtherTeam = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, teamId: Schema.String }),
  execute: ({ organizationId, teamId }) =>
    Database.use((db) =>
      db
        .delete(slackInstallation)
        .where(
          and(
            eq(slackInstallation.organizationId, organizationId),
            ne(slackInstallation.teamId, teamId),
          ),
        ),
    ),
});

const upsertInstallation = SqlSchema.findOne({
  Request: Schema.Struct({
    organizationId: Schema.String,
    teamId: Schema.String,
    teamName: Schema.String,
    teamUrl: Schema.String,
    userId: Schema.String,
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackInstallation)
        .values({
          organizationId: row.organizationId,
          teamId: row.teamId,
          teamName: row.teamName,
          teamUrl: row.teamUrl,
          linkedByUserId: row.userId,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .onConflictDoUpdate({
          target: slackInstallation.organizationId,
          set: {
            teamName: sql`excluded.team_name`,
            teamUrl: sql`excluded.team_url`,
            linkedByUserId: sql`excluded.linked_by_user_id`,
            createdAt: sql`excluded.created_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const INSTALLATION_COLUMNS = {
  teamId: slackInstallation.teamId,
  teamName: slackInstallation.teamName,
};

const findInstallation = findRowOption({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(INSTALLATION_COLUMNS)
        .from(slackInstallation)
        .where(eq(slackInstallation.organizationId, organizationId)),
    ),
});

const findReachedInstallation = findRowOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, workspaceId: Schema.String }),
  execute: ({ db, workspaceId }) =>
    db.selectSlackInstallations(
      INSTALLATION_COLUMNS,
      eq(slackInstallation.organizationId, workspaceId),
    ),
});

const deleteInstallation = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, workspaceId: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ db, workspaceId }) =>
    db
      .deleteSlackInstallations(eq(slackInstallation.organizationId, workspaceId))
      .returning(TXID_RETURNING),
});

const deleteTeamInstallations = SqlSchema.findAll({
  Request: Schema.Struct({ teamId: Schema.String, appId: Schema.String, before: Schema.Date }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ teamId, appId, before }) =>
    Database.use((db) =>
      db
        .delete(slackInstallation)
        .where(
          and(
            eq(slackInstallation.teamId, teamId),
            eq(slackInstallation.appId, appId),
            lte(slackInstallation.createdAt, before),
          ),
        )
        .returning({ organizationId: slackInstallation.organizationId }),
    ),
});

const writeBotToken = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    teamId: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
    sealedToken: Schema.String,
    ...SlackBotFieldsSchema.fields,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackInstallation)
        .set({
          botKeyVersion: row.keyVersion,
          botSealedDataKey: row.sealedDataKey,
          botSealedToken: row.sealedToken,
          botUserId: row.botUserId,
          botScopes: [...row.scopes],
          botId: row.botId,
          appId: row.appId,
          enterpriseId: row.enterpriseId,
          isEnterpriseInstall: row.isEnterpriseInstall,
          updatedAt: row.now,
        })
        .where(
          and(
            eq(slackInstallation.organizationId, row.organizationId),
            eq(slackInstallation.teamId, row.teamId),
          ),
        )
        .returning({ organizationId: slackInstallation.organizationId }),
    ),
});

const findBot = findRowOption({
  Request: Schema.String,
  decode: SLACK_BOT_ROW_DECODERS,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          teamId: slackInstallation.teamId,
          keyVersion: sql<number>`${slackInstallation.botKeyVersion}`,
          sealedDataKey: sql<string>`${slackInstallation.botSealedDataKey}`,
          sealedToken: sql<string>`${slackInstallation.botSealedToken}`,
          botUserId: sql<string>`${slackInstallation.botUserId}`,
          scopes: sql<string[]>`${slackInstallation.botScopes}`,
          botId: sql<string>`${slackInstallation.botId}`,
          appId: sql<string>`${slackInstallation.appId}`,
          enterpriseId: slackInstallation.enterpriseId,
          isEnterpriseInstall: slackInstallation.isEnterpriseInstall,
        })
        .from(slackInstallation)
        .where(
          and(
            eq(slackInstallation.organizationId, organizationId),
            isNotNull(slackInstallation.botSealedToken),
          ),
        ),
    ),
});

const findMember = findRowOption({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ slackUserId: slackMember.slackUserId, lookedUpAt: slackMember.lookedUpAt })
        .from(slackMember)
        .where(and(eq(slackMember.organizationId, organizationId), eq(slackMember.userId, userId))),
    ),
});

const findMemberBySlackId = SqlSchema.findOneOption({
  Request: Schema.Struct({
    organizationId: Schema.String,
    teamId: Schema.String,
    slackUserId: Schema.String,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, teamId, slackUserId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackMember.userId })
        .from(slackMember)
        .innerJoin(
          slackInstallation,
          eq(slackInstallation.organizationId, slackMember.organizationId),
        )
        .innerJoin(
          member,
          and(
            eq(member.organizationId, slackMember.organizationId),
            eq(member.userId, slackMember.userId),
          ),
        )
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackInstallation.teamId, teamId),
            eq(slackMember.slackUserId, slackUserId),
          ),
        )
        .limit(1),
    ),
});

const findTeamWorkspaces = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (teamId) =>
    Database.use((db) =>
      db
        .select({ organizationId: slackInstallation.organizationId })
        .from(slackInstallation)
        .where(eq(slackInstallation.teamId, teamId))
        .orderBy(asc(slackInstallation.createdAt), asc(slackInstallation.organizationId)),
    ),
});

const findMemberByEmail = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, email: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, email }) =>
    Database.use((db) =>
      db
        .select({ userId: member.userId })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(sql`lower(${user.email})`, email.toLowerCase()),
          ),
        )
        .limit(1),
    ),
});

const MemberConnectionSchema = Schema.Struct({
  userId: Schema.String,
  connectSubject: Schema.String,
});

const findUnresolvedConnections = SqlSchema.findAll({
  Request: Schema.String,
  Result: MemberConnectionSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ userId: member.userId, connectSubject: integrationConnection.connectSubject })
        .from(member)
        .innerJoin(
          integrationConnection,
          and(
            eq(integrationConnection.organizationId, member.organizationId),
            eq(integrationConnection.userId, member.userId),
            eq(integrationConnection.provider, INTEGRATION_PROVIDER.SLACK),
            eq(integrationConnection.status, INTEGRATION_ROW_STATUS.CONNECTED),
          ),
        )
        .leftJoin(
          slackMember,
          and(
            eq(slackMember.organizationId, member.organizationId),
            eq(slackMember.userId, member.userId),
          ),
        )
        .where(and(eq(member.organizationId, organizationId), isNull(slackMember.slackUserId)))
        .orderBy(asc(member.userId), asc(integrationConnection.connectionName)),
    ),
});

const SlackThreadSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  threadTs: Schema.String,
});

export type SlackThread = typeof SlackThreadSchema.Type;

export type SlackAgentThread = SlackThread & {
  readonly agentId: string;
  readonly userId: string;
};

export type NewSlackAgentThread = SlackAgentThread & {
  readonly origin: SlackThreadOrigin;
  readonly postedTurnId?: string;
};

const NOT_YET_ACTIVE = sql`'-infinity'::timestamptz`;

const insertAgentThread = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    channelId: Schema.String,
    threadTs: Schema.String,
    agentId: Schema.String,
    userId: Schema.String,
    postedTurnId: Schema.NullOr(Schema.String),
    origin: Schema.Literals(Object.values(SLACK_THREAD_ORIGIN)),
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackAgentThread)
        .values({
          organizationId: row.organizationId,
          channelId: row.channelId,
          threadTs: row.threadTs,
          agentId: row.agentId,
          userId: row.userId,
          postedTurnId: row.postedTurnId,
          origin: row.origin,
          createdAt: row.now,
          activeAt: row.origin === SLACK_THREAD_ORIGIN.AGENT_POST ? NOT_YET_ACTIVE : row.now,
        })
        .onConflictDoNothing(),
    ),
});

const updateAgentThread = SqlSchema.void({
  Request: Schema.Struct({
    ...SlackThreadSchema.fields,
    fromAgentId: Schema.String,
    agentId: Schema.String,
    userId: Schema.String,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackAgentThread)
        .set({
          agentId: row.agentId,
          userId: row.userId,
          postedTurnId: null,
          activeAt: row.now,
          chatRoot: null,
          chatRootAt: null,
        })
        .where(
          and(
            eq(slackAgentThread.organizationId, row.organizationId),
            eq(slackAgentThread.channelId, row.channelId),
            eq(slackAgentThread.threadTs, row.threadTs),
            eq(slackAgentThread.agentId, row.fromAgentId),
          ),
        ),
    ),
});

const HeldThreadSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  origin: Schema.Literals(Object.values(SLACK_THREAD_ORIGIN)),
});

const findAgentThread = SqlSchema.findOneOption({
  Request: SlackThreadSchema,
  Result: HeldThreadSchema,
  execute: ({ organizationId, channelId, threadTs }) =>
    Database.use((db) =>
      db
        .select({
          agentId: slackAgentThread.agentId,
          userId: slackAgentThread.userId,
          origin: slackAgentThread.origin,
        })
        .from(slackAgentThread)
        .where(
          and(
            eq(slackAgentThread.organizationId, organizationId),
            eq(slackAgentThread.channelId, channelId),
            eq(slackAgentThread.threadTs, threadTs),
          ),
        ),
    ),
});

const touchAgentThread = SqlSchema.void({
  Request: Schema.Struct({ ...SlackThreadSchema.fields, now: Schema.Date }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackAgentThread)
        .set({ activeAt: row.now })
        .where(
          and(
            eq(slackAgentThread.organizationId, row.organizationId),
            eq(slackAgentThread.channelId, row.channelId),
            eq(slackAgentThread.threadTs, row.threadTs),
          ),
        ),
    ),
});

const postedThread = alias(slackAgentThread, "posted_thread");

const claimThreadTurn = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...SlackThreadSchema.fields,
    agentId: Schema.String,
    turnId: Schema.String,
  }),
  Result: SlackThreadSchema,
  execute: ({ turnId, ...row }) =>
    Database.use((db) =>
      db
        .update(slackAgentThread)
        .set({ postedTurnId: turnId })
        .where(
          and(
            threadOfAgent(row),
            sql`not exists (${db
              .select({ posted: sql`1` })
              .from(postedThread)
              .where(
                and(eq(postedThread.agentId, row.agentId), eq(postedThread.postedTurnId, turnId)),
              )})`,
          ),
        )
        .returning({
          organizationId: slackAgentThread.organizationId,
          channelId: slackAgentThread.channelId,
          threadTs: slackAgentThread.threadTs,
        }),
    ),
});

const findCurrentThread = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: SlackThreadSchema,
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackAgentThread.organizationId,
          channelId: slackAgentThread.channelId,
          threadTs: slackAgentThread.threadTs,
        })
        .from(slackAgentThread)
        .where(
          and(
            eq(slackAgentThread.agentId, agentId),
            sql`${slackAgentThread.activeAt} > ${NOT_YET_ACTIVE}`,
          ),
        )
        .orderBy(desc(slackAgentThread.activeAt), desc(slackAgentThread.threadTs))
        .limit(1),
    ),
});

const findHeldThread = SqlSchema.findOneOption({
  Request: Schema.Struct({
    agentId: Schema.String,
    channelId: Schema.String,
    threadTs: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ threadTs: Schema.String }),
  execute: ({ agentId, channelId, threadTs }) =>
    Database.use((db) =>
      db
        .select({ threadTs: slackAgentThread.threadTs })
        .from(slackAgentThread)
        .where(
          and(
            eq(slackAgentThread.agentId, agentId),
            eq(slackAgentThread.channelId, channelId),
            threadTs === null ? undefined : eq(slackAgentThread.threadTs, threadTs),
            sql`${slackAgentThread.activeAt} > ${NOT_YET_ACTIVE}`,
          ),
        )
        .limit(1),
    ),
});

const CHAT_ROOT_GRACE_MS = 10 * 60 * 1000;

const ThreadOfAgentSchema = Schema.Struct({ ...SlackThreadSchema.fields, agentId: Schema.String });

const ChatRootSchema = Schema.Struct({ chatRoot: Schema.String });

function threadOfAgent(row: typeof ThreadOfAgentSchema.Type) {
  return and(
    eq(slackAgentThread.organizationId, row.organizationId),
    eq(slackAgentThread.channelId, row.channelId),
    eq(slackAgentThread.threadTs, row.threadTs),
    eq(slackAgentThread.agentId, row.agentId),
  );
}

const chatRootStands = sql`exists (select 1 from ${inboxMessage} where ${inboxMessage.agentId} = ${slackAgentThread.agentId} and ${inboxMessage.chatId} = ${slackAgentThread.chatRoot})`;

const findChatRoot = SqlSchema.findOneOption({
  Request: ThreadOfAgentSchema,
  Result: ChatRootSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .select({ chatRoot: sql<string>`${slackAgentThread.chatRoot}` })
        .from(slackAgentThread)
        .where(and(threadOfAgent(row), isNotNull(slackAgentThread.chatRoot))),
    ),
});

const findThreadOfChatRoot = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, root: Schema.String }),
  Result: SlackThreadSchema,
  execute: ({ agentId, root }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackAgentThread.organizationId,
          channelId: slackAgentThread.channelId,
          threadTs: slackAgentThread.threadTs,
        })
        .from(slackAgentThread)
        .where(and(eq(slackAgentThread.agentId, agentId), eq(slackAgentThread.chatRoot, root))),
    ),
});

const findThreadOfLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, lineId: Schema.String }),
  Result: SlackThreadSchema,
  execute: ({ agentId, lineId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackAgentThread.organizationId,
          channelId: slackAgentThread.channelId,
          threadTs: slackAgentThread.threadTs,
        })
        .from(inboxMessage)
        .innerJoin(
          slackAgentThread,
          and(
            eq(slackAgentThread.agentId, inboxMessage.agentId),
            sql`${slackAgentThread.chatRoot} = coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`,
          ),
        )
        .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.lineId, lineId)))
        .limit(1),
    ),
});

const ChatMessageKeySchema = Schema.Struct({ agentId: Schema.String, chatId: Schema.String });

const SlackPostSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  ts: Schema.String,
  direct: Schema.Boolean,
});

const PostedSlackPostSchema = Schema.Struct({
  ...SlackPostSchema.fields,
  asMember: Schema.Boolean,
  postedAt: Schema.Date,
});

export type SlackPost = typeof PostedSlackPostSchema.Type;

const insertChatMessage = SqlSchema.void({
  Request: Schema.Struct({
    ...ChatMessageKeySchema.fields,
    ...SlackPostSchema.fields,
    asMember: Schema.Boolean,
    now: Schema.Date,
  }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(slackChatMessage)
        .values({ ...row, createdAt: now })
        .onConflictDoNothing(),
    ),
});

const setChatMessageUnsent = SqlSchema.void({
  Request: Schema.Struct({
    ...ChatMessageKeySchema.fields,
    slackUnsent: Schema.Literals(Object.values(SLACK_UNSENT)),
  }),
  execute: ({ agentId, chatId, slackUnsent }) =>
    Database.use((db) =>
      db
        .update(inboxMessage)
        .set({ slackUnsent })
        .where(
          and(
            eq(inboxMessage.agentId, agentId),
            eq(inboxMessage.chatId, chatId),
            notExists(
              db
                .select({ chatId: slackChatMessage.chatId })
                .from(slackChatMessage)
                .where(
                  and(eq(slackChatMessage.agentId, agentId), eq(slackChatMessage.chatId, chatId)),
                ),
            ),
          ),
        ),
    ),
});

const findChatMessage = SqlSchema.findOneOption({
  Request: ChatMessageKeySchema,
  Result: PostedSlackPostSchema,
  execute: ({ agentId, chatId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackChatMessage.organizationId,
          channelId: slackChatMessage.channelId,
          ts: slackChatMessage.ts,
          direct: slackChatMessage.direct,
          asMember: slackChatMessage.asMember,
          postedAt: slackChatMessage.createdAt,
        })
        .from(slackChatMessage)
        .where(and(eq(slackChatMessage.agentId, agentId), eq(slackChatMessage.chatId, chatId))),
    ),
});

const SlackChatTargetSchema = Schema.Struct({
  agentId: Schema.String,
  chatId: Schema.String,
});

export type SlackChatTarget = typeof SlackChatTargetSchema.Type;

const SlackMessageAtSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  ts: Schema.String,
});

export type SlackMessagePlace = typeof SlackMessageAtSchema.Type;

const findChatMessagesAt = SqlSchema.findAll({
  Request: SlackMessageAtSchema,
  Result: SlackChatTargetSchema,
  execute: ({ organizationId, channelId, ts }) =>
    Database.use((db) =>
      db
        .select({
          agentId: slackChatMessage.agentId,
          chatId: slackChatMessage.chatId,
        })
        .from(slackChatMessage)
        .where(
          and(
            eq(slackChatMessage.organizationId, organizationId),
            eq(slackChatMessage.channelId, channelId),
            eq(slackChatMessage.ts, ts),
          ),
        ),
    ),
});

const findHeardOfChatMessage = SqlSchema.findOneOption({
  Request: ChatMessageKeySchema,
  Result: SlackMessageAtSchema,
  execute: ({ agentId, chatId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackHeardMessage.organizationId,
          channelId: slackHeardMessage.channelId,
          ts: slackHeardMessage.ts,
        })
        .from(slackHeardMessage)
        .where(and(eq(slackHeardMessage.agentId, agentId), eq(slackHeardMessage.chatId, chatId)))
        .limit(1),
    ),
});

const SlackHeardSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  chatId: Schema.NullOr(Schema.String),
});

export type SlackHeard = typeof SlackHeardSchema.Type;

const insertHeardMessage = SqlSchema.void({
  Request: Schema.Struct({
    ...SlackMessageAtSchema.fields,
    ...SlackHeardSchema.fields,
    now: Schema.Date,
  }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(slackHeardMessage)
        .values({ ...row, createdAt: now })
        .onConflictDoNothing(),
    ),
});

const findHeardMessages = SqlSchema.findAll({
  Request: SlackMessageAtSchema,
  Result: SlackHeardSchema,
  execute: ({ organizationId, channelId, ts }) =>
    Database.use((db) =>
      db
        .select({
          agentId: slackHeardMessage.agentId,
          userId: slackHeardMessage.userId,
          chatId: slackHeardMessage.chatId,
        })
        .from(slackHeardMessage)
        .where(
          and(
            eq(slackHeardMessage.organizationId, organizationId),
            eq(slackHeardMessage.channelId, channelId),
            eq(slackHeardMessage.ts, ts),
          ),
        ),
    ),
});

const findSharedBotThread = SqlSchema.findOneOption({
  Request: Schema.Struct({
    agentId: Schema.String,
    channelId: Schema.NullOr(Schema.String),
    ts: Schema.String,
  }),
  Result: SlackThreadSchema,
  execute: ({ agentId, channelId, ts }) =>
    Database.use((db) => {
      const chatIdAt = (kept: typeof slackChatMessage | typeof slackHeardMessage) =>
        db
          .select({ chatId: kept.chatId })
          .from(kept)
          .where(
            and(
              eq(kept.agentId, agentId),
              eq(kept.organizationId, slackAgentThread.organizationId),
              eq(kept.channelId, slackAgentThread.channelId),
              eq(kept.ts, ts),
            ),
          );

      const rootOfMessage = db
        .select({ root: sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})` })
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.agentId, agentId),
            or(
              inArray(inboxMessage.chatId, chatIdAt(slackChatMessage)),
              inArray(inboxMessage.chatId, chatIdAt(slackHeardMessage)),
            ),
          ),
        );

      return db
        .select({
          organizationId: slackAgentThread.organizationId,
          channelId: slackAgentThread.channelId,
          threadTs: slackAgentThread.threadTs,
        })
        .from(slackAgentThread)
        .where(
          and(
            eq(slackAgentThread.agentId, agentId),
            eq(slackAgentThread.origin, SLACK_THREAD_ORIGIN.START),
            channelId === null ? undefined : eq(slackAgentThread.channelId, channelId),
            or(
              eq(slackAgentThread.threadTs, ts),
              inArray(slackAgentThread.chatRoot, rootOfMessage),
            ),
          ),
        )
        .limit(1);
    }),
});

const setChatRoot = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...ThreadOfAgentSchema.fields,
    root: Schema.String,
    now: Schema.Date,
    stale: Schema.Date,
  }),
  Result: ChatRootSchema,
  execute: ({ root, now, stale, ...row }) =>
    Database.use((db) =>
      db
        .update(slackAgentThread)
        .set({ chatRoot: root, chatRootAt: now })
        .where(
          and(
            threadOfAgent(row),
            sql`(${slackAgentThread.chatRoot} is null or (${slackAgentThread.chatRootAt} < ${stale} and not ${chatRootStands}))`,
          ),
        )
        .returning({ chatRoot: sql<string>`${slackAgentThread.chatRoot}` }),
    ),
});

const upsertMember = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    slackUserId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackMember)
        .values({
          organizationId: row.organizationId,
          userId: row.userId,
          slackUserId: row.slackUserId,
          lookedUpAt: row.now,
        })
        .onConflictDoUpdate({
          target: [slackMember.organizationId, slackMember.userId],
          set: {
            slackUserId: sql`case when ${slackMember.sealedUserToken} is null then excluded.slack_user_id else ${slackMember.slackUserId} end`,
            lookedUpAt: sql`excluded.looked_up_at`,
          },
        }),
    ),
});

const MemberKeySchema = Schema.Struct({ organizationId: Schema.String, userId: Schema.String });

const slackIdHolder = alias(slackMember, "slack_id_holder");

const upsertMemberToken = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    teamId: Schema.String,
    slackUserId: Schema.String,
    sealedUserToken: Schema.String,
    userScopes: Schema.Array(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackMember)
        .select(
          db
            .select({
              organizationId: slackInstallation.organizationId,
              userId: sql<string>`${row.userId}`.as("user_id"),
              slackUserId: sql<string>`${row.slackUserId}`.as("slack_user_id"),
              lookedUpAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("looked_up_at"),
              sealedUserToken: sql<string>`${row.sealedUserToken}`.as("sealed_user_token"),
              userScopes: sql<string[]>`string_to_array(${row.userScopes.join(",")}, ',')`.as(
                "user_scopes",
              ),
            })
            .from(slackInstallation)
            .innerJoin(
              member,
              and(
                eq(member.organizationId, slackInstallation.organizationId),
                eq(member.userId, row.userId),
              ),
            )
            .where(
              and(
                eq(slackInstallation.organizationId, row.organizationId),
                eq(slackInstallation.teamId, row.teamId),
                notExists(
                  db
                    .select({ userId: slackIdHolder.userId })
                    .from(slackIdHolder)
                    .where(
                      and(
                        eq(slackIdHolder.organizationId, row.organizationId),
                        eq(slackIdHolder.slackUserId, row.slackUserId),
                        ne(slackIdHolder.userId, row.userId),
                      ),
                    ),
                ),
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [slackMember.organizationId, slackMember.userId],
          set: {
            slackUserId: sql`excluded.slack_user_id`,
            lookedUpAt: sql`excluded.looked_up_at`,
            sealedUserToken: sql`excluded.sealed_user_token`,
            userScopes: sql`excluded.user_scopes`,
          },
        })
        .returning({ userId: slackMember.userId }),
    ),
});

const MEMBER_TOKEN_ROW_DECODERS = {
  userScopes: Schema.Array(Schema.String),
};

const findMemberToken = findRowOption({
  Request: MemberKeySchema,
  decode: MEMBER_TOKEN_ROW_DECODERS,
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({
          teamId: slackInstallation.teamId,
          slackUserId: sql<string>`${slackMember.slackUserId}`,
          sealedUserToken: sql<string>`${slackMember.sealedUserToken}`,
          userScopes: sql<string[]>`${slackMember.userScopes}`,
        })
        .from(slackMember)
        .innerJoin(
          slackInstallation,
          eq(slackInstallation.organizationId, slackMember.organizationId),
        )
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.userId, userId),
            isNotNull(slackMember.sealedUserToken),
          ),
        )
        .for("update", { of: slackMember }),
    ),
});

const findMemberTokenSaved = SqlSchema.findAll({
  Request: MemberKeySchema,
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackMember.userId })
        .from(slackMember)
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.userId, userId),
            isNotNull(slackMember.sealedUserToken),
          ),
        ),
    ),
});

const clearMemberToken = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    grant: Schema.String,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, userId, grant }) =>
    Database.use((db) =>
      db
        .update(slackMember)
        .set({ sealedUserToken: null, userScopes: null })
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.userId, userId),
            eq(slackMember.sealedUserToken, grant),
          ),
        )
        .returning({ userId: slackMember.userId }),
    ),
});

const waitOnMemberPosts = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, slackUserId: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, slackUserId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackMember.userId })
        .from(slackMember)
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.slackUserId, slackUserId),
          ),
        )
        .for("share"),
    ),
});

const findSlackIdHolders = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, slackUserId: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, slackUserId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackMember.userId })
        .from(slackMember)
        .innerJoin(
          member,
          and(
            eq(member.organizationId, slackMember.organizationId),
            eq(member.userId, slackMember.userId),
          ),
        )
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.slackUserId, slackUserId),
          ),
        ),
    ),
});

const lockMemberAs = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    slackUserId: Schema.String,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, userId, slackUserId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackMember.userId })
        .from(slackMember)
        .where(
          and(
            eq(slackMember.organizationId, organizationId),
            eq(slackMember.userId, userId),
            eq(slackMember.slackUserId, slackUserId),
          ),
        )
        .for("update"),
    ),
});

export interface SlackMemberTokenToSave {
  readonly organizationId: string;
  readonly userId: string;
  readonly teamId: string;
  readonly slackUserId: string;
  readonly token: Redacted.Redacted<string>;
  readonly scopes: readonly string[];
}

export interface SlackMemberToken {
  readonly grant: string;
  readonly slackUserId: string;
  readonly scopes: readonly string[];
  readonly token: Redacted.Redacted<string>;
}

export function saveSlackMemberToken(
  ring: KeyRing,
  saved: SlackMemberTokenToSave,
): TaskStoreEffect<boolean> {
  const save = Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const { organizationId, userId, teamId } = saved;

    if (yield* slackIdHeldByAnother(organizationId, userId, saved.slackUserId)) return false;

    const written = yield* upsertMemberToken({
      organizationId,
      userId,
      teamId,
      slackUserId: saved.slackUserId,
      sealedUserToken: sealSlackMemberToken(ring, { organizationId, userId, teamId }, saved.token),
      userScopes: saved.scopes,
      now,
    });

    return written.length > 0;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(save));
}

export function heldSlackMemberToken(
  ring: KeyRing,
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<Option.Option<SlackMemberToken>> {
  const slackMember = { organizationId: workspaceId, userId: db.userId };

  return Effect.gen(function* () {
    const found = yield* findMemberToken(slackMember);

    if (Option.isNone(found)) return Option.none();
    const row = found.value;
    const owner = { ...slackMember, teamId: row.teamId };
    const token = openSealedMemberToken(ring, owner, row.sealedUserToken);

    if (Result.isFailure(token)) {
      yield* Effect.logWarning(`The Slack token of member ${db.userId} cannot be opened.`);

      return Option.none();
    }

    return Option.some({
      grant: row.sealedUserToken,
      slackUserId: row.slackUserId,
      scopes: row.userScopes,
      token: token.success,
    });
  });
}

const SLACK_ID_LOCK_SEED = 67;

function slackIdHeldByAnother(
  organizationId: string,
  userId: string,
  slackUserId: string,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    yield* client`select pg_advisory_xact_lock(hashtextextended(${slackUserId}, ${SLACK_ID_LOCK_SEED}))`;
    const holders = yield* findSlackIdHolders({ organizationId, slackUserId });

    return holders.some((holder) => holder.userId !== userId);
  });
}

export function slackIdFreeFor(
  organizationId: string,
  userId: string,
  slackUserId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(findSlackIdHolders({ organizationId, slackUserId }), (holders) =>
    holders.every((holder) => holder.userId === userId),
  );
}

export function lockSlackMemberAs(
  organizationId: string,
  userId: string,
  slackUserId: string,
): TaskStoreEffect<boolean> {
  const claim = Effect.gen(function* () {
    if (yield* slackIdHeldByAnother(organizationId, userId, slackUserId)) return false;
    yield* recordSlackMemberLookup(organizationId, userId, slackUserId);

    return (yield* lockMemberAs({ organizationId, userId, slackUserId })).length > 0;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(claim));
}

export function slackMemberTokenSaved(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    findMemberTokenSaved({ organizationId: workspaceId, userId: db.userId }),
    (rows) => rows.length > 0,
  );
}

export function removeSlackMemberToken(
  db: MemberDatabase,
  workspaceId: string,
  grant: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    clearMemberToken({ organizationId: workspaceId, userId: db.userId, grant }),
    (rows) => rows.length > 0,
  );
}

export function slackMessagePostedAs(
  organizationId: string,
  slackUserId: string,
  channelId: string,
  ts: string,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    yield* client`select pg_advisory_xact_lock_shared(hashtextextended(${slackUserId}, ${SLACK_ID_LOCK_SEED}))`;
    yield* waitOnMemberPosts({ organizationId, slackUserId });
    const posted = yield* findChatMessagesAt({ organizationId, channelId, ts });

    return posted.length > 0;
  });
}

export function linkSlackInstallation(link: SlackInstallationToLink): TaskStoreEffect<string> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    yield* deleteOtherTeam({ organizationId: link.organizationId, teamId: link.teamId });

    const written = yield* upsertInstallation({ ...link, now }).pipe(
      Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
    );

    return written.txid;
  });
}

export function workspaceSlackInstallation(
  organizationId: string,
): TaskStoreEffect<Option.Option<SlackInstallation>> {
  return findInstallation(organizationId);
}

export function reachedSlackInstallation(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<Option.Option<SlackInstallation>> {
  return findReachedInstallation({ db, workspaceId });
}

export function deleteSlackInstallation(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(deleteInstallation({ db, workspaceId }), txidOf);
}

export function deleteSlackTeamInstallations(
  teamId: string,
  appId: string,
  uninstalledAt: Date,
): TaskStoreEffect<readonly string[]> {
  return Effect.map(deleteTeamInstallations({ teamId, appId, before: uninstalledAt }), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

export function saveSlackBotToken(ring: KeyRing, bot: SlackBotToSave): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const owner = { organizationId: bot.organizationId, teamId: bot.teamId };
    const sealed = sealSlackBotToken(ring, owner, bot.token);

    const written = yield* writeBotToken({
      ...owner,
      ...sealed,
      botUserId: bot.botUserId,
      botId: bot.botId,
      appId: bot.appId,
      scopes: bot.scopes,
      enterpriseId: bot.enterpriseId,
      isEnterpriseInstall: bot.isEnterpriseInstall,
      now,
    });

    return written.length > 0;
  });
}

export function slackBotHeld(organizationId: string): TaskStoreEffect<boolean> {
  return Effect.map(findBot(organizationId), Option.isSome);
}

export function openSlackBot(
  ring: KeyRing,
  organizationId: string,
): TaskStoreEffect<Option.Option<SlackBot>> {
  return Effect.gen(function* () {
    const found = yield* findBot(organizationId);

    if (Option.isNone(found)) return Option.none();
    const row = found.value;
    const token = openSealedBotToken(ring, { organizationId, teamId: row.teamId }, row);

    if (Result.isFailure(token)) {
      yield* Effect.logWarning(
        `The Slack bot token of workspace ${organizationId} cannot be opened.`,
      );

      return Option.none();
    }

    return Option.some({
      teamId: row.teamId,
      botUserId: row.botUserId,
      botId: row.botId,
      appId: row.appId,
      scopes: row.scopes,
      enterpriseId: row.enterpriseId,
      isEnterpriseInstall: row.isEnterpriseInstall,
      token: token.success,
    });
  });
}

export function slackMemberLookup(
  organizationId: string,
  userId: string,
): TaskStoreEffect<Option.Option<SlackMemberLookup>> {
  return findMember({ organizationId, userId });
}

export function slackMemberOf(
  organizationId: string,
  teamId: string,
  slackUserId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findMemberBySlackId({ organizationId, teamId, slackUserId }),
    Option.map((row) => row.userId),
  );
}

export function recordSlackMemberLookup(
  organizationId: string,
  userId: string,
  slackUserId: string | null,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertMember({ organizationId, userId, slackUserId, now }),
  );
}

export function writeSlackNotifications(db: MemberDatabase, on: boolean): TaskStoreEffect<string> {
  return upsertNotifications({ userId: db.userId, on }).pipe(
    Effect.map(({ txid }) => txid),
    Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
  );
}

export function slackTeamWorkspaces(teamId: string): TaskStoreEffect<readonly string[]> {
  return Effect.map(findTeamWorkspaces(teamId), (rows) => rows.map((row) => row.organizationId));
}

export function slackMemberByEmail(
  organizationId: string,
  email: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findMemberByEmail({ organizationId, email }),
    Option.map((row) => row.userId),
  );
}

export type SlackMemberConnection = typeof MemberConnectionSchema.Type;

export function slackUnresolvedConnections(
  organizationId: string,
): TaskStoreEffect<readonly SlackMemberConnection[]> {
  return findUnresolvedConnections(organizationId);
}

export function recordSlackAgentThread(thread: NewSlackAgentThread): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    insertAgentThread({
      ...thread,
      postedTurnId: thread.postedTurnId ?? null,
      now,
    }),
  );
}

export function moveSlackAgentThread(
  thread: SlackAgentThread & { readonly fromAgentId: string },
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => updateAgentThread({ ...thread, now }));
}

export function touchSlackAgentThread(thread: SlackThread): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => touchAgentThread({ ...thread, now }));
}

export function slackAgentThreadAt(
  organizationId: string,
  channelId: string,
  threadTs: string,
): TaskStoreEffect<Option.Option<typeof HeldThreadSchema.Type>> {
  return findAgentThread({ organizationId, channelId, threadTs });
}

export function claimSlackThreadTurn(
  thread: SlackThread & { readonly agentId: string; readonly turnId: string },
): TaskStoreEffect<Option.Option<SlackThread>> {
  return claimThreadTurn(thread);
}

export function slackThreadOfLine(line: {
  readonly agentId: string;
  readonly lineId: string;
}): TaskStoreEffect<Option.Option<SlackThread>> {
  return findThreadOfLine(line);
}

export function holdsSlackThreadIn(place: {
  readonly agentId: string;
  readonly channelId: string;
  readonly threadTs: string | null;
}): TaskStoreEffect<boolean> {
  return Effect.map(findHeldThread(place), Option.isSome);
}

export function sharedBotThreadOf(place: {
  readonly agentId: string;
  readonly channelId?: string | undefined;
  readonly ts: string;
}): TaskStoreEffect<Option.Option<SlackThread>> {
  return findSharedBotThread({ ...place, channelId: place.channelId ?? null });
}

export function currentSlackThread(agentId: string): TaskStoreEffect<Option.Option<SlackThread>> {
  return findCurrentThread({ agentId });
}

export function slackThreadOfChatRoot(
  agentId: string,
  root: string,
): TaskStoreEffect<Option.Option<SlackThread>> {
  return findThreadOfChatRoot({ agentId, root });
}

export function recordSlackChatMessage(
  message: typeof ChatMessageKeySchema.Type &
    typeof SlackPostSchema.Type & { readonly asMember?: boolean },
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    insertChatMessage({ ...message, asMember: message.asMember ?? false, now }),
  );
}

export function markSlackUnsent(
  message: typeof ChatMessageKeySchema.Type & { readonly slackUnsent: SlackUnsent },
): TaskStoreEffect<void> {
  return setChatMessageUnsent(message);
}

export function slackPostOfChatMessage(
  agentId: string,
  chatId: string,
): TaskStoreEffect<Option.Option<SlackPost>> {
  return findChatMessage({ agentId, chatId });
}

export function slackChatMessagesAt(
  organizationId: string,
  channelId: string,
  ts: string,
): TaskStoreEffect<readonly SlackChatTarget[]> {
  return findChatMessagesAt({ organizationId, channelId, ts });
}

export function slackHeardOfChatMessage(
  agentId: string,
  chatId: string,
): TaskStoreEffect<Option.Option<SlackMessagePlace>> {
  return findHeardOfChatMessage({ agentId, chatId });
}

export function recordSlackHeardMessage(
  heard: typeof SlackMessageAtSchema.Type & SlackHeard,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => insertHeardMessage({ ...heard, now }));
}

export function slackHeardMessagesAt(
  organizationId: string,
  channelId: string,
  ts: string,
): TaskStoreEffect<readonly SlackHeard[]> {
  return findHeardMessages({ organizationId, channelId, ts });
}

export function claimSlackThreadChatRoot(
  thread: SlackThread & { readonly agentId: string; readonly root: string },
): TaskStoreEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const stale = new Date(now.getTime() - CHAT_ROOT_GRACE_MS);
    const claimed = yield* setChatRoot({ ...thread, now, stale });

    if (Option.isSome(claimed)) return Option.some(claimed.value.chatRoot);

    return Option.map(yield* findChatRoot(thread), (row) => row.chatRoot);
  });
}
