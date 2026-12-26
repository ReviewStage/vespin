import { AGENT_KIND, MANAGER_ROLE, type ManagerRole } from "@repo/features/agent-wire";
import { and, asc, eq, exists, isNull, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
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
import { agentVisibleTo } from "./workspace-store.js";

export interface SlackManagerAppToCreate extends SlackManagerAppOwner {
  readonly teamId: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly signingSecret: Redacted.Redacted<string>;
  readonly handle?: string;
  readonly handlePicked?: boolean;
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
  readonly handlePicked: boolean;
}

const SLACK_MANAGER_APP_ROW_DECODERS = {
  botScopes: Schema.NullOr(Schema.Array(Schema.String)),
};

type SlackManagerAppRow = RowOf<typeof findOfAgent>;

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
  handlePicked: slackManagerApp.handlePicked,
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
    handlePicked: Schema.Boolean,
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
              handlePicked: sql<boolean>`${row.handlePicked}::boolean`.as("handle_picked"),
              createdAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("created_at"),
              updatedAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("updated_at"),
            })
            .from(agentTable)
            .where(
              and(
                agentVisibleTo(row.createdByUserId),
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

function throughVisibleAgent(userId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, slackManagerApp.agentId), agentVisibleTo(userId))),
  );
}

const findOfAgent = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    agentId: Schema.String,
  }),
  decode: SLACK_MANAGER_APP_ROW_DECODERS,
  execute: ({ userId, organizationId, agentId }) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(slackManagerApp)
        .where(
          and(
            eq(slackManagerApp.organizationId, organizationId),
            eq(slackManagerApp.agentId, agentId),
            throughVisibleAgent(userId),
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
          ),
        )
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

const findByAgentId = findRowOption({
  Request: Schema.String,
  decode: SLACK_MANAGER_APP_ROW_DECODERS,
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
    userId: Schema.String,
    handle: Schema.String,
    handlePicked: Schema.Boolean,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(slackManagerApp)
        .set({ handle: row.handle, handlePicked: row.handlePicked, updatedAt: row.now })
        .where(
          and(
            eq(slackManagerApp.agentId, row.agentId),
            eq(slackManagerApp.organizationId, row.organizationId),
            eq(slackManagerApp.appId, row.appId),
            throughVisibleAgent(row.userId),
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
      handlePicked: row.handlePicked,
    });
  });
}

export function createSlackManagerApp(
  ring: KeyRing,
  db: MemberDatabase,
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
      createdByUserId: db.userId,
      handle: app.handle ?? null,
      handlePicked: app.handlePicked ?? false,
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
  db: MemberDatabase,
  manager: Pick<SlackManagerAppOwner, "organizationId" | "agentId">,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  const { organizationId, agentId } = manager;

  return Effect.flatMap(findOfAgent({ userId: db.userId, organizationId, agentId }), (found) =>
    openRow(ring, found),
  );
}

export function slackManagerAppStandings(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<readonly SlackManagerAppStanding[]> {
  return findStandings({ userId: db.userId, organizationId: workspaceId });
}

export function slackManagerAppByAgentId(
  ring: KeyRing,
  agentId: string,
): TaskStoreEffect<Option.Option<SlackManagerApp>> {
  return Effect.flatMap(findByAgentId(agentId), (found) => openRow(ring, found));
}

export function slackManagerOfBotUser(
  db: MemberDatabase,
  workspaceId: string,
  botUserId: string,
): TaskStoreEffect<Option.Option<SlackManagerOfBot>> {
  return findByBotUserId({ userId: db.userId, organizationId: workspaceId, botUserId });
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
  db: MemberDatabase,
  owner: SlackManagerAppOwner,
  named: { readonly handle: string; readonly handlePicked: boolean },
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const written = yield* writeHandle({ ...owner, ...named, userId: db.userId, now });

    return written.length > 0;
  });
}
