/**
 * custom-mcp-server-store.ts -- a member's own MCP servers: list them, add one, and remove one.
 *
 * Every function is an effect over the ambient `SqlClient`, keyed by the
 * member, so no member reads, adds over, or removes another's servers. A
 * credential goes in sealed (`provider-key-seal.ts`'s
 * `sealCustomMcpCredential`) under the row's own id, which its caller mints
 * before it seals, and the list never hands it back.
 */

import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAuth,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import { and, asc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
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
}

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

const IdRowSchema = Schema.Struct({ id: Schema.String });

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
  }),
  Result: IdRowSchema,
  execute: ({ at, ...row }) =>
    Database.use((db) =>
      db
        .insert(server)
        .values({
          ...row,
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

/** The server added for its member, answering false where they already keep one of its name. */
export function addCustomMcpServer(added: NewCustomMcpServer): CustomMcpEffect<boolean> {
  const { sealed, ...row } = added;

  return Effect.map(
    insertRow({
      ...row,
      keyVersion: sealed?.keyVersion ?? null,
      sealedDataKey: sealed?.sealedDataKey ?? null,
      sealedCredential: sealed?.sealedCredential ?? null,
    }),
    (rows) => rows.length > 0,
  );
}

/** The member's server of that name removed, answering whether one stood. */
export function removeCustomMcpServer(userId: string, name: string): CustomMcpEffect<boolean> {
  return Effect.map(deleteRow({ userId, name }), (rows) => rows.length > 0);
}
