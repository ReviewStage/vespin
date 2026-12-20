import { randomUUID } from "node:crypto";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { TXID_RETURNING, TxidRowSchema } from "@repo/database/core/txid";
import {
  INTEGRATION_ROW_STATUS,
  type IntegrationRowStatus,
} from "@repo/database/integration-vocabulary";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { integrationConnection } from "@repo/database/schemas/integration";
import {
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationProviderSchema,
} from "@repo/features/integration-wire";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

export type IntegrationStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface IntegrationOwner {
  readonly organizationId: string;
  readonly userId: string;
}

export interface IntegrationConnectionRow {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly provider: IntegrationProvider;
  readonly connectSubject: string;
  readonly connectionName: string;
  readonly label: string | undefined;
  readonly status: IntegrationRowStatus;
  readonly state: string | undefined;
  readonly stateIssuedAt: Date | undefined;
  readonly connectedAt: Date | undefined;
}

export interface IntegrationAccountKey {
  readonly provider: IntegrationProvider;
  readonly connectionName: string;
  readonly connectSubject: string;
}

const { PENDING, CONNECTED, EXPIRED } = INTEGRATION_ROW_STATUS;

const INTEGRATION_ROW_MOVES: Readonly<
  Record<IntegrationRowStatus, readonly IntegrationRowStatus[]>
> = {
  [PENDING]: [CONNECTED],
  [CONNECTED]: [CONNECTED, EXPIRED],
  [EXPIRED]: [CONNECTED],
};

function movesTo(to: IntegrationRowStatus) {
  const from = Object.values(INTEGRATION_ROW_STATUS).filter((status) =>
    INTEGRATION_ROW_MOVES[status].includes(to),
  );

  return inArray(integrationConnection.status, from);
}

const IntegrationRowSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  userId: Schema.String,
  provider: integrationProviderSchema,
  connectSubject: Schema.String,
  connectionName: Schema.String,
  label: Schema.NullOr(Schema.String),
  status: Schema.Literals(Object.values(INTEGRATION_ROW_STATUS)),
  state: Schema.NullOr(Schema.String),
  stateIssuedAt: Schema.NullOr(InstantColumnSchema),
  connectedAt: Schema.NullOr(InstantColumnSchema),
});

const ROW_COLUMNS = {
  id: integrationConnection.id,
  organizationId: integrationConnection.organizationId,
  userId: integrationConnection.userId,
  provider: integrationConnection.provider,
  connectSubject: integrationConnection.connectSubject,
  connectionName: integrationConnection.connectionName,
  label: integrationConnection.label,
  status: integrationConnection.status,
  state: integrationConnection.state,
  stateIssuedAt: integrationConnection.stateIssuedAt,
  connectedAt: integrationConnection.connectedAt,
};

function rowOf(row: typeof IntegrationRowSchema.Type): IntegrationConnectionRow {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    provider: row.provider,
    connectSubject: row.connectSubject,
    connectionName: row.connectionName,
    label: row.label ?? undefined,
    status: row.status,
    state: row.state ?? undefined,
    stateIssuedAt: row.stateIssuedAt ?? undefined,
    connectedAt: row.connectedAt ?? undefined,
  };
}

const OwnerFields = { organizationId: Schema.String, userId: Schema.String };

const OwnerSchema = Schema.Struct(OwnerFields);

const AccountSchema = Schema.Struct({ ...OwnerFields, connectionName: Schema.String });

function ofOwner({ organizationId, userId }: IntegrationOwner) {
  return and(
    eq(integrationConnection.organizationId, organizationId),
    eq(integrationConnection.userId, userId),
  );
}

function ofAccount({ connectionName, ...owner }: typeof AccountSchema.Type) {
  return and(ofOwner(owner), eq(integrationConnection.connectionName, connectionName));
}

const findByAccount = SqlSchema.findOneOption({
  Request: AccountSchema,
  Result: IntegrationRowSchema,
  execute: (account) =>
    Database.use((db) =>
      db.select(ROW_COLUMNS).from(integrationConnection).where(ofAccount(account)),
    ),
});

const findAllByOwner = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: IntegrationRowSchema,
  execute: (owner) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(integrationConnection)
        .where(
          and(ofOwner(owner), inArray(integrationConnection.provider, INTEGRATION_PROVIDER_LIST)),
        )
        .orderBy(integrationConnection.provider, integrationConnection.connectionName),
    ),
});

const findAllByUser = SqlSchema.findAll({
  Request: Schema.String,
  Result: IntegrationRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(integrationConnection)
        .where(
          and(
            eq(integrationConnection.userId, userId),
            inArray(integrationConnection.provider, INTEGRATION_PROVIDER_LIST),
          ),
        )
        .orderBy(
          integrationConnection.organizationId,
          integrationConnection.provider,
          integrationConnection.connectionName,
        ),
    ),
});

