import { Database } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { toolsHashOf } from "@repo/database/models/tools-hash";
import { integrationConnection } from "@repo/database/schemas/integration";
import { and, eq, isNotNull, isNull, lte, or } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import type { IntegrationStoreEffect } from "./integration-store.js";
import { INTEGRATION_GRANT_HOLDER, type IntegrationGrantRef } from "./integration-token.js";
import { type McpToolSchema, McpToolSchemaSchema } from "./mcp-tools.js";

export interface StoredTools {
  readonly tools: readonly McpToolSchema[];
  readonly listedAt: Date;
}

const ToolsSchema = Schema.Array(McpToolSchemaSchema);

const decodeTools = Schema.decodeUnknownOption(ToolsSchema);

const StoredRowSchema = Schema.Struct({
  tools: Schema.Unknown,
  toolsListedAt: Schema.NullOr(InstantColumnSchema),
});

const AccountGrantSchema = Schema.Struct({
  userId: Schema.String,
  connectionName: Schema.String,
  connectSubject: Schema.String,
});

function ofAccountGrant({
  userId,
  connectionName,
  connectSubject,
}: typeof AccountGrantSchema.Type) {
  return and(
    eq(integrationConnection.userId, userId),
    eq(integrationConnection.connectionName, connectionName),
    eq(integrationConnection.connectSubject, connectSubject),
    eq(integrationConnection.status, INTEGRATION_ROW_STATUS.CONNECTED),
  );
}

const findAccountTools = SqlSchema.findOneOption({
  Request: AccountGrantSchema,
  Result: StoredRowSchema,
  execute: (grant) =>
    Database.use((db) =>
      db
        .select({
          tools: integrationConnection.tools,
          toolsListedAt: integrationConnection.toolsListedAt,
        })
        .from(integrationConnection)
        .where(ofAccountGrant(grant)),
    ),
});

const ListingSchema = Schema.Struct({
  ...AccountGrantSchema.fields,
  toolsHash: Schema.String,
  from: Schema.Date,
});

function noNewerListing({ from, ...grant }: Omit<typeof ListingSchema.Type, "toolsHash">) {
  return and(
    ofAccountGrant(grant),
    lte(integrationConnection.connectedAt, from),
    or(isNull(integrationConnection.toolsListedAt), lte(integrationConnection.toolsListedAt, from)),
  );
}

const touchAccountTools = SqlSchema.findAll({
  Request: ListingSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ toolsHash, ...listing }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ toolsListedAt: listing.from })
        .where(
          and(
            noNewerListing(listing),
            isNotNull(integrationConnection.tools),
            eq(integrationConnection.toolsHash, toolsHash),
          ),
        )
        .returning({ id: integrationConnection.id }),
    ),
});

const updateAccountTools = SqlSchema.void({
  Request: Schema.Struct({ ...ListingSchema.fields, tools: ToolsSchema }),
  execute: ({ tools, toolsHash, ...listing }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ tools: keptOf(tools), toolsHash, toolsListedAt: listing.from })
        .where(noNewerListing(listing)),
    ),
});

function keptOf(tools: readonly McpToolSchema[]): readonly McpToolSchema[] | null {
  return tools.length === 0 ? null : tools;
}

const storedOf = Option.match({
  onNone: (): StoredTools | undefined => undefined,
  onSome: ({ tools, toolsListedAt }: typeof StoredRowSchema.Type): StoredTools | undefined => {
    const read = Option.getOrUndefined(decodeTools(tools));

    return read === undefined || toolsListedAt === null
      ? undefined
      : { tools: read, listedAt: toolsListedAt };
  },
});

export function readStoredTools(
  grant: IntegrationGrantRef,
): IntegrationStoreEffect<StoredTools | undefined> {
  switch (grant.holder) {
    case INTEGRATION_GRANT_HOLDER.ACCOUNT:
      return Effect.map(findAccountTools(grant), storedOf);
    case INTEGRATION_GRANT_HOLDER.SIGN_IN:
      return Effect.succeed(undefined);
  }
}

export function storeTools(
  grant: IntegrationGrantRef,
  tools: readonly McpToolSchema[],
  from: Date,
): IntegrationStoreEffect<void> {
  switch (grant.holder) {
    case INTEGRATION_GRANT_HOLDER.ACCOUNT: {
      const listing = {
        userId: grant.userId,
        connectionName: grant.connectionName,
        connectSubject: grant.connectSubject,
        toolsHash: toolsHashOf(tools),
        from,
      };

      return Effect.flatMap(touchAccountTools(listing), (touched) =>
        touched.length > 0 ? Effect.void : updateAccountTools({ ...listing, tools }),
      );
    }

    case INTEGRATION_GRANT_HOLDER.SIGN_IN:
      return Effect.void;
  }
}
