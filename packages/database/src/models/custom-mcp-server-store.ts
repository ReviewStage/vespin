import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAuth,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import { and, asc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import { customMcpServer as server } from "../schemas/custom-mcp-server.js";
import type { SealedCustomMcpCredential } from "./provider-key-seal.js";
import { toolsHashOf } from "./tools-hash.js";

type CustomMcpEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface CustomMcpOwner {
  readonly organizationId: string;
  readonly userId: string;
}

const OwnerFields = { organizationId: Schema.String, userId: Schema.String } as const;

function ownedBy({ organizationId, userId }: CustomMcpOwner) {
  return and(eq(server.organizationId, organizationId), eq(server.userId, userId));
}

const AuthSchema = Schema.Literals(Object.values(CUSTOM_MCP_AUTH));

const StatusSchema = Schema.Literals(Object.values(CUSTOM_MCP_STATUS));

export interface ListedCustomMcpServer {
  readonly id: string;
  readonly sealedServerId: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly toolCount: number;
  readonly createdAt: Date;
}

export interface NewCustomMcpServer {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly tools: readonly unknown[];
  readonly at: Date;
  readonly state?: string;
}

const ToolsSchema = Schema.Array(Schema.Unknown);

const IdRowSchema = Schema.Struct({ id: Schema.String });

export interface HeldCustomMcpServer extends CustomMcpOwner {
  readonly id: string;
  readonly sealedServerId: string;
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

function heldOf(row: RowOf<typeof findHeld>): HeldCustomMcpServer {
  const { stateIssuedAt, ...rest } = sealedOf(row);

  return { ...rest, stateIssuedAt: stateIssuedAt ?? undefined };
}

const HELD_COLUMNS = {
  id: server.id,
  organizationId: server.organizationId,
  userId: server.userId,
  sealedServerId: server.sealedServerId,
  name: server.name,
  url: server.url,
  auth: server.auth,
  status: server.status,
  keyVersion: server.keyVersion,
  sealedDataKey: server.sealedDataKey,
  sealedCredential: server.sealedCredential,
  stateIssuedAt: server.stateIssuedAt,
};

const findHeld = findRows({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.String }),
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .select(HELD_COLUMNS)
        .from(server)
        .where(and(ownedBy(owner), eq(server.name, name))),
    ),
});

const findSignIn = findRows({
  Request: Schema.String,
  execute: (state) =>
    Database.use((db) => db.select(HELD_COLUMNS).from(server).where(eq(server.state, state))),
});

const SealedRequestFields = {
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedCredential: Schema.String,
} as const;

const beginRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    ...OwnerFields,
    state: Schema.String,
    at: Schema.Date,
    ...SealedRequestFields,
  }),
  Result: IdRowSchema,
  execute: ({ id, organizationId, userId, state, at, ...sealed }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ ...sealed, state, stateIssuedAt: at, updatedAt: at })
        .where(
          and(
            eq(server.id, id),
            ownedBy({ organizationId, userId }),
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
    tools: ToolsSchema,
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
          toolsHash: toolsHashOf(tools),
          toolsListedAt: at,
          state: null,
          stateIssuedAt: null,
          updatedAt: at,
        })
        .where(and(eq(server.id, id), eq(server.state, state)))
        .returning({ id: server.id }),
    ),
});

const endRow = SqlSchema.void({
  Request: Schema.String,
  execute: (state) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ state: null, stateIssuedAt: null })
        .where(and(isNotNull(server.state), eq(server.state, state))),
    ),
});

const findListed = findRows({
  Request: Schema.Struct(OwnerFields),
  execute: (owner) =>
    Database.use((db) =>
      db
        .select({
          id: server.id,
          sealedServerId: server.sealedServerId,
          name: server.name,
          url: server.url,
          auth: server.auth,
          status: server.status,
          keyVersion: server.keyVersion,
          sealedDataKey: server.sealedDataKey,
          sealedCredential: server.sealedCredential,
          toolCount: sql<number>`jsonb_array_length(${server.tools})`,
          createdAt: server.createdAt,
        })
        .from(server)
        .where(ownedBy(owner))
        .orderBy(asc(server.name)),
    ),
});

const deleteDraft = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.String }),
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .delete(server)
        .where(
          and(ownedBy(owner), eq(server.name, name), eq(server.status, CUSTOM_MCP_STATUS.DRAFT)),
        ),
    ),
});

const insertRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    ...OwnerFields,
    name: Schema.String,
    url: Schema.String,
    auth: AuthSchema,
    status: StatusSchema,
    keyVersion: Schema.NullOr(Schema.Int),
    sealedDataKey: Schema.NullOr(Schema.String),
    sealedCredential: Schema.NullOr(Schema.String),
    tools: ToolsSchema,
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
          sealedServerId: row.id,
          state,
          stateIssuedAt: state === null ? null : at,
          toolsHash: toolsHashOf(row.tools),
          toolsListedAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing({ target: [server.organizationId, server.userId, server.name] })
        .returning({ id: server.id }),
    ),
});

const renameRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    ...OwnerFields,
    name: Schema.String,
    at: Schema.Date,
  }),
  Result: IdRowSchema,
  execute: ({ id, name, at, ...owner }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ name, updatedAt: at })
        .where(and(eq(server.id, id), ownedBy(owner)))
        .returning({ id: server.id }),
    ),
});