const findAllInWorkspace = SqlSchema.findAll({
  Request: Schema.String,
  Result: IntegrationRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(integrationConnection)
        .where(
          and(
            eq(integrationConnection.organizationId, organizationId),
            inArray(integrationConnection.provider, INTEGRATION_PROVIDER_LIST),
          ),
        ),
    ),
});

const findByState = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: IntegrationRowSchema,
  execute: (state) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(integrationConnection)
        .where(eq(integrationConnection.state, state)),
    ),
});

export function readIntegrationConnection(
  owner: IntegrationOwner,
  connectionName: string,
): IntegrationStoreEffect<IntegrationConnectionRow | undefined> {
  const { organizationId, userId } = owner;

  return Effect.map(
    findByAccount({ organizationId, userId, connectionName }),
    Option.match({ onNone: () => undefined, onSome: rowOf }),
  );
}

export function storedStatusWord(issuedSince: Date) {
  return sql<
    | typeof INTEGRATION_STATUS.CONNECTED
    | typeof INTEGRATION_STATUS.PENDING
    | typeof INTEGRATION_STATUS.EXPIRED
    | typeof INTEGRATION_STATUS.DISCONNECTED
  >`case
    when ${eq(integrationConnection.status, INTEGRATION_ROW_STATUS.CONNECTED)} then ${INTEGRATION_STATUS.CONNECTED}
    when ${gte(integrationConnection.stateIssuedAt, issuedSince)} then ${INTEGRATION_STATUS.PENDING}
    when ${eq(integrationConnection.status, INTEGRATION_ROW_STATUS.EXPIRED)} then ${INTEGRATION_STATUS.EXPIRED}
    else ${INTEGRATION_STATUS.DISCONNECTED}
  end`;
}

export function readIntegrationConnections(
  owner: IntegrationOwner,
): IntegrationStoreEffect<readonly IntegrationConnectionRow[]> {
  const { organizationId, userId } = owner;

  return Effect.map(findAllByOwner({ organizationId, userId }), (rows) => rows.map(rowOf));
}

export function readEveryWorkspaceIntegrationConnection(
  userId: string,
): IntegrationStoreEffect<readonly IntegrationConnectionRow[]> {
  return Effect.map(findAllByUser(userId), (rows) => rows.map(rowOf));
}

export function readWorkspaceIntegrationConnections(
  organizationId: string,
): IntegrationStoreEffect<readonly IntegrationConnectionRow[]> {
  return Effect.map(findAllInWorkspace(organizationId), (rows) => rows.map(rowOf));
}

export function readIntegrationSignIn(
  state: string,
): IntegrationStoreEffect<IntegrationConnectionRow | undefined> {
  return Effect.map(findByState(state), Option.match({ onNone: () => undefined, onSome: rowOf }));
}

const BeginSchema = Schema.Struct({
  id: Schema.String,
  ...OwnerFields,
  provider: integrationProviderSchema,
  connectionName: Schema.String,
  connectSubject: Schema.String,
  state: Schema.String,
  at: Schema.Date,
});

const upsertSignIn = SqlSchema.findAll({
  Request: BeginSchema,
  Result: TxidRowSchema,
  execute: ({ id, organizationId, userId, provider, connectionName, connectSubject, state, at }) =>
    Database.use((db) =>
      db
        .insert(integrationConnection)
        .values({
          id,
          organizationId,
          userId,
          provider,
          connectSubject,
          connectionName,
          status: PENDING,
          state,
          stateIssuedAt: at,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: [
            integrationConnection.organizationId,
            integrationConnection.userId,
            integrationConnection.connectionName,
          ],
          set: { state, stateIssuedAt: at, updatedAt: at },
          setWhere: eq(integrationConnection.connectSubject, connectSubject),
        })
        .returning(TXID_RETURNING),
    ),
});

export function beginIntegrationSignIn(
  owner: IntegrationOwner,
  account: IntegrationAccountKey,
  state: string,
): IntegrationStoreEffect<string | undefined> {
  return Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;

    const taken = yield* upsertSignIn({
      id: randomUUID(),
      organizationId: owner.organizationId,
      userId: owner.userId,
      provider: account.provider,
      connectionName: account.connectionName,
      connectSubject: account.connectSubject,
      state,
      at,
    });

    return taken[0]?.txid;
  });
}

const StampedSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  at: Schema.Date,
});

const CompleteSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  state: Schema.String,
  at: Schema.Date,
});

const ConnectedSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  state: Schema.String,
  label: Schema.NullOr(Schema.String),
  at: Schema.Date,
});

const updateConnected = SqlSchema.findAll({
  Request: ConnectedSchema,
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ at, state, label, ...account }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({
          status: CONNECTED,
          state: null,
          stateIssuedAt: null,
          label: sql`coalesce(nullif(${integrationConnection.label}, ''), ${label})`,
          connectedAt: at,
          tools: null,
          toolsListedAt: null,
          updatedAt: at,
        })
        .where(and(ofAccount(account), eq(integrationConnection.state, state), movesTo(CONNECTED)))
        .returning({ userId: integrationConnection.userId }),
    ),
});

