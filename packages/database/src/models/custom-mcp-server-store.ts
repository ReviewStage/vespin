import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAuth,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { customMcpServer as server } from "../schemas/custom-mcp-server.js";
import { InstantColumnSchema } from "./columns.js";
import { oauthStateHash } from "./oauth-state.js";
import type { SealedCustomMcpCredential } from "./provider-key-seal.js";

type CustomMcpEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const AuthSchema = Schema.Literals(Object.values(CUSTOM_MCP_AUTH));

const StatusSchema = Schema.Literals(Object.values(CUSTOM_MCP_STATUS));

const ListedRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  url: Schema.String,
  auth: AuthSchema,
  status: StatusSchema,
  keyVersion: Schema.NullOr(Schema.Int),
  sealedDataKey: Schema.NullOr(Schema.String),
  sealedCredential: Schema.NullOr(Schema.String),
  tools: Schema.Unknown,
  createdAt: InstantColumnSchema,
});

export interface ListedCustomMcpServer {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly tools: unknown;
  readonly createdAt: Date;
}

export interface NewCustomMcpServer {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly tools: unknown;
  readonly at: Date;
  readonly state?: string;
}

const IdRowSchema = Schema.Struct({ id: Schema.String });

const HeldRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  url: Schema.String,
  auth: AuthSchema,
  status: StatusSchema,
  keyVersion: Schema.NullOr(Schema.Int),
  sealedDataKey: Schema.NullOr(Schema.String),
  sealedCredential: Schema.NullOr(Schema.String),
  stateIssuedAt: Schema.NullOr(InstantColumnSchema),
});

export interface HeldCustomMcpServer {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly stateIssuedAt: Date | undefined;
}

interface SealedColumns {
  readonly keyVersion: number | null;
  readonly sealedDataKey: string | null;
  readonly sealedCredential: string | null;
}

function sealedOf<Row extends SealedColumns>(row: Row) {
  const { keyVersion, sealedDataKey, sealedCredential, ...rest } = row;

  return {
    ...rest,
    sealed:
      keyVersion === null || sealedDataKey === null || sealedCredential === null
        ? undefined
        : { keyVersion, sealedDataKey, sealedCredential },
  };
}

function heldOf(row: typeof HeldRowSchema.Type): HeldCustomMcpServer {
  const { stateIssuedAt, ...rest } = sealedOf(row);

  return { ...rest, stateIssuedAt: stateIssuedAt ?? undefined };
}

const HELD_COLUMNS = {
  id: server.id,
  userId: server.userId,
  name: server.name,
  url: server.url,
  auth: server.auth,
  status: server.status,
  keyVersion: server.keyVersion,
  sealedDataKey: server.sealedDataKey,
  sealedCredential: server.sealedCredential,
  stateIssuedAt: server.stateIssuedAt,
};

const findHeld = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, name: Schema.String }),
  Result: HeldRowSchema,
  execute: ({ userId, name }) =>
    Database.use((db) =>
      db
        .select(HELD_COLUMNS)
        .from(server)
        .where(and(eq(server.userId, userId), eq(server.name, name))),
    ),
});

const findSignIn = SqlSchema.findAll({
  Request: Schema.String,
  Result: HeldRowSchema,
  execute: (state) =>
    Database.use((db) =>
      db
        .select(HELD_COLUMNS)
        .from(server)
        .where(eq(server.stateHash, oauthStateHash(state))),
    ),
});

const SealedRequestFields = {
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedCredential: Schema.String,
} as const;

const beginRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    state: Schema.String,
    at: Schema.Date,
    ...SealedRequestFields,
  }),
  Result: IdRowSchema,
  execute: ({ id, userId, state, at, ...sealed }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({
          ...sealed,
          state: null,
          stateHash: oauthStateHash(state),
          stateIssuedAt: at,
          updatedAt: at,
        })
        .where(
          and(
            eq(server.id, id),
            eq(server.userId, userId),
            eq(server.auth, CUSTOM_MCP_AUTH.OAUTH),
            ne(server.status, CUSTOM_MCP_STATUS.CONNECTED),
          ),
        )
        .returning({ id: server.id }),
    ),
});

const completeRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    state: Schema.String,
    tools: Schema.Unknown,
    at: Schema.Date,
    ...SealedRequestFields,
  }),
  Result: IdRowSchema,
  execute: ({ id, state, tools, at, ...sealed }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({
          ...sealed,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          tools,
          toolsListedAt: at,
          state: null,
          stateHash: null,
          stateIssuedAt: null,
          updatedAt: at,
        })
        .where(and(eq(server.id, id), eq(server.stateHash, oauthStateHash(state))))
        .returning({ id: server.id }),
    ),
});

const endRow = SqlSchema.void({
  Request: Schema.String,
  execute: (state) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ state: null, stateHash: null, stateIssuedAt: null })
        .where(eq(server.stateHash, oauthStateHash(state))),
    ),
});

