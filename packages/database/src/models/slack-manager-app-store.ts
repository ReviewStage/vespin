import { AGENT_KIND, MANAGER_ROLE, type ManagerRole } from "@repo/features/agent-wire";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { slackManagerApp } from "../schemas/slack-manager-app.js";
import { SLACK_MANAGER_APP_STATE, type SlackManagerAppState } from "../storage-vocabulary.js";
import {
  type KeyRing,
  openSlackManagerSecret,
  type ProviderKeyUnreadable,
  SLACK_MANAGER_SECRET,
  type SlackManagerAppOwner,
  sealSlackManagerSecret,
} from "./provider-key-seal.js";
import type { TaskStoreEffect } from "./task-store.js";
import { AGENT_PRIVATE_MANAGER_ID, agentVisibleTo } from "./workspace-store.js";

export interface SlackManagerAppToCreate extends SlackManagerAppOwner {
  readonly teamId: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly signingSecret: Redacted.Redacted<string>;
  readonly createdByUserId: string;
  readonly handle?: string;
}

export interface SlackManagerAppInstall extends SlackManagerAppOwner {
  readonly botToken: Redacted.Redacted<string>;
  readonly botUserId: string;
  readonly botId: string;
  readonly scopes: readonly string[];
}

interface SlackManagerBot {
  readonly token: Redacted.Redacted<string>;
  readonly botUserId: string;
  readonly botId: string;
  readonly scopes: readonly string[];
}

export interface SlackManagerAppStanding {
  readonly agentId: string;
  readonly userId: string;
  readonly title: string | null;
  readonly managerRole: ManagerRole | null;
  readonly state: SlackManagerAppState | null;
  readonly handle: string | null;
  readonly appId: string | null;
  readonly teamId: string | null;
}

export interface SlackManagerApp extends SlackManagerAppOwner {
  readonly teamId: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly signingSecret: Redacted.Redacted<string>;
  readonly state: SlackManagerAppState;
  readonly bot: Option.Option<SlackManagerBot>;
  readonly createdByUserId: string | null;
  readonly handle: string | null;
}

const SlackManagerAppRowSchema = Schema.Struct({
  agentId: Schema.String,
  organizationId: Schema.String,
  teamId: Schema.String,
  appId: Schema.String,
  clientId: Schema.String,
  sealedClientSecret: Schema.String,
  sealedSigningSecret: Schema.String,
  sealedBotToken: Schema.NullOr(Schema.String),
  botUserId: Schema.NullOr(Schema.String),
  botId: Schema.NullOr(Schema.String),
  botScopes: Schema.NullOr(Schema.Array(Schema.String)),
  state: Schema.Literals(Object.values(SLACK_MANAGER_APP_STATE)),
  createdByUserId: Schema.NullOr(Schema.String),
  handle: Schema.NullOr(Schema.String),
});

type SlackManagerAppRow = typeof SlackManagerAppRowSchema.Type;

const ROW_COLUMNS = {
  agentId: slackManagerApp.agentId,
  organizationId: slackManagerApp.organizationId,
  teamId: slackManagerApp.teamId,
  appId: slackManagerApp.appId,
  clientId: slackManagerApp.clientId,
  sealedClientSecret: slackManagerApp.sealedClientSecret,
  sealedSigningSecret: slackManagerApp.sealedSigningSecret,
  sealedBotToken: slackManagerApp.sealedBotToken,
  botUserId: slackManagerApp.botUserId,
  botId: slackManagerApp.botId,
  botScopes: slackManagerApp.botScopes,
  state: slackManagerApp.state,
  createdByUserId: slackManagerApp.createdByUserId,
  handle: slackManagerApp.handle,
} as const;

const insertApp = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    organizationId: Schema.String,
    teamId: Schema.String,
    appId: Schema.String,
    clientId: Schema.String,
    sealedClientSecret: Schema.String,
    sealedSigningSecret: Schema.String,
    createdByUserId: Schema.String,
    handle: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackManagerApp)
        .select(
          db
            .select({
              agentId: agentTable.id,
              organizationId: agentTable.organizationId,
              teamId: sql<string>`${row.teamId}`.as("team_id"),
              appId: sql<string>`${row.appId}`.as("app_id"),
              clientId: sql<string>`${row.clientId}`.as("client_id"),
              sealedClientSecret: sql<string>`${row.sealedClientSecret}`.as("sealed_client_secret"),
              sealedSigningSecret: sql<string>`${row.sealedSigningSecret}`.as(
                "sealed_signing_secret",
              ),
              state: sql<SlackManagerAppState>`${SLACK_MANAGER_APP_STATE.CREATED}`.as("state"),
              createdByUserId: sql<string>`${row.createdByUserId}`.as("created_by_user_id"),
              handle: sql<string | null>`${row.handle}`.as("handle"),
              createdAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("created_at"),
              updatedAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("updated_at"),
            })
            .from(agentTable)
            .where(
              and(
                eq(agentTable.id, row.agentId),
                eq(agentTable.organizationId, row.organizationId),
                eq(agentTable.kind, AGENT_KIND.MANAGER),
              ),
            ),
        )
        .onConflictDoNothing()
        .returning({ agentId: slackManagerApp.agentId }),
    ),
});

