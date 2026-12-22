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
import { customMcpServer as server } from "../schemas/custom-mcp-server.js";
import { InstantColumnSchema } from "./columns.js";
import type { SealedCustomMcpCredential } from "./provider-key-seal.js";

type CustomMcpEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface CustomMcpOwner {
  readonly organizationId: string;
  readonly userId: string;
}

const OwnerFields = { organizationId: Schema.String, userId: Schema.String } as const;

function ownedBy(owner: CustomMcpOwner) {
  return and(eq(server.organizationId, owner.organizationId), eq(server.userId, owner.userId));
}

const AuthSchema = Schema.Literals(Object.values(CUSTOM_MCP_AUTH));

const StatusSchema = Schema.Literals(Object.values(CUSTOM_MCP_STATUS));

const ListedRowSchema = Schema.Struct({
  name: Schema.String,
  url: Schema.String,
  auth: AuthSchema,
  status: StatusSchema,
  tools: Schema.Unknown,
  createdAt: InstantColumnSchema,
});

export type ListedCustomMcpServer = typeof ListedRowSchema.Type;

export interface NewCustomMcpServer extends CustomMcpOwner {
  readonly id: string;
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
  sealedServerId: Schema.String,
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
  readonly sealedServerId: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  readonly stateIssuedAt: Date | undefined;
}

function heldOf(row: typeof HeldRowSchema.Type): HeldCustomMcpServer {
  const { keyVersion, sealedDataKey, sealedCredential, stateIssuedAt, ...rest } = row;

  return {
    ...rest,
    sealed:
      keyVersion === null || sealedDataKey === null || sealedCredential === null
        ? undefined
        : { keyVersion, sealedDataKey, sealedCredential },
    stateIssuedAt: stateIssuedAt ?? undefined,
  };
}

const HELD_COLUMNS = {
  id: server.id,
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

const findHeld = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerFields, name: Schema.String }),
  Result: HeldRowSchema,
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .select(HELD_COLUMNS)
        .from(server)
        .where(and(ownedBy(owner), eq(server.name, name))),
    ),
});

const findSignIn = SqlSchema.findAll({
  Request: Schema.String,
  Result: HeldRowSchema,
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

const findListed = SqlSchema.findAll({
  Request: Schema.Struct(OwnerFields),
  Result: ListedRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select({
          name: server.name,
          url: server.url,
          auth: server.auth,
          status: server.status,
          tools: server.tools,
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
          sealedServerId: row.id,
          state,
          stateIssuedAt: state === null ? null : at,
          toolsListedAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing({ target: [server.organizationId, server.userId, server.name] })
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
  return findListed({ organizationId: owner.organizationId, userId: owner.userId });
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
      Effect.andThen(
        deleteDraft({
          organizationId: added.organizationId,
          userId: added.userId,
          name: added.name,
        }),
        inserted,
      ),
    ),
  );
}

export function removeCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<boolean> {
  return Effect.map(
    deleteRow({ organizationId: owner.organizationId, userId: owner.userId, name }),
    (rows) => rows.length > 0,
  );
}

export function readCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(
    findHeld({ organizationId: owner.organizationId, userId: owner.userId, name }),
    (rows) => (rows[0] === undefined ? undefined : heldOf(rows[0])),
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
  const { organizationId, userId } = owner;

  return Effect.map(
    beginRow({ id, organizationId, userId, ...rest, ...sealed }),
    (rows) => rows.length > 0,
  );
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
  Request: Schema.Struct({ ...OwnerFields, name: Schema.optionalKey(Schema.String) }),
  Result: ConnectedRowSchema,
  execute: ({ name, ...owner }) =>
    Database.use((db) =>
      db
        .select({ ...HELD_COLUMNS, tools: server.tools })
        .from(server)
        .where(
          and(
            ownedBy(owner),
            eq(server.status, CUSTOM_MCP_STATUS.CONNECTED),
            name === undefined ? undefined : eq(server.name, name),
          ),
        )
        .orderBy(asc(server.name)),
    ),
});

function sameConnection(id: string, read: string | null) {
  return and(
    eq(server.id, id),
    eq(server.status, CUSTOM_MCP_STATUS.CONNECTED),
    sql`${server.sealedCredential} is not distinct from ${read}`,
  );
}

const ReadCredentialSchema = Schema.NullOr(Schema.String);

const keepTools = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    read: ReadCredentialSchema,
    tools: Schema.Unknown,
    at: Schema.Date,
  }),
  execute: ({ id, read, tools, at }) =>
    Database.use((db) =>
      db.update(server).set({ tools, toolsListedAt: at }).where(sameConnection(id, read)),
    ),
});

const keepGrant = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    read: ReadCredentialSchema,
    at: Schema.Date,
    ...SealedRequestFields,
  }),
  execute: ({ id, read, at, ...sealed }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ ...sealed, updatedAt: at })
        .where(sameConnection(id, read)),
    ),
});

const expireRow = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, read: ReadCredentialSchema, at: Schema.Date }),
  execute: ({ id, read, at }) =>
    Database.use((db) =>
      db
        .update(server)
        .set({ status: CUSTOM_MCP_STATUS.EXPIRED, updatedAt: at })
        .where(sameConnection(id, read)),
    ),
});

function connectedOf(row: typeof ConnectedRowSchema.Type): ConnectedCustomMcpServer {
  const { tools, ...held } = row;

  return { ...heldOf(held), tools };
}

export function listConnectedCustomMcpServers(
  owner: CustomMcpOwner,
): CustomMcpEffect<readonly ConnectedCustomMcpServer[]> {
  return Effect.map(
    findConnected({ organizationId: owner.organizationId, userId: owner.userId }),
    (rows) => rows.map(connectedOf),
  );
}

export function readConnectedCustomMcpServer(
  owner: CustomMcpOwner,
  name: string,
): CustomMcpEffect<ConnectedCustomMcpServer | undefined> {
  return Effect.map(
    findConnected({ organizationId: owner.organizationId, userId: owner.userId, name }),
    (rows) => (rows[0] === undefined ? undefined : connectedOf(rows[0])),
  );
}

export interface CustomMcpConnection {
  readonly id: string;
  readonly sealed: SealedCustomMcpCredential | undefined;
}

function readOf(connection: CustomMcpConnection) {
  return { id: connection.id, read: connection.sealed?.sealedCredential ?? null };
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