const findListed = SqlSchema.findAll({
  Request: Schema.String,
  Result: ListedRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          id: server.id,
          name: server.name,
          url: server.url,
          auth: server.auth,
          status: server.status,
          keyVersion: server.keyVersion,
          sealedDataKey: server.sealedDataKey,
          sealedCredential: server.sealedCredential,
          tools: server.tools,
          createdAt: server.createdAt,
        })
        .from(server)
        .where(eq(server.userId, userId))
        .orderBy(asc(server.name)),
    ),
});

const deleteDraft = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, name: Schema.String }),
  execute: ({ userId, name }) =>
    Database.use((db) =>
      db
        .delete(server)
        .where(
          and(
            eq(server.userId, userId),
            eq(server.name, name),
            eq(server.status, CUSTOM_MCP_STATUS.DRAFT),
          ),
        ),
    ),
});

const insertRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    name: Schema.String,
    url: Schema.String,
    auth: AuthSchema,
    status: StatusSchema,
    keyVersion: Schema.NullOr(Schema.Int),
    sealedDataKey: Schema.NullOr(Schema.String),
    sealedCredential: Schema.NullOr(Schema.String),
    tools: Schema.Unknown,
    at: Schema.Date,
    state: Schema.NullOr(Schema.String),
  }),
  Result: IdRowSchema,
  execute: ({ at, state, ...row }) =>
    Database.use((db) =>
      db
        .insert(server)
        .values({
          ...row,
          state: null,
          stateHash: state === null ? null : oauthStateHash(state),
          stateIssuedAt: state === null ? null : at,
          toolsListedAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing({ target: [server.userId, server.name] })
        .returning({ id: server.id }),
    ),
});

const renameRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    name: Schema.String,
    at: Schema.Date,
  }),
  Result: IdRowSchema,
  execute: ({ id, userId, name, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ name, updatedAt: at })
        .where(and(eq(server.id, id), eq(server.userId, userId)))
        .returning({ id: server.id }),
    ),
});

const replaceRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    name: Schema.String,
    url: Schema.String,
    auth: AuthSchema,
    status: StatusSchema,
    keyVersion: Schema.NullOr(Schema.Int),
    sealedDataKey: Schema.NullOr(Schema.String),
    sealedCredential: Schema.NullOr(Schema.String),
    tools: Schema.Unknown,
    at: Schema.Date,
    state: Schema.NullOr(Schema.String),
  }),
  Result: IdRowSchema,
  execute: ({ id, userId, at, state, ...row }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({
          ...row,
          state: null,
          stateHash: state === null ? null : oauthStateHash(state),
          stateIssuedAt: state === null ? null : at,
          toolsListedAt: at,
          updatedAt: at,
        })
        .where(and(eq(server.id, id), eq(server.userId, userId)))
        .returning({ id: server.id }),
    ),
});

const deleteRow = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, name: Schema.String }),
  Result: IdRowSchema,
  execute: ({ userId, name }) =>
    Database.use((db) =>
      db
        .delete(server)
        .where(and(eq(server.userId, userId), eq(server.name, name)))
        .returning({ id: server.id }),
    ),
});

export function listCustomMcpServers(
  userId: string,
): CustomMcpEffect<readonly ListedCustomMcpServer[]> {
  return Effect.map(findListed(userId), (rows) => rows.map(sealedOf));
}

export function addCustomMcpServer(added: NewCustomMcpServer): CustomMcpEffect<boolean> {
  const { sealed, state, ...row } = added;

  const inserted = Effect.map(
    insertRow({
      ...row,
      state: state ?? null,
      keyVersion: sealed?.keyVersion ?? null,
      sealedDataKey: sealed?.sealedDataKey ?? null,
      sealedCredential: sealed?.sealedCredential ?? null,
    }),
    (rows) => rows.length > 0,
  );

  if (added.status === CUSTOM_MCP_STATUS.DRAFT) return inserted;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.andThen(deleteDraft({ userId: added.userId, name: added.name }), inserted),
    ),
  );
}

export function renameCustomMcpServer(
  userId: string,
  id: string,
  renamed: { readonly name: string; readonly at: Date },
): CustomMcpEffect<boolean> {
  return Effect.map(renameRow({ userId, id, ...renamed }), (rows) => rows.length > 0);
}

export function replaceCustomMcpServer(replaced: NewCustomMcpServer): CustomMcpEffect<boolean> {
  const { sealed, state, ...row } = replaced;

  return Effect.map(
    replaceRow({
      ...row,
      state: state ?? null,
      keyVersion: sealed?.keyVersion ?? null,
      sealedDataKey: sealed?.sealedDataKey ?? null,
      sealedCredential: sealed?.sealedCredential ?? null,
    }),
    (rows) => rows.length > 0,
  );
}