const replaceRow = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    ...OwnerFields,
    name: Schema.String,
    url: Schema.String,
    auth: AuthSchema,
    status: StatusSchema,
    keyVersion: Schema.NullOr(Schema.Int),
    sealedDataKey: Schema.NullOr(Schema.String),
    sealedCredential: Schema.NullOr(Schema.String),
    tools: ToolsSchema,
    at: Schema.Date,
    state: Schema.NullOr(Schema.String),
  }),
  Result: IdRowSchema,
  execute: ({ id, organizationId, userId, at, state, ...row }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({
          ...row,
          state,
          stateIssuedAt: state === null ? null : at,
          toolsHash: toolsHashOf(row.tools),
          toolsListedAt: at,
          updatedAt: at,
        })
        .where(and(eq(server.id, id), ownedBy({ organizationId, userId })))
        .returning({ id: server.id }),
    ),
});

const deleteRow = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.String }),
  Result: IdRowSchema,
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .delete(server)
        .where(and(ownedBy(owner), eq(server.name, name)))
        .returning({ id: server.id }),
    ),
});

export function listCustomMcpServers(
  owner: CustomMcpOwner,
): CustomMcpEffect<readonly ListedCustomMcpServer[]> {
  return Effect.map(findListed(owner), (rows) => rows.map(sealedOf));
}

export function addCustomMcpServer(
  owner: CustomMcpOwner,
  added: NewCustomMcpServer,
): CustomMcpEffect<boolean> {
  const { sealed, state, ...row } = added;

  const inserted = Effect.map(
    insertRow({
      ...row,
      ...owner,
      state: state ?? null,
      keyVersion: sealed?.keyVersion ?? null,
      sealedDataKey: sealed?.sealedDataKey ?? null,
      sealedCredential: sealed?.sealedCredential ?? null,
    }),
    (rows) => rows.length > 0,
  );

  if (added.status === CUSTOM_MCP_STATUS.DRAFT) return inserted;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.andThen(deleteDraft({ ...owner, name: added.name }), inserted)),
  );
}

export function renameCustomMcpServer(
  owner: CustomMcpOwner,
  id: string,
  renamed: { readonly name: string; readonly at: Date },
): CustomMcpEffect<boolean> {
  return Effect.map(renameRow({ ...owner, id, ...renamed }), (rows) => rows.length > 0);
}

export function replaceCustomMcpServer(
  owner: CustomMcpOwner,
  replaced: NewCustomMcpServer,
): CustomMcpEffect<boolean> {
  const { sealed, state, ...row } = replaced;

  return Effect.map(
    replaceRow({
      ...row,
      ...owner,
      state: state ?? null,
      keyVersion: sealed?.keyVersion ?? null,
      sealedDataKey: sealed?.sealedDataKey ?? null,
      sealedCredential: sealed?.sealedCredential ?? null,
    }),
    (rows) => rows.length > 0,
  );
}

export function removeCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<boolean> {
  return Effect.map(deleteRow({ ...owner, name }), (rows) => rows.length > 0);
}

export function readCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findHeld({ ...owner, name }), (rows) =>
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
  owner: CustomMcpOwner,
  id: string,
  signIn: CustomMcpSignIn,
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(beginRow({ id, ...owner, ...rest, ...sealed }), (rows) => rows.length > 0);
}

export function completeCustomMcpSignIn(
  id: string,
  signIn: CustomMcpSignIn & { readonly tools: readonly unknown[] },
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(completeRow({ id, ...rest, ...sealed }), (rows) => rows.length > 0);
}

export function endCustomMcpSignIn(state: string): CustomMcpEffect<void> {
  return endRow(state);
}

function ofConnected(owner: CustomMcpOwner, name: string | undefined) {
  return and(
    ownedBy(owner),
    eq(server.status, CUSTOM_MCP_STATUS.CONNECTED),
    name === undefined ? undefined : eq(server.name, name),
  );
}

const findConnected = findRows({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.optionalKey(Schema.String) }),
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .select(HELD_COLUMNS)
        .from(server)
        .where(ofConnected(owner, name))
        .orderBy(asc(server.name)),
    ),
});

const findConnectedTools = findRows({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.String }),
  decode: { tools: Schema.Unknown },
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db.select({ tools: server.tools }).from(server).where(ofConnected(owner, name)),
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

const touchTools = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    read: ReadCredentialSchema,
    toolsHash: Schema.String,
    at: Schema.Date,
  }),
  Result: IdRowSchema,
  execute: ({ id, url, read, toolsHash, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ toolsListedAt: at })
        .where(and(sameConnection(id, url, read), eq(server.toolsHash, toolsHash)))
        .returning({ id: server.id }),
    ),
});

const keepTools = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    read: ReadCredentialSchema,
    toolsHash: Schema.String,
    tools: ToolsSchema,
    at: Schema.Date,
  }),
  execute: ({ id, url, read, toolsHash, tools, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ tools, toolsHash, toolsListedAt: at })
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

export function listConnectedCustomMcpServers(
  owner: CustomMcpOwner,
): CustomMcpEffect<readonly HeldCustomMcpServer[]> {
  return Effect.map(findConnected({ ...owner }), (rows) => rows.map(heldOf));
}

export function readConnectedCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findConnected({ ...owner, name }), (rows) =>
    rows[0] === undefined ? undefined : heldOf(rows[0]),
  );
}

export function readConnectedCustomMcpTools(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<unknown> {
  return Effect.map(findConnectedTools({ ...owner, name }), (rows) => rows[0]?.tools);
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
  kept: { readonly tools: readonly unknown[]; readonly at: Date },
): CustomMcpEffect<void> {
  const { tools, at } = kept;
  const read = { ...readOf(connection), toolsHash: toolsHashOf(tools), at };

  return Effect.flatMap(touchTools(read), (touched) =>
    touched.length > 0 ? Effect.void : keepTools({ ...read, tools }),
  );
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
