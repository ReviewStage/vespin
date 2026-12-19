import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { and, asc, desc, eq, isNotNull, isNull, lte, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { INTEGRATION_ROW_STATUS } from "../integration-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { integrationConnection } from "../schemas/integration.js";
import { accountPreference } from "../schemas/preferences.js";
import {
  slackAgentThread,
  slackChannelRepository,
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
  readonly userId: string;
}

const SlackInstallationRowSchema = Schema.Struct({
  teamId: Schema.String,
  teamName: Schema.String,
});

export type SlackInstallation = typeof SlackInstallationRowSchema.Type;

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

const SlackBotRowSchema = Schema.Struct({
  teamId: Schema.String,
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedToken: Schema.String,
  ...SlackBotFieldsSchema.fields,
});

const SlackMemberRowSchema = Schema.Struct({
  slackUserId: Schema.NullOr(Schema.String),
  lookedUpAt: Schema.Date,
});

export type SlackMemberLookup = typeof SlackMemberRowSchema.Type;

const findNotifications = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ on: Schema.NullOr(Schema.Boolean) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ on: accountPreference.slackNotifications })
        .from(accountPreference)
        .where(eq(accountPreference.userId, userId)),
    ),
});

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
          linkedByUserId: row.userId,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .onConflictDoUpdate({
          target: slackInstallation.organizationId,
          set: {
            teamName: sql`excluded.team_name`,
            linkedByUserId: sql`excluded.linked_by_user_id`,
            createdAt: sql`excluded.created_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const findInstallation = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SlackInstallationRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ teamId: slackInstallation.teamId, teamName: slackInstallation.teamName })
        .from(slackInstallation)
        .where(eq(slackInstallation.organizationId, organizationId)),
    ),
});

const deleteInstallation = SqlSchema.findAll({
  Request: Schema.String,
  Result: TxidRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .delete(slackInstallation)
        .where(eq(slackInstallation.organizationId, organizationId))
        .returning(TXID_RETURNING),
    ),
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

const findBot = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SlackBotRowSchema,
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

const findMember = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  Result: SlackMemberRowSchema,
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

const findLatestRepository = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  Result: Schema.Struct({ repository: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ repository: sql<string>`${agentTable.repository}` })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            eq(agentTable.userId, userId),
            isNotNull(agentTable.repository),
          ),
        )
        .orderBy(desc(agentTable.createdAt))
        .limit(1),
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
  readonly startTs?: string;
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
    startTs: Schema.NullOr(Schema.String),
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
          startTs: row.startTs,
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

const findAgentThread = SqlSchema.findOneOption({
  Request: SlackThreadSchema,
  Result: Schema.Struct({ agentId: Schema.String, userId: Schema.String }),
  execute: ({ organizationId, channelId, threadTs }) =>
    Database.use((db) =>
      db
        .select({ agentId: slackAgentThread.agentId, userId: slackAgentThread.userId })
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
  Request: Schema.Struct({ agentId: Schema.String, turnId: Schema.String }),
  Result: SlackThreadSchema,
  execute: ({ agentId, turnId }) =>
    Database.use((db) =>
      db
        .update(slackAgentThread)
        .set({ postedTurnId: turnId })
        .where(
          and(
            sql`(${slackAgentThread.organizationId}, ${slackAgentThread.channelId}, ${slackAgentThread.threadTs}) = (${db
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
              .limit(1)})`,
            sql`not exists (${db
              .select({ posted: sql`1` })
              .from(postedThread)
              .where(
                and(eq(postedThread.agentId, agentId), eq(postedThread.postedTurnId, turnId)),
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

const ChatMessageKeySchema = Schema.Struct({ agentId: Schema.String, chatId: Schema.String });

const SlackPostSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  ts: Schema.String,
  managerApp: Schema.Boolean,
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
          managerApp: slackChatMessage.managerApp,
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
  managerApp: Schema.Boolean,
});

export type SlackChatTarget = typeof SlackChatTargetSchema.Type;

const SlackMessagePlaceSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  ts: Schema.String,
  managerApp: Schema.Boolean,
});

export type SlackMessagePlace = typeof SlackMessagePlaceSchema.Type;

const SlackMessageAtSchema = Schema.Struct({
  organizationId: Schema.String,
  channelId: Schema.String,
  ts: Schema.String,
});

const findChatMessagesAt = SqlSchema.findAll({
  Request: SlackMessageAtSchema,
  Result: SlackChatTargetSchema,
  execute: ({ organizationId, channelId, ts }) =>
    Database.use((db) =>
      db
        .select({
          agentId: slackChatMessage.agentId,
          chatId: slackChatMessage.chatId,
          managerApp: slackChatMessage.managerApp,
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
  Result: SlackMessagePlaceSchema,
  execute: ({ agentId, chatId }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: slackHeardMessage.organizationId,
          channelId: slackHeardMessage.channelId,
          ts: slackHeardMessage.ts,
          managerApp: slackHeardMessage.managerApp,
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
  managerApp: Schema.Boolean,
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
          managerApp: slackHeardMessage.managerApp,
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

const findDefaultRepository = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ repository: Schema.NullOr(Schema.String) }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ repository: slackInstallation.defaultRepository })
        .from(slackInstallation)
        .where(eq(slackInstallation.organizationId, organizationId)),
    ),
});

const updateDefaultRepository = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repository: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: ({ organizationId, repository, now }) =>
    Database.use((db) =>
      db
        .update(slackInstallation)
        .set({ defaultRepository: repository, updatedAt: now })
        .where(eq(slackInstallation.organizationId, organizationId))
        .returning(TXID_RETURNING),
    ),
});