export function removeCustomMcpServer(userId: string, name: string): CustomMcpEffect<boolean> {
  return Effect.map(deleteRow({ userId, name }), (rows) => rows.length > 0);
}

export function readCustomMcpServer(
  userId: string,
  name: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findHeld({ userId, name }), (rows) =>
    rows[0] === undefined ? undefined : heldOf(rows[0]),
  );
}

export function readCustomMcpSignIn(
  state: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findSignIn(state), (rows) =>
    rows[0] === undefined ? undefined : heldOf(rows[0]),
  );
}

export interface CustomMcpSignIn {
  readonly state: string;
  readonly sealed: SealedCustomMcpCredential;
  readonly at: Date;
}

export function beginCustomMcpSignIn(
  userId: string,
  id: string,
  signIn: CustomMcpSignIn,
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(beginRow({ id, userId, ...rest, ...sealed }), (rows) => rows.length > 0);
}

export function completeCustomMcpSignIn(
  id: string,
  signIn: CustomMcpSignIn & { readonly tools: unknown },
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(completeRow({ id, ...rest, ...sealed }), (rows) => rows.length > 0);
}

export function endCustomMcpSignIn(state: string): CustomMcpEffect<void> {
  return endRow(state);
}

const ConnectedRowSchema = Schema.Struct({
  ...HeldRowSchema.fields,
  tools: Schema.Unknown,
});

export interface ConnectedCustomMcpServer extends HeldCustomMcpServer {
  readonly tools: unknown;
}

const findConnected = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, name: Schema.optionalKey(Schema.String) }),
  Result: ConnectedRowSchema,
  execute: ({ userId, name }) =>
    Database.use((db) =>
      db
        .select({ ...HELD_COLUMNS, tools: server.tools })
        .from(server)
        .where(
          and(
            eq(server.userId, userId),
            eq(server.status, CUSTOM_MCP_STATUS.CONNECTED),
            name === undefined ? undefined : eq(server.name, name),
          ),
        )
        .orderBy(asc(server.name)),
    ),
});

function sameConnection(id: string, url: string, read: string | null) {
  return and(
    eq(server.id, id),
    eq(server.url, url),
    eq(server.status, CUSTOM_MCP_STATUS.CONNECTED),
    sql`${server.sealedCredential} is not distinct from ${read}`,
  );
}

const ReadCredentialSchema = Schema.NullOr(Schema.String);

const keepTools = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    read: ReadCredentialSchema,
    tools: Schema.Unknown,
    at: Schema.Date,
  }),
  execute: ({ id, url, read, tools, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ tools, toolsListedAt: at })
        .where(sameConnection(id, url, read)),
    ),
});

const keepGrant = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    read: ReadCredentialSchema,
    at: Schema.Date,
    ...SealedRequestFields,
  }),
  execute: ({ id, url, read, at, ...sealed }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ ...sealed, updatedAt: at })
        .where(sameConnection(id, url, read)),
    ),
});

const expireRow = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    read: ReadCredentialSchema,
    at: Schema.Date,
  }),
  execute: ({ id, url, read, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ status: CUSTOM_MCP_STATUS.EXPIRED, updatedAt: at })
        .where(sameConnection(id, url, read)),
    ),
});

function connectedOf(row: typeof ConnectedRowSchema.Type): ConnectedCustomMcpServer {
  const { tools, ...held } = row;

  return { ...heldOf(held), tools };
}

export function listConnectedCustomMcpServers(
  userId: string,
): CustomMcpEffect<readonly ConnectedCustomMcpServer[]> {
  return Effect.map(findConnected({ userId }), (rows) => rows.map(connectedOf));
}

export function readConnectedCustomMcpServer(
  userId: string,
  name: string,
): CustomMcpEffect<ConnectedCustomMcpServer | undefined> {
  return Effect.map(findConnected({ userId, name }), (rows) =>
    rows[0] === undefined ? undefined : connectedOf(rows[0]),
  );
}

export interface CustomMcpConnection {
  readonly id: string;
  readonly url: string;
  readonly sealed: SealedCustomMcpCredential | undefined;
}

function readOf(connection: CustomMcpConnection) {
  return {
    id: connection.id,
    url: connection.url,
    read: connection.sealed?.sealedCredential ?? null,
  };
}

export function keepCustomMcpTools(
  connection: CustomMcpConnection,
  kept: { readonly tools: unknown; readonly at: Date },
): CustomMcpEffect<void> {
  return keepTools({ ...readOf(connection), ...kept });
}

export function keepCustomMcpGrant(
  connection: CustomMcpConnection,
  sealed: SealedCustomMcpCredential,
  at: Date,
): CustomMcpEffect<void> {
  return keepGrant({ ...readOf(connection), at, ...sealed });
}

export function expireCustomMcpServer(
  connection: CustomMcpConnection,
  at: Date,
): CustomMcpEffect<void> {
  return expireRow({ ...readOf(connection), at });
}
