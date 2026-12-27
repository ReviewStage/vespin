import { createHash, randomBytes } from "node:crypto";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import { and, asc, eq, gt, lte, type SQL, sql } from "drizzle-orm";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import {
  INSTALL_INTENT_PROVIDER,
  INTEGRATION_INSTALLATION_STATUS,
  type InstallIntentProvider,
} from "../integration-vocabulary.js";
import {
  integrationInstallation,
  integrationInstallIntent,
} from "../schemas/integration-installation.js";
import type { TaskStoreEffect } from "./task-store.js";

const INTEGRATION_INSTALL_INTENT_LIFETIME = Duration.hours(1);

const ProviderSchema = Schema.Literals(Object.values(TRIGGER_PROVIDER));

const IntentProviderSchema = Schema.Literals(Object.values(INSTALL_INTENT_PROVIDER));

const STATE_BYTES = 32;

export const INSTALLATION_LINK = {
  LINKED: "linked",
  ALREADY_CONNECTED: "already-connected",
} as const;

export type InstallationLink = (typeof INSTALLATION_LINK)[keyof typeof INSTALLATION_LINK];

export interface InstallationToLink {
  readonly provider: TriggerProvider;
  readonly externalId: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly accountLabel?: string | undefined;
}

export type IntegrationInstallation = RowOf<typeof findWorkspaceInstallations>;

export type IntegrationInstallIntent = typeof InstallIntentSchema.Type;

function stateHashOf(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

const upsertInstallation = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: ProviderSchema,
    externalId: Schema.String,
    organizationId: Schema.String,
    userId: Schema.String,
    accountLabel: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ externalId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(integrationInstallation)
        .values({
          provider: row.provider,
          externalId: row.externalId,
          organizationId: row.organizationId,
          status: INTEGRATION_INSTALLATION_STATUS.ACTIVE,
          accountLabel: row.accountLabel,
          linkedByUserId: row.userId,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .onConflictDoUpdate({
          target: [integrationInstallation.provider, integrationInstallation.externalId],
          set: {
            organizationId: sql`excluded.organization_id`,
            status: INTEGRATION_INSTALLATION_STATUS.ACTIVE,
            accountLabel: sql`coalesce(excluded.account_label, ${integrationInstallation.accountLabel})`,
            linkedByUserId: sql`excluded.linked_by_user_id`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql`${integrationInstallation.organizationId} = ${row.organizationId} or ${integrationInstallation.status} = ${INTEGRATION_INSTALLATION_STATUS.DELETED}`,
        })
        .returning({ externalId: integrationInstallation.externalId }),
    ),
});

const NamedInstallationSchema = Schema.Struct({
  provider: ProviderSchema,
  externalId: Schema.String,
  now: Schema.Date,
});

function standingInstallation(provider: TriggerProvider, externalId: string): SQL | undefined {
  return and(
    eq(integrationInstallation.provider, provider),
    eq(integrationInstallation.externalId, externalId),
    eq(integrationInstallation.status, INTEGRATION_INSTALLATION_STATUS.ACTIVE),
  );
}

const writeDeleted = SqlSchema.void({
  Request: NamedInstallationSchema,
  execute: ({ provider, externalId, now }) =>
    Database.use((db) =>
      db
        .update(integrationInstallation)
        .set({ status: INTEGRATION_INSTALLATION_STATUS.DELETED, updatedAt: now })
        .where(standingInstallation(provider, externalId)),
    ),
});

const writeDisconnected = SqlSchema.findAll({
  Request: Schema.Struct({
    ...NamedInstallationSchema.fields,
    db: MemberDatabaseSchema,
    workspaceId: Schema.String,
  }),
  Result: TxidRowSchema,
  execute: ({ db, provider, externalId, workspaceId, now }) =>
    db
      .updateIntegrationInstallations(
        { status: INTEGRATION_INSTALLATION_STATUS.DELETED, updatedAt: now },
        and(
          standingInstallation(provider, externalId),
          eq(integrationInstallation.organizationId, workspaceId),
        ),
      )
      .returning(TXID_RETURNING),
});

const findActiveWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ provider: ProviderSchema, externalId: Schema.String }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ provider, externalId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: integrationInstallation.organizationId })
        .from(integrationInstallation)
        .where(standingInstallation(provider, externalId)),
    ),
});