const writeInstall = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    organizationId: Schema.String,
    appId: Schema.String,
    sealedBotToken: Schema.String,
    botUserId: Schema.String,
    botId: Schema.String,
    scopes: Schema.Array(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackManagerApp)
        .set({
          sealedBotToken: row.sealedBotToken,
          botUserId: row.botUserId,
          botId: row.botId,
          botScopes: [...row.scopes],
          state: SLACK_MANAGER_APP_STATE.INSTALLED,
          updatedAt: row.now,
        })
        .where(
          and(
            eq(slackManagerApp.agentId, row.agentId),
            eq(slackManagerApp.organizationId, row.organizationId),
            eq(slackManagerApp.appId, row.appId),
          ),
        )
        .returning({ agentId: slackManagerApp.agentId }),
    ),
});

const findOfAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, agentId: Schema.String }),
  Result: SlackManagerAppRowSchema,
  execute: ({ organizationId, agentId }) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(slackManagerApp)
        .where(
          and(
            eq(slackManagerApp.organizationId, organizationId),
            eq(slackManagerApp.agentId, agentId),
          ),
        ),
    ),
});

const findStandings = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: Schema.Struct({
    agentId: Schema.String,
    userId: Schema.String,
    title: Schema.NullOr(Schema.String),
    managerRole: Schema.NullOr(Schema.Literals(Object.values(MANAGER_ROLE))),
    state: Schema.NullOr(Schema.Literals(Object.values(SLACK_MANAGER_APP_STATE))),
    handle: Schema.NullOr(Schema.String),
    appId: Schema.NullOr(Schema.String),
    teamId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          userId: agentTable.userId,
          title: agentTable.title,
          managerRole: agentTable.managerRole,
          state: slackManagerApp.state,
          handle: slackManagerApp.handle,
          appId: slackManagerApp.appId,
          teamId: slackManagerApp.teamId,
        })
        .from(agentTable)
        .leftJoin(
          slackManagerApp,
          and(
            eq(slackManagerApp.agentId, agentTable.id),
            eq(slackManagerApp.organizationId, agentTable.organizationId),
          ),
        )
        .where(
          and(
            agentVisibleTo(userId),
            eq(agentTable.organizationId, organizationId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            isNull(agentTable.archivedAt),
            isNull(AGENT_PRIVATE_MANAGER_ID),
          ),
        )
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

const findByAppId = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SlackManagerAppRowSchema,
  execute: (appId) =>
    Database.use((db) =>
      db.select(ROW_COLUMNS).from(slackManagerApp).where(eq(slackManagerApp.appId, appId)),
    ),
});

const findByAgentId = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SlackManagerAppRowSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db.select(ROW_COLUMNS).from(slackManagerApp).where(eq(slackManagerApp.agentId, agentId)),
    ),
});

const ManagerOfBotSchema = Schema.Struct({
  agentId: Schema.String,
  title: Schema.NullOr(Schema.String),
  model: Schema.String,
});

export type SlackManagerOfBot = typeof ManagerOfBotSchema.Type;

const findByBotUserId = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    botUserId: Schema.String,
  }),
  Result: ManagerOfBotSchema,
  execute: ({ userId, organizationId, botUserId }) =>
    Database.use((db) =>
      db
        .select({ agentId: agentTable.id, title: agentTable.title, model: agentTable.model })
        .from(slackManagerApp)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.id, slackManagerApp.agentId),
            eq(agentTable.organizationId, slackManagerApp.organizationId),
          ),
        )
        .where(
          and(
            agentVisibleTo(userId),
            eq(slackManagerApp.organizationId, organizationId),
            eq(slackManagerApp.botUserId, botUserId),
            isNull(AGENT_PRIVATE_MANAGER_ID),
          ),
        )
        .limit(1),
    ),
});

const findAppId = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ appId: Schema.String }),
  execute: (appId) =>
    Database.use((db) =>
      db
        .select({ appId: slackManagerApp.appId })
        .from(slackManagerApp)
        .where(eq(slackManagerApp.appId, appId)),
    ),
});

const writeUninstall = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, appId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackManagerApp)
        .set({
          sealedBotToken: null,
          botUserId: null,
          botId: null,
          botScopes: null,
          state: SLACK_MANAGER_APP_STATE.CREATED,
          updatedAt: row.now,
        })
        .where(and(eq(slackManagerApp.agentId, row.agentId), eq(slackManagerApp.appId, row.appId)))
        .returning({ agentId: slackManagerApp.agentId }),
    ),
});

const writeHandle = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    organizationId: Schema.String,
    appId: Schema.String,
    handle: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackManagerApp)
        .set({ handle: row.handle, updatedAt: row.now })
        .where(
          and(
            eq(slackManagerApp.agentId, row.agentId),
            eq(slackManagerApp.organizationId, row.organizationId),
            eq(slackManagerApp.appId, row.appId),
          ),
        )
        .returning({ agentId: slackManagerApp.agentId }),
    ),
});

