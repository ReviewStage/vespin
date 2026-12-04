/**
 * custom-mcp-server-store.ts -- a member's own MCP servers: list them, add one, remove one, and carry one's OAuth sign-in through the browser.
 *
 * Every function is an effect over the ambient `SqlClient`, keyed by the
 * member, so no member reads, adds over, or removes another's servers. A
 * credential goes in sealed (`provider-key-seal.ts`'s
 * `sealCustomMcpCredential`) under the row's own id, which its caller mints
 * before it seals, and the list never hands it back. An OAuth sign-in is
 * found again by its state alone, the one value its callback carries back,
 * which a completed or ended sign-in clears so it settles once.
 */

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

/** One server as the list answers it: never its credential. */
export type ListedCustomMcpServer = typeof ListedRowSchema.Type;

/** One server an add writes: its row id, which its credential's seal binds, and what it holds. */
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
  /** The OAuth sign-in it begins as it is added, which waits on the browser from `at`. */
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

/** One server as the service reaches it: its row and its credential, sealed. */
export interface HeldCustomMcpServer {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly url: string;
  readonly auth: CustomMcpAuth;
  readonly status: CustomMcpStatus;
  readonly sealed: SealedCustomMcpCredential | undefined;
  /** When the OAuth sign-in under way began; none when none is. */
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
        .set({ ...sealed, state, stateIssuedAt: at, updatedAt: at })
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
  Request: Schema.String,
  Result: ListedRowSchema,
  execute: (userId) =>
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
          state,
          stateIssuedAt: state === null ? null : at,
          toolsListedAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing({ target: [server.userId, server.name] })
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

/** The member's servers in name order, none with its credential. */
export function listCustomMcpServers(
  userId: string,
): CustomMcpEffect<readonly ListedCustomMcpServer[]> {
  return findListed(userId);
}

/**
 * The server added for its member, answering false where they already keep
 * one of its name. A server that is no draft replaces a draft of its name an
 * agent left, in the same transaction, so the draft is never lost without
 * the server standing in its place.
 */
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

/** The member's server of that name removed, answering whether one stood. */
export function removeCustomMcpServer(userId: string, name: string): CustomMcpEffect<boolean> {
  return Effect.map(deleteRow({ userId, name }), (rows) => rows.length > 0);
}

/** The member's server of that name, its credential sealed; none where they keep none of that name. */
export function readCustomMcpServer(
  userId: string,
  name: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findHeld({ userId, name }), (rows) =>
    rows[0] === undefined ? undefined : heldOf(rows[0]),
  );
}

/** The server whose OAuth sign-in carries this state; none where no sign-in under way does. */
export function readCustomMcpSignIn(
  state: string,
): CustomMcpEffect<HeldCustomMcpServer | undefined> {
  return Effect.map(findSignIn(state), (rows) =>
    rows[0] === undefined ? undefined : heldOf(rows[0]),
  );
}

/** One OAuth sign-in to a member's server: its state, what its row then seals, and when. */
export interface CustomMcpSignIn {
  readonly state: string;
  readonly sealed: SealedCustomMcpCredential;
  readonly at: Date;
}

/**
 * An OAuth sign-in begun again on the member's server of that row, its
 * credential sealed under that row's id: one waiting on its first sign-in
 * or one whose grant expired, never one that is connected. Answers whether
 * such a server stood.
 */
export function beginCustomMcpSignIn(
  userId: string,
  id: string,
  signIn: CustomMcpSignIn,
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(beginRow({ id, userId, ...rest, ...sealed }), (rows) => rows.length > 0);
}

/**
 * The sign-in under way on that row completed: its grant sealed, the tools
 * its server then listed, and the server connected. Answers false where
 * that sign-in no longer stands, ended, completed, or begun again since.
 */
export function completeCustomMcpSignIn(
  id: string,
  signIn: CustomMcpSignIn & { readonly tools: unknown },
): CustomMcpEffect<boolean> {
  const { sealed, ...rest } = signIn;

  return Effect.map(completeRow({ id, ...rest, ...sealed }), (rows) => rows.length > 0);
}

/** The sign-in that carries this state ended, so its callback settles it no more. */
export function endCustomMcpSignIn(state: string): CustomMcpEffect<void> {
  return endRow(state);
}

const ConnectedRowSchema = Schema.Struct({
  ...HeldRowSchema.fields,
  tools: Schema.Unknown,
});

/** One server an agent may be handed: connected, its credential sealed, and the tools it last listed. */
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

/** The row still connected and holding the credential a call read, so a write after the call never lands on a newer sign-in's. */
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

/** The member's connected servers in name order, each an agent of theirs may be handed. */
export function listConnectedCustomMcpServers(
  userId: string,
): CustomMcpEffect<readonly ConnectedCustomMcpServer[]> {
  return Effect.map(findConnected({ userId }), (rows) => rows.map(connectedOf));
}

/** The member's connected server of that name; none where they keep none connected. */
export function readConnectedCustomMcpServer(
  userId: string,
  name: string,
): CustomMcpEffect<ConnectedCustomMcpServer | undefined> {
  return Effect.map(findConnected({ userId, name }), (rows) =>
    rows[0] === undefined ? undefined : connectedOf(rows[0]),
  );
}

/** One write after a call to a connected server: the row, and the credential the call read from it, which the write requires still stand. */
export interface CustomMcpConnection {
  readonly id: string;
  readonly sealed: SealedCustomMcpCredential | undefined;
}

function readOf(connection: CustomMcpConnection) {
  return { id: connection.id, read: connection.sealed?.sealedCredential ?? null };
}

/** The tools a server listed during a call, kept for the agents it is handed, unless its member connected it again since. */
export function keepCustomMcpTools(
  connection: CustomMcpConnection,
  kept: { readonly tools: unknown; readonly at: Date },
): CustomMcpEffect<void> {
  return keepTools({ ...readOf(connection), ...kept });
}

/** A connected OAuth server's grant, refreshed, sealed again, unless another call refreshed it or its member signed in again since. */
export function keepCustomMcpGrant(
  connection: CustomMcpConnection,
  sealed: SealedCustomMcpCredential,
  at: Date,
): CustomMcpEffect<void> {
  return keepGrant({ ...readOf(connection), at, ...sealed });
}

/** A connected OAuth server whose grant no longer refreshes, which no agent is handed until its member signs in again; unless its grant changed since it was read. */
export function expireCustomMcpServer(
  connection: CustomMcpConnection,
  at: Date,
): CustomMcpEffect<void> {
  return expireRow({ ...readOf(connection), at });
}