const findWorkspaceInstallations = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, workspaceId: Schema.String }),
  execute: ({ db, workspaceId }) =>
    db
      .selectIntegrationInstallations(
        {
          provider: integrationInstallation.provider,
          externalId: integrationInstallation.externalId,
          status: integrationInstallation.status,
          accountLabel: integrationInstallation.accountLabel,
          linkedByUserId: integrationInstallation.linkedByUserId,
          createdAt: integrationInstallation.createdAt,
          updatedAt: integrationInstallation.updatedAt,
        },
        eq(integrationInstallation.organizationId, workspaceId),
      )
      .orderBy(asc(integrationInstallation.createdAt), asc(integrationInstallation.externalId)),
});

const insertIntent = SqlSchema.void({
  Request: Schema.Struct({
    stateHash: Schema.String,
    provider: IntentProviderSchema,
    userId: Schema.String,
    organizationId: Schema.String,
    expiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(integrationInstallIntent).values({
        stateHash: row.stateHash,
        provider: row.provider,
        userId: row.userId,
        organizationId: row.organizationId,
        expiresAt: row.expiresAt,
        createdAt: row.now,
      }),
    ),
});

const deleteExpiredIntents = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .delete(integrationInstallIntent)
        .where(
          and(
            eq(integrationInstallIntent.userId, userId),
            lte(integrationInstallIntent.expiresAt, now),
          ),
        ),
    ),
});

const InstallIntentSchema = Schema.Struct({ userId: Schema.String, organizationId: Schema.String });

const deleteIntent = SqlSchema.findOneOption({
  Request: Schema.Struct({
    stateHash: Schema.String,
    provider: IntentProviderSchema,
    now: Schema.Date,
  }),
  Result: InstallIntentSchema,
  execute: ({ stateHash, provider, now }) =>
    Database.use((db) =>
      db
        .delete(integrationInstallIntent)
        .where(
          and(
            eq(integrationInstallIntent.stateHash, stateHash),
            eq(integrationInstallIntent.provider, provider),
            gt(integrationInstallIntent.expiresAt, now),
          ),
        )
        .returning({
          userId: integrationInstallIntent.userId,
          organizationId: integrationInstallIntent.organizationId,
        }),
    ),
});

export function linkIntegrationInstallation(
  link: InstallationToLink,
): TaskStoreEffect<InstallationLink> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      upsertInstallation({ ...link, accountLabel: link.accountLabel ?? null, now }),
      (rows) => (rows.length > 0 ? INSTALLATION_LINK.LINKED : INSTALLATION_LINK.ALREADY_CONNECTED),
    ),
  );
}

export function markIntegrationInstallationDeleted(
  provider: TriggerProvider,
  externalId: string,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => writeDeleted({ provider, externalId, now }));
}

export function disconnectIntegrationInstallation(
  db: MemberDatabase,
  provider: TriggerProvider,
  externalId: string,
  workspaceId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeDisconnected({ db, provider, externalId, workspaceId, now }), (rows) =>
      Option.map(Option.fromNullishOr(rows[0]), (row) => row.txid),
    ),
  );
}

export function activeInstallationWorkspace(
  provider: TriggerProvider,
  externalId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(findActiveWorkspace({ provider, externalId }), (row) =>
    Option.map(row, (found) => found.organizationId),
  );
}

export function workspaceIntegrationInstallations(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<readonly IntegrationInstallation[]> {
  return findWorkspaceInstallations({ db, workspaceId });
}

export function openIntegrationInstallIntent(
  db: MemberDatabase,
  provider: InstallIntentProvider,
  workspaceId: string,
): TaskStoreEffect<string> {
  return Effect.gen(function* () {
    const state = randomBytes(STATE_BYTES).toString("base64url");
    const now = yield* DateTime.now;
    yield* deleteExpiredIntents({ userId: db.userId, now: DateTime.toDateUtc(now) });
    yield* insertIntent({
      stateHash: stateHashOf(state),
      provider,
      userId: db.userId,
      organizationId: workspaceId,
      expiresAt: DateTime.toDateUtc(DateTime.addDuration(now, INTEGRATION_INSTALL_INTENT_LIFETIME)),
      now: DateTime.toDateUtc(now),
    });

    return state;
  });
}

export function spendIntegrationInstallIntent(
  provider: InstallIntentProvider,
  state: string,
): TaskStoreEffect<Option.Option<IntegrationInstallIntent>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    deleteIntent({ stateHash: stateHashOf(state), provider, now }),
  );
}