function botOf(
  ring: KeyRing,
  owner: SlackManagerAppOwner,
  row: SlackManagerAppRow,
): Option.Option<Result.Result<SlackManagerBot, ProviderKeyUnreadable>> {
  const { sealedBotToken, botUserId, botId, botScopes } = row;

  if (sealedBotToken === null || botUserId === null || botId === null || botScopes === null) {
    return Option.none();
  }

  const opened = openSlackManagerSecret(
    ring,
    owner,
    SLACK_MANAGER_SECRET.BOT_TOKEN,
    sealedBotToken,
  );

  return Option.some(
    Result.map(opened, (token) => ({ token, botUserId, botId, scopes: botScopes })),
  );
}

function openRow(
  ring: KeyRing,
  found: Option.Option<SlackManagerAppRow>,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  return Effect.gen(function* () {
    if (Option.isNone(found)) return Option.none();
    const row = found.value;
    const owner = { organizationId: row.organizationId, agentId: row.agentId, appId: row.appId };

    const clientSecret = openSlackManagerSecret(
      ring,
      owner,
      SLACK_MANAGER_SECRET.CLIENT_SECRET,
      row.sealedClientSecret,
    );

    const signingSecret = openSlackManagerSecret(
      ring,
      owner,
      SLACK_MANAGER_SECRET.SIGNING_SECRET,
      row.sealedSigningSecret,
    );

    const bot = botOf(ring, owner, row);

    const botUnreadable = Option.isSome(bot) && Result.isFailure(bot.value);

    if (Result.isFailure(clientSecret) || Result.isFailure(signingSecret) || botUnreadable) {
      yield* Effect.logWarning(`The Slack app of Manager ${row.agentId} cannot be opened.`);

      return Option.none();
    }

    return Option.some({
      ...owner,
      teamId: row.teamId,
      clientId: row.clientId,
      clientSecret: clientSecret.success,
      signingSecret: signingSecret.success,
      state: row.state,
      bot: Option.flatMap(bot, Result.getSuccess),
      createdByUserId: row.createdByUserId,
      handle: row.handle,
    });
  });
}

export function createSlackManagerApp(
  ring: KeyRing,
  app: SlackManagerAppToCreate,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const owner = { organizationId: app.organizationId, agentId: app.agentId, appId: app.appId };

    const inserted = yield* insertApp({
      ...owner,
      teamId: app.teamId,
      clientId: app.clientId,
      sealedClientSecret: sealSlackManagerSecret(
        ring,
        owner,
        SLACK_MANAGER_SECRET.CLIENT_SECRET,
        app.clientSecret,
      ),
      sealedSigningSecret: sealSlackManagerSecret(
        ring,
        owner,
        SLACK_MANAGER_SECRET.SIGNING_SECRET,
        app.signingSecret,
      ),
      createdByUserId: app.createdByUserId,
      handle: app.handle ?? null,
      now,
    });

    return inserted.length > 0;
  });
}

export function installSlackManagerApp(
  ring: KeyRing,
  install: SlackManagerAppInstall,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    const owner = {
      organizationId: install.organizationId,
      agentId: install.agentId,
      appId: install.appId,
    };

    const written = yield* writeInstall({
      ...owner,
      sealedBotToken: sealSlackManagerSecret(
        ring,
        owner,
        SLACK_MANAGER_SECRET.BOT_TOKEN,
        install.botToken,
      ),
      botUserId: install.botUserId,
      botId: install.botId,
      scopes: install.scopes,
      now,
    });

    return written.length > 0;
  });
}

export function slackManagerAppOfAgent(
  ring: KeyRing,
  organizationId: string,
  agentId: string,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  return Effect.flatMap(findOfAgent({ organizationId, agentId }), (found) => openRow(ring, found));
}

export function slackManagerAppStandings(
  userId: string,
  organizationId: string,
): TaskStoreEffect<readonly SlackManagerAppStanding[]> {
  return findStandings({ userId, organizationId });
}

export function slackManagerAppByAppId(
  ring: KeyRing,
  appId: string,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  return Effect.flatMap(findByAppId(appId), (found) => openRow(ring, found));
}

export function slackManagerAppByAgentId(
  ring: KeyRing,
  agentId: string,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  return Effect.flatMap(findByAgentId(agentId), (found) => openRow(ring, found));
}

export function slackManagerOfBotUser(
  userId: string,
  organizationId: string,
  botUserId: string,
): TaskStoreEffect<Option.Option<SlackManagerOfBot>> {
  return findByBotUserId({ userId, organizationId, botUserId });
}

export function isSlackManagerAppId(appId: string): TaskStoreEffect<boolean> {
  return Effect.map(findAppId(appId), (found) => found.length > 0);
}

export function uninstallSlackManagerApp(agentId: string, appId: string): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const written = yield* writeUninstall({ agentId, appId, now });

    return written.length > 0;
  });
}

export function renameSlackManagerApp(
  owner: SlackManagerAppOwner,
  handle: string,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const written = yield* writeHandle({ ...owner, handle, now });

    return written.length > 0;
  });
}