export function completeIntegrationSignIn(
  owner: IntegrationOwner,
  connectionName: string,
  state: string,
  accountName?: string,
): IntegrationStoreEffect<boolean> {
  const { organizationId, userId } = owner;

  return Effect.flatMap(DateTime.nowAsDate, (at) =>
    Effect.map(
      updateConnected({
        organizationId,
        userId,
        connectionName,
        state,
        label: accountName ?? null,
        at,
      }),
      (rows) => rows.length > 0,
    ),
  );
}

const RenameSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  label: Schema.String,
  at: Schema.Date,
});

const updateLabel = SqlSchema.findAll({
  Request: RenameSchema,
  Result: TxidRowSchema,
  execute: ({ at, label, ...account }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ label, updatedAt: at })
        .where(ofAccount(account))
        .returning(TXID_RETURNING),
    ),
});

const FillSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  connectSubject: Schema.String,
  label: Schema.String,
  at: Schema.Date,
});

const updateUnlabeled = SqlSchema.void({
  Request: FillSchema,
  execute: ({ at, label, connectSubject, ...account }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ label, updatedAt: at })
        .where(
          and(
            ofAccount(account),
            eq(integrationConnection.connectSubject, connectSubject),
            or(isNull(integrationConnection.label), eq(integrationConnection.label, "")),
          ),
        ),
    ),
});

export function fillIntegrationLabel(
  account: Pick<
    IntegrationConnectionRow,
    "organizationId" | "userId" | "connectionName" | "connectSubject"
  >,
  label: string,
): IntegrationStoreEffect<void> {
  const { organizationId, userId, connectionName, connectSubject } = account;

  return Effect.flatMap(DateTime.nowAsDate, (at) =>
    updateUnlabeled({ organizationId, userId, connectionName, connectSubject, label, at }),
  );
}

export function renameIntegrationConnection(
  owner: IntegrationOwner,
  connectionName: string,
  label: string,
): IntegrationStoreEffect<string | undefined> {
  const { organizationId, userId } = owner;

  return Effect.flatMap(DateTime.nowAsDate, (at) =>
    Effect.map(
      updateLabel({ organizationId, userId, connectionName, label, at }),
      (rows) => rows[0]?.txid,
    ),
  );
}

const updateExpired = SqlSchema.void({
  Request: StampedSchema,
  execute: ({ at, ...account }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ status: EXPIRED, updatedAt: at })
        .where(and(ofAccount(account), movesTo(EXPIRED))),
    ),
});

export function expireIntegrationConnection(
  owner: IntegrationOwner,
  connectionName: string,
): IntegrationStoreEffect<void> {
  const { organizationId, userId } = owner;

  return Effect.flatMap(DateTime.nowAsDate, (at) =>
    updateExpired({ organizationId, userId, connectionName, at }),
  );
}

const HeldAccountSchema = Schema.Struct({
  ...OwnerFields,
  connectionName: Schema.String,
  id: Schema.String,
});

const deleteHeld = SqlSchema.findAll({
  Request: HeldAccountSchema,
  Result: TxidRowSchema,
  execute: ({ id, ...account }) =>
    Database.use((db) =>
      db
        .delete(integrationConnection)
        .where(and(ofAccount(account), eq(integrationConnection.id, id)))
        .returning(TXID_RETURNING),
    ),
});

export function deleteIntegrationAccount(
  account: Pick<IntegrationConnectionRow, "organizationId" | "userId" | "connectionName" | "id">,
): IntegrationStoreEffect<string | undefined> {
  const { organizationId, userId, connectionName, id } = account;

  return Effect.map(
    deleteHeld({ organizationId, userId, connectionName, id }),
    (deleted) => deleted[0]?.txid,
  );
}

const deleteUnfinished = SqlSchema.findAll({
  Request: CompleteSchema,
  Result: TxidRowSchema,
  execute: ({ state, ...account }) =>
    Database.use((db) =>
      db
        .delete(integrationConnection)
        .where(
          and(
            ofAccount(account),
            eq(integrationConnection.state, state),
            eq(integrationConnection.status, INTEGRATION_ROW_STATUS.PENDING),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const clearState = SqlSchema.findAll({
  Request: CompleteSchema,
  Result: TxidRowSchema,
  execute: ({ at, state, ...account }) =>
    Database.use((db) =>
      db
        .update(integrationConnection)
        .set({ state: null, stateIssuedAt: null, updatedAt: at })
        .where(and(ofAccount(account), eq(integrationConnection.state, state)))
        .returning(TXID_RETURNING),
    ),
});

export function endIntegrationSignIn(
  owner: IntegrationOwner,
  connectionName: string,
  state: string,
): IntegrationStoreEffect<string | undefined> {
  const { organizationId, userId } = owner;

  return Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;
    const asked = { organizationId, userId, connectionName, state, at };
    const deleted = yield* deleteUnfinished(asked);
    const cleared = yield* clearState(asked);

    return (cleared[0] ?? deleted[0])?.txid;
  });
}