const ChannelRepositorySchema = Schema.Struct({
  channelId: Schema.String,
  repository: Schema.String,
});

export type SlackChannelRepository = typeof ChannelRepositorySchema.Type;

const findChannelRepositories = SqlSchema.findAll({
  Request: Schema.String,
  Result: ChannelRepositorySchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          channelId: slackChannelRepository.channelId,
          repository: slackChannelRepository.repository,
        })
        .from(slackChannelRepository)
        .where(eq(slackChannelRepository.organizationId, organizationId))
        .orderBy(asc(slackChannelRepository.channelId)),
    ),
});

const upsertChannelRepository = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    channelId: Schema.String,
    repository: Schema.String,
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackChannelRepository)
        .values({
          organizationId: row.organizationId,
          channelId: row.channelId,
          repository: row.repository,
          updatedAt: row.now,
        })
        .onConflictDoUpdate({
          target: [slackChannelRepository.organizationId, slackChannelRepository.channelId],
          set: {
            repository: sql`excluded.repository`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const deleteChannelRepository = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, channelId: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ organizationId, channelId }) =>
    Database.use((db) =>
      db
        .delete(slackChannelRepository)
        .where(
          and(
            eq(slackChannelRepository.organizationId, organizationId),
            eq(slackChannelRepository.channelId, channelId),
          ),
        )
        .returning(TXID_RETURNING),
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

const MemberTokenRowSchema = Schema.Struct({
  teamId: Schema.String,
  slackUserId: Schema.String,
  sealedUserToken: Schema.String,
  userScopes: Schema.Array(Schema.String),
});

const findMemberToken = SqlSchema.findOneOption({
  Request: MemberKeySchema,
  Result: MemberTokenRowSchema,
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
  organizationId: string,
  userId: string,
): TaskStoreEffect<Option.Option<SlackMemberToken>> {
  return Effect.gen(function* () {
    const found = yield* findMemberToken({ organizationId, userId });

    if (Option.isNone(found)) return Option.none();
    const row = found.value;
    const owner = { organizationId, userId, teamId: row.teamId };
    const token = openSealedMemberToken(ring, owner, row.sealedUserToken);

    if (Result.isFailure(token)) {
      yield* Effect.logWarning(`The Slack token of member ${userId} cannot be opened.`);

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
  organizationId: string,
  userId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(findMemberTokenSaved({ organizationId, userId }), (rows) => rows.length > 0);
}

export function removeSlackMemberToken(
  organizationId: string,
  userId: string,
  grant: string,
): TaskStoreEffect<boolean> {
  return Effect.map(clearMemberToken({ organizationId, userId, grant }), (rows) => rows.length > 0);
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

export function deleteSlackInstallation(
  organizationId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(deleteInstallation(organizationId), txidOf);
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

export function slackNotificationsOn(userId: string): TaskStoreEffect<boolean> {
  return Effect.map(
    findNotifications(userId),
    Option.match({ onNone: () => true, onSome: ({ on }) => on !== false }),
  );
}

export function writeSlackNotifications(userId: string, on: boolean): TaskStoreEffect<string> {
  return upsertNotifications({ userId, on }).pipe(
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

export function slackStartRepository(
  organizationId: string,
  userId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findLatestRepository({ organizationId, userId }),
    Option.map((row) => row.repository),
  );
}

export function recordSlackAgentThread(thread: NewSlackAgentThread): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    insertAgentThread({
      ...thread,
      postedTurnId: thread.postedTurnId ?? null,
      startTs: thread.startTs ?? null,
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
): TaskStoreEffect<Option.Option<{ readonly agentId: string; readonly userId: string }>> {
  return findAgentThread({ organizationId, channelId, threadTs });
}

export function claimSlackThreadTurn(
  agentId: string,
  turnId: string,
): TaskStoreEffect<Option.Option<SlackThread>> {
  return claimThreadTurn({ agentId, turnId });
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

export function slackStartRepositories(organizationId: string): TaskStoreEffect<{
  readonly defaultRepository: string | null;
  readonly channels: readonly SlackChannelRepository[];
}> {
  return Effect.gen(function* () {
    const found = yield* findDefaultRepository(organizationId);
    const channels = yield* findChannelRepositories(organizationId);

    const defaultRepository = Option.getOrNull(
      Option.flatMapNullishOr(found, (row) => row.repository),
    );

    return { defaultRepository, channels };
  });
}

export function writeSlackDefaultRepository(
  organizationId: string,
  repository: string | null,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(updateDefaultRepository({ organizationId, repository, now }), txidOf),
  );
}

export function writeSlackChannelRepository(
  organizationId: string,
  channelId: string,
  repository: string | null,
): TaskStoreEffect<Option.Option<string>> {
  if (repository === null) {
    return Effect.map(deleteChannelRepository({ organizationId, channelId }), txidOf);
  }

  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(upsertChannelRepository({ organizationId, channelId, repository, now }), txidOf),
  );
}
