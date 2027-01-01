import {
  type AvailableConnection,
  CONNECTED_PROVIDER_KEY_STATUSES,
  FAST_ACCESS,
  type FastAccess,
  PLAN_STOP_AT_KINDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyStatus,
} from "@repo/features/provider-key-wire";
import { and, asc, eq, exists, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { Effect, Equivalence, Option, Redacted, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseClient, type DatabaseServices } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { ManagedWorkspaceDatabase, MemberDatabase } from "../core/scoped-db.js";
import {
  accountProviderKey,
  type StoredResetCredits,
  type StoredUsageWindow,
} from "../schemas/account-provider-key.js";
import { member, organization } from "../schemas/auth.js";
import {
  type KeyRing,
  openProviderKey,
  type SealedProviderKey,
  sealProviderKey,
} from "./provider-key-seal.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";
import { WORKSPACE_NAME } from "./workspace-store.js";

const ProviderSchema = Schema.Literals(Object.values(PROVIDER_KEY_PROVIDER));

const FastAccessSchema = Schema.Literals(Object.values(FAST_ACCESS));

const KindSchema = Schema.Literals(Object.values(PROVIDER_KEY_KIND));

const UsageWindowSchema = Schema.Struct({
  usedPercent: Schema.Number,
  windowMins: Schema.optionalKey(Schema.Int),
  model: Schema.optionalKey(Schema.String),
  resetsAt: Schema.optionalKey(Schema.Number),
});

const ResetCreditsSchema = Schema.Struct({
  count: Schema.Int,
  credits: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ id: Schema.String, expiresAt: Schema.optionalKey(Schema.Number) }),
    ),
  ),
});

const SEALED_ROW_DECODERS = {
  usageWindows: Schema.NullOr(Schema.Array(UsageWindowSchema)),
  resetCredits: Schema.NullOr(ResetCreditsSchema),
  offeredModels: Schema.NullOr(Schema.Array(Schema.String)),
};

export type ProviderKeyRow = RowOf<typeof findKeyRows>;

export type OwnedProviderKeyRow = RowOf<typeof findEveryRow>;

const KeySchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  workspaceId: Schema.String,
  provider: ProviderSchema,
});

const KindKeySchema = Schema.Struct({ ...KeySchema.fields, kind: KindSchema });

const TargetSchema = Schema.Struct({
  ...KindKeySchema.fields,
  subscriptionId: Schema.optionalKey(Schema.String),
});

const ROW_COLUMNS = {
  id: accountProviderKey.id,
  organizationId: accountProviderKey.organizationId,
  userId: accountProviderKey.userId,
  provider: accountProviderKey.provider,
  kind: accountProviderKey.kind,
  keyVersion: accountProviderKey.keyVersion,
  sealedDataKey: accountProviderKey.sealedDataKey,
  sealedKey: accountProviderKey.sealedKey,
  hint: accountProviderKey.hint,
  status: accountProviderKey.status,
  statusAt: accountProviderKey.statusAt,
  fastAccess: accountProviderKey.fastAccess,
  accessExpiresAt: accountProviderKey.accessExpiresAt,
  forAgents: accountProviderKey.forAgents,
  limitResetsAt: accountProviderKey.limitResetsAt,
  usageWindows: accountProviderKey.usageWindows,
  usageHeardAt: accountProviderKey.usageHeardAt,
  usageAskedAt: accountProviderKey.usageAskedAt,
  resetCredits: accountProviderKey.resetCredits,
  offeredModels: accountProviderKey.offeredModels,
  stopAtPercent: accountProviderKey.stopAtPercent,
  position: accountProviderKey.position,
  label: accountProviderKey.label,
  accountEmail: accountProviderKey.accountEmail,
  baseUrl: accountProviderKey.baseUrl,
  createdAt: accountProviderKey.createdAt,
} as const;

const known = () =>
  and(
    inArray(accountProviderKey.provider, Object.values(PROVIDER_KEY_PROVIDER)),
    inArray(accountProviderKey.kind, Object.values(PROVIDER_KEY_KIND)),
  );

const ownedBy = (userId: string | null) =>
  userId === null ? isNull(accountProviderKey.userId) : eq(accountProviderKey.userId, userId);

const ofKind = (key: typeof KindKeySchema.Type) =>
  and(
    ownedBy(key.userId),
    eq(accountProviderKey.organizationId, key.workspaceId),
    eq(accountProviderKey.provider, key.provider),
    eq(accountProviderKey.kind, key.kind),
  );

const PlanTargetSchema = Schema.Struct({
  userId: Schema.String,
  provider: ProviderSchema,
  kind: KindSchema,
  subscriptionId: Schema.String,
});

const namedRow = (target: typeof PlanTargetSchema.Type) =>
  and(
    eq(accountProviderKey.provider, target.provider),
    eq(accountProviderKey.kind, target.kind),
    eq(accountProviderKey.id, target.subscriptionId),
  );

const planRow = (target: typeof PlanTargetSchema.Type) =>
  and(eq(accountProviderKey.userId, target.userId), namedRow(target));

const targetRow = (db: DatabaseClient, target: typeof TargetSchema.Type) =>
  and(
    ofKind(target),
    target.subscriptionId === undefined
      ? inArray(
          accountProviderKey.id,
          db
            .select({ id: accountProviderKey.id })
            .from(accountProviderKey)
            .where(ofKind(target))
            .orderBy(asc(accountProviderKey.position), asc(accountProviderKey.createdAt))
            .limit(1),
        )
      : eq(accountProviderKey.id, target.subscriptionId),
  );

const findKeyRows = findRows({
  Request: Schema.Struct({
    userId: KeySchema.fields.userId,
    workspaceId: Schema.String,
    kind: KindSchema,
  }),
  decode: SEALED_ROW_DECODERS,
  execute: (read) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(accountProviderKey)
        .where(
          and(
            ownedBy(read.userId),
            eq(accountProviderKey.organizationId, read.workspaceId),
            eq(accountProviderKey.kind, read.kind),
            known(),
          ),
        )
        .orderBy(
          asc(accountProviderKey.provider),
          asc(accountProviderKey.position),
          asc(accountProviderKey.createdAt),
        ),
    ),
});

const findAccountRows = findRows({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.String }),
  decode: SEALED_ROW_DECODERS,
  execute: (read) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(accountProviderKey)
        .where(
          and(
            eq(accountProviderKey.userId, read.userId),
            eq(accountProviderKey.organizationId, read.workspaceId),
            known(),
          ),
        )
        .orderBy(
          asc(accountProviderKey.provider),
          asc(accountProviderKey.kind),
          asc(accountProviderKey.position),
          asc(accountProviderKey.createdAt),
        ),
    ),
});

const findEveryRow = findRows({
  Request: Schema.Void,
  decode: SEALED_ROW_DECODERS,
  execute: () =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(accountProviderKey)
        .where(known())
        .orderBy(
          asc(accountProviderKey.organizationId),
          asc(accountProviderKey.userId),
          asc(accountProviderKey.provider),
          asc(accountProviderKey.kind),
          asc(accountProviderKey.position),
        ),
    ),
});

const SavedSchema = Schema.Struct({
  ...KindKeySchema.fields,
  keyVersion: Schema.Int,
  sealedDataKey: Schema.String,
  sealedKey: Schema.String,
  hint: Schema.String,
  status: Schema.Literals(Object.values(PROVIDER_KEY_STATUS)),
  fastAccess: Schema.NullOr(FastAccessSchema),
  accessExpiresAt: Schema.NullOr(Schema.Date),
  baseUrl: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

const savedColumns = (write: typeof SavedSchema.Type) => ({
  keyVersion: write.keyVersion,
  sealedDataKey: write.sealedDataKey,
  sealedKey: write.sealedKey,
  hint: write.hint,
  baseUrl: write.baseUrl,
  status: write.status,
  statusAt: write.now,
  fastAccess: write.fastAccess,
  accessExpiresAt: write.accessExpiresAt,
  limitResetsAt: null,
  usageWindows: null,
  usageHeardAt: null,
  usageAskedAt: null,
  resetCredits: null,
  offeredModels: null,
  createdAt: write.now,
});

const IdSchema = Schema.Struct({ id: Schema.String });

const SAVE_LOCK_SEED = 71;

const lockProviderRows = SqlSchema.findAll({
  Request: KeySchema,
  Result: Schema.Struct({
    id: Schema.String,
    kind: Schema.String,
    position: Schema.Int,
    accountEmail: Schema.NullOr(Schema.String),
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: accountProviderKey.id,
          kind: accountProviderKey.kind,
          position: accountProviderKey.position,
          accountEmail: accountProviderKey.accountEmail,
        })
        .from(accountProviderKey)
        .where(
          and(
            ownedBy(key.userId),
            eq(accountProviderKey.organizationId, key.workspaceId),
            eq(accountProviderKey.provider, key.provider),
          ),
        )
        .orderBy(asc(accountProviderKey.position), asc(accountProviderKey.createdAt))
        .for("update"),
    ),
});

const bottomOf = (rows: readonly { readonly position: number }[]): number =>
  Math.max(-1, ...rows.map((row) => row.position)) + 1;

const PlacedSchema = Schema.Struct({
  ...SavedSchema.fields,
  accountEmail: Schema.NullOr(Schema.String),
  label: Schema.optionalKey(Schema.String),
});

const insertSubscription = SqlSchema.findOne({
  Request: Schema.Struct({ ...PlacedSchema.fields, position: Schema.Int }),
  Result: IdSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(accountProviderKey)
        .values({
          organizationId: write.workspaceId,
          userId: write.userId,
          provider: write.provider,
          kind: write.kind,
          position: write.position,
          label: write.label ?? null,
          accountEmail: write.accountEmail,
          ...savedColumns(write),
        })
        .returning({ id: accountProviderKey.id }),
    ),
});

const overwriteSubscription = SqlSchema.void({
  Request: Schema.Struct({ ...PlacedSchema.fields, id: Schema.String }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({
          ...savedColumns(write),
          accountEmail: write.accountEmail,
          ...(write.label === undefined ? undefined : { label: write.label }),
        })
        .where(
          and(
            ownedBy(write.userId),
            eq(accountProviderKey.organizationId, write.workspaceId),
            eq(accountProviderKey.id, write.id),
          ),
        ),
    ),
});

const lockRow = findRows({
  Request: TargetSchema,
  decode: SEALED_ROW_DECODERS,
  execute: (target) =>
    Database.use((db) =>
      db.select(ROW_COLUMNS).from(accountProviderKey).where(targetRow(db, target)).for("update"),
    ),
});

const resealRow = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    fromSealedKey: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
    sealedKey: Schema.String,
    accessExpiresAt: Schema.NullOr(Schema.Date),
  }),
  Result: IdSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({
          keyVersion: write.keyVersion,
          sealedDataKey: write.sealedDataKey,
          sealedKey: write.sealedKey,
          accessExpiresAt: write.accessExpiresAt,
        })
        .where(
          and(
            eq(accountProviderKey.userId, write.userId),
            eq(accountProviderKey.id, write.id),
            eq(accountProviderKey.sealedKey, write.fromSealedKey),
          ),
        )
        .returning({ id: accountProviderKey.id }),
    ),
});

const deleteRow = SqlSchema.void({
  Request: TargetSchema,
  execute: (target) =>
    Database.use((db) => db.delete(accountProviderKey).where(targetRow(db, target))),
});

const updateStatus = SqlSchema.void({
  Request: Schema.Struct({
    ...KeySchema.fields,
    userId: Schema.String,
    sealedKey: Schema.String,
    status: Schema.Literals(Object.values(PROVIDER_KEY_STATUS)),
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ status: write.status, statusAt: write.now, limitResetsAt: null })
        .where(
          and(
            eq(accountProviderKey.userId, write.userId),
            eq(accountProviderKey.organizationId, write.workspaceId),
            eq(accountProviderKey.provider, write.provider),
            eq(accountProviderKey.sealedKey, write.sealedKey),
          ),
        ),
    ),
});

const PlanStatusSchema = Schema.Literals([
  PROVIDER_KEY_STATUS.VERIFIED,
  PROVIDER_KEY_STATUS.INVALID,
  PROVIDER_KEY_STATUS.LIMIT_REACHED,
  PROVIDER_KEY_STATUS.INELIGIBLE,
  PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
]);

const updatePlanStatus = SqlSchema.void({
  Request: Schema.Struct({
    ...PlanTargetSchema.fields,
    workspaceId: Schema.optionalKey(Schema.String),
    status: PlanStatusSchema,
    limitResetsAt: Schema.NullOr(Schema.Date),
    savedBy: Schema.Date,
    statusBy: Schema.Date,
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ status: write.status, statusAt: write.now, limitResetsAt: write.limitResetsAt })
        .where(
          and(
            namedRow(write),
            write.workspaceId === undefined
              ? eq(accountProviderKey.userId, write.userId)
              : or(
                  eq(accountProviderKey.userId, write.userId),
                  and(
                    isNull(accountProviderKey.userId),
                    eq(accountProviderKey.organizationId, write.workspaceId),
                    exists(
                      db
                        .select({ one: member.id })
                        .from(member)
                        .where(
                          and(
                            eq(member.organizationId, write.workspaceId),
                            eq(member.userId, write.userId),
                          ),
                        ),
                    ),
                  ),
                ),
            isNull(accountProviderKey.baseUrl),
            ne(accountProviderKey.status, PROVIDER_KEY_STATUS.UNREADABLE),
            lte(accountProviderKey.createdAt, write.savedBy),
            ...(write.status === PROVIDER_KEY_STATUS.VERIFIED
              ? [
                  ne(accountProviderKey.status, PROVIDER_KEY_STATUS.VERIFIED),
                  ...(write.kind === PROVIDER_KEY_KIND.API_KEY
                    ? []
                    : [ne(accountProviderKey.status, PROVIDER_KEY_STATUS.INVALID)]),
                  lte(accountProviderKey.statusAt, write.statusBy),
                ]
              : []),
          ),
        ),
    ),
});

const mergePlanUsage = SqlSchema.void({
  Request: Schema.Struct({
    ...PlanTargetSchema.fields,
    window: UsageWindowSchema,
    heardAt: Schema.Date,
    savedBy: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) => {
      const length = write.window.windowMins ?? null;
      const model = write.window.model ?? null;

      const others = sql`coalesce((
        select jsonb_agg(kept) from jsonb_array_elements(${accountProviderKey.usageWindows}) as kept
        where (kept->>'windowMins')::int is distinct from ${length}::int
          or (kept->>'model') is distinct from ${model}::text
      ), '[]'::jsonb)`;

      return db
        .update(accountProviderKey)
        .set({
          usageWindows: sql`${others} || jsonb_build_array(${JSON.stringify(write.window)}::jsonb)`,
          usageHeardAt: write.heardAt,
        })
        .where(and(planRow(write), lte(accountProviderKey.createdAt, write.savedBy)));
    }),
});

const claimUsageAsk = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    subscriptionId: Schema.String,
    at: Schema.Date,
    since: Schema.Date,
  }),
  Result: IdSchema,
  execute: (claim) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ usageAskedAt: claim.at })
        .where(
          and(
            eq(accountProviderKey.userId, claim.userId),
            eq(accountProviderKey.id, claim.subscriptionId),
            or(
              isNull(accountProviderKey.usageHeardAt),
              lte(accountProviderKey.usageHeardAt, claim.since),
            ),
            or(
              isNull(accountProviderKey.usageAskedAt),
              lte(accountProviderKey.usageAskedAt, claim.since),
            ),
          ),
        )
        .returning({ id: accountProviderKey.id }),
    ),
});

const replacePlanUsage = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    subscriptionId: Schema.String,
    windows: Schema.Array(UsageWindowSchema),
    resetCredits: Schema.NullOr(ResetCreditsSchema),
    askedAt: Schema.Date,
    savedBy: Schema.optionalKey(Schema.Date),
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({
          usageWindows: write.windows,
          resetCredits: write.resetCredits,
          usageHeardAt: write.askedAt,
        })
        .where(
          and(
            eq(accountProviderKey.userId, write.userId),
            eq(accountProviderKey.id, write.subscriptionId),
            ...(write.savedBy === undefined
              ? []
              : [lte(accountProviderKey.createdAt, write.savedBy)]),
            or(
              isNull(accountProviderKey.usageHeardAt),
              lte(accountProviderKey.usageHeardAt, write.askedAt),
            ),
          ),
        ),
    ),
});

const replaceOfferedModels = SqlSchema.void({
  Request: Schema.Struct({
    ...PlanTargetSchema.fields,
    models: Schema.Array(Schema.String),
    savedBy: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ offeredModels: write.models })
        .where(and(planRow(write), lte(accountProviderKey.createdAt, write.savedBy))),
    ),
});

const updateForAgents = SqlSchema.findAll({
  Request: Schema.Struct({ ...TargetSchema.fields, forAgents: Schema.Boolean }),
  Result: IdSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ forAgents: write.forAgents })
        .where(targetRow(db, write))
        .returning({ id: accountProviderKey.id }),
    ),
});

const updateLabel = SqlSchema.void({
  Request: Schema.Struct({
    ...PlanTargetSchema.fields,
    workspaceId: Schema.String,
    label: Schema.NullOr(Schema.String),
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ label: write.label })
        .where(and(planRow(write), eq(accountProviderKey.organizationId, write.workspaceId))),
    ),
});

const updateStopAt = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    subscriptionId: Schema.String,
    stopAtPercent: Schema.NullOr(Schema.Int),
  }),
  Result: IdSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ stopAtPercent: write.stopAtPercent })
        .where(
          and(
            eq(accountProviderKey.userId, write.userId),
            eq(accountProviderKey.organizationId, write.workspaceId),
            eq(accountProviderKey.id, write.subscriptionId),
            inArray(accountProviderKey.kind, PLAN_STOP_AT_KINDS),
          ),
        )
        .returning({ id: accountProviderKey.id }),
    ),
});

const updatePosition = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String, position: Schema.Int }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ position: write.position })
        .where(
          and(eq(accountProviderKey.userId, write.userId), eq(accountProviderKey.id, write.id)),
        ),
    ),
});

const rewrapRow = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: KeySchema.fields.userId,
    organizationId: Schema.String,
    id: Schema.String,
    fromVersion: Schema.Int,
    sealedKey: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
  }),
  Result: IdSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(accountProviderKey)
        .set({ keyVersion: write.keyVersion, sealedDataKey: write.sealedDataKey })
        .where(
          and(
            ownedBy(write.userId),
            eq(accountProviderKey.organizationId, write.organizationId),
            eq(accountProviderKey.id, write.id),
            eq(accountProviderKey.keyVersion, write.fromVersion),
            eq(accountProviderKey.sealedKey, write.sealedKey),
          ),
        )
        .returning({ id: accountProviderKey.id }),
    ),
});

export function listProviderKeyRows(
  userId: string,
  workspaceId: string,
  kind: ProviderKeyKind,
): TaskStoreEffect<readonly ProviderKeyRow[]> {
  return findKeyRows({ userId, workspaceId, kind });
}

export function listAccountProviderKeyRows(
  userId: string,
  workspaceId: string,
): TaskStoreEffect<readonly ProviderKeyRow[]> {
  return findAccountRows({ userId, workspaceId });
}

export function listWorkspaceProviderKeyRows(
  workspaceId: string,
): TaskStoreEffect<readonly ProviderKeyRow[]> {
  return findKeyRows({ userId: null, workspaceId, kind: PROVIDER_KEY_KIND.API_KEY });
}

interface SubscriptionPlacement {
  readonly subscriptionId?: string;
  readonly add?: boolean;
  readonly accountEmail?: string;
  readonly label?: string;
  readonly baseUrl?: string | null;
  readonly status?: ProviderKeyStatus | undefined;
}

function landingOf(
  rows: readonly { readonly id: string; readonly accountEmail: string | null }[],
  placement: SubscriptionPlacement,
): string | undefined {
  const signedInAs = rows.find(
    (row) => placement.accountEmail !== undefined && row.accountEmail === placement.accountEmail,
  );

  if (signedInAs !== undefined) return signedInAs.id;

  if (placement.subscriptionId !== undefined) {
    return rows.find((row) => row.id === placement.subscriptionId)?.id;
  }

  return placement.add === true ? undefined : rows[0]?.id;
}

interface ProviderKeySave {
  readonly userId: string;
  readonly workspaceId: string;
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly sealed: SealedProviderKey;
  readonly hint: string;
  readonly fastAccess: FastAccess | null;
  readonly now: Date;
  readonly accessExpiresAt?: Date | null;
  readonly placement?: SubscriptionPlacement;
}

interface WorkspaceProviderKeySave
  extends Omit<
    ProviderKeySave,
    "userId" | "workspaceId" | "kind" | "accessExpiresAt" | "placement"
  > {
  readonly placement?: Pick<
    SubscriptionPlacement,
    "subscriptionId" | "label" | "baseUrl" | "status"
  >;
}

export function saveProviderKey(save: ProviderKeySave): TaskStoreEffect<string> {
  return saveKeyRow(save);
}

export function saveWorkspaceProviderKey(
  db: ManagedWorkspaceDatabase,
  save: WorkspaceProviderKeySave,
): TaskStoreEffect<string> {
  return saveKeyRow({
    ...save,
    userId: null,
    workspaceId: db.workspace.id,
    kind: PROVIDER_KEY_KIND.API_KEY,
  });
}

function saveKeyRow(
  save: Omit<ProviderKeySave, "userId"> & { readonly userId: string | null },
): TaskStoreEffect<string> {
  const {
    userId,
    workspaceId,
    provider,
    kind,
    sealed,
    hint,
    fastAccess,
    now,
    accessExpiresAt = null,
    placement = {},
  } = save;

  const baseUrl = placement.baseUrl ?? null;

  const write = {
    userId,
    workspaceId,
    provider,
    kind,
    ...sealed,
    hint,
    status: placement.status ?? PROVIDER_KEY_STATUS.UNVERIFIED,
    fastAccess,
    accessExpiresAt,
    baseUrl,
    now,
  };

  const placed = {
    ...write,
    accountEmail: placement.accountEmail ?? null,
    ...(placement.label === undefined ? undefined : { label: placement.label }),
  };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([workspaceId, userId, provider])}, ${SAVE_LOCK_SEED}))`;
        const rows = yield* lockProviderRows({ userId, workspaceId, provider });

        const id = landingOf(
          rows.filter((row) => row.kind === kind),
          kind === PROVIDER_KEY_KIND.API_KEY ? { ...placement, add: true } : placement,
        );

        if (id !== undefined) {
          yield* overwriteSubscription({ ...placed, id });

          return id;
        }

        return (yield* insertSubscription({ ...placed, position: bottomOf(rows) }).pipe(
          Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
        )).id;
      }),
    ),
  );
}

export function withProviderKeyLocked<A, E, R>(
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  kind: ProviderKeyKind,
  subscriptionId: string | undefined,
  body: (row: Option.Option<ProviderKeyRow>) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | TaskStoreFailure, R | DatabaseServices> {
  const target = {
    userId,
    workspaceId,
    provider,
    kind,
    ...(subscriptionId !== undefined && { subscriptionId }),
  };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(lockRow(target), (rows) => body(Option.fromNullishOr(rows[0]))),
    ),
  );
}

export function resealProviderKey(
  userId: string,
  subscriptionId: string,
  fromSealedKey: string,
  sealed: SealedProviderKey,
  accessExpiresAt: Date | null,
): TaskStoreEffect<boolean> {
  return Effect.map(
    resealRow({ userId, id: subscriptionId, fromSealedKey, ...sealed, accessExpiresAt }),
    (moved) => moved.length > 0,
  );
}

export function removeProviderKey(
  db: MemberDatabase,
  workspaceId: string,
  provider: ProviderKeyProvider,
  kind: ProviderKeyKind,
  subscriptionId?: string,
): TaskStoreEffect<void> {
  return deleteRow({
    userId: db.userId,
    workspaceId,
    provider,
    kind,
    ...(subscriptionId !== undefined && { subscriptionId }),
  });
}

export function removeWorkspaceProviderKey(
  db: ManagedWorkspaceDatabase,
  provider: ProviderKeyProvider,
  subscriptionId?: string,
): TaskStoreEffect<void> {
  return deleteRow({
    userId: null,
    workspaceId: db.workspace.id,
    provider,
    kind: PROVIDER_KEY_KIND.API_KEY,
    ...(subscriptionId !== undefined && { subscriptionId }),
  });
}

export function setProviderKeyForAgents(
  db: MemberDatabase,
  workspaceId: string,
  provider: ProviderKeyProvider,
  kind: ProviderKeyKind,
  forAgents: boolean,
  subscriptionId?: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    updateForAgents({
      userId: db.userId,
      workspaceId,
      provider,
      kind,
      forAgents,
      ...(subscriptionId !== undefined && { subscriptionId }),
    }),
    (rows) => rows.length > 0,
  );
}

export function setSubscriptionLabel(
  db: MemberDatabase,
  workspaceId: string,
  provider: ProviderKeyProvider,
  kind: ProviderKeyKind,
  subscriptionId: string,
  label: string | null,
): TaskStoreEffect<void> {
  return updateLabel({ userId: db.userId, workspaceId, provider, kind, subscriptionId, label });
}

export function setSubscriptionStopAt(
  db: MemberDatabase,
  workspaceId: string,
  subscriptionId: string,
  stopAtPercent: number | null,
): TaskStoreEffect<boolean> {
  return Effect.map(
    updateStopAt({ userId: db.userId, workspaceId, subscriptionId, stopAtPercent }),
    (rows) => rows.length > 0,
  );
}

export function reorderSubscriptions(
  db: MemberDatabase,
  workspaceId: string,
  provider: ProviderKeyProvider,
  ids: readonly string[],
): TaskStoreEffect<void> {
  const { userId } = db;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const rows = yield* lockProviderRows({ userId, workspaceId, provider });
        const held = new Set(rows.map((row) => row.id));
        const named = ids.filter((id) => held.has(id));
        const left = rows.map((row) => row.id).filter((id) => !named.includes(id));
        const ordered = [...named, ...left];

        for (const [position, id] of ordered.entries()) {
          if (rows.find((row) => row.id === id)?.position === position) continue;
          yield* updatePosition({ userId, id, position });
        }
      }),
    ),
  );
}

export function setProviderKeyStatus(
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  sealedKey: string,
  status: ProviderKeyStatus,
  now: Date,
): TaskStoreEffect<void> {
  return updateStatus({ userId, workspaceId, provider, sealedKey, status, now });
}

type PlanStatus = typeof PlanStatusSchema.Type;

interface PlanStatusWrite {
  readonly userId: string;
  readonly workspaceId?: string;
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly status: PlanStatus;
  readonly limitResetsAt: Date | undefined;
  readonly savedBy: Date;
  readonly statusBy?: Date;
  readonly now: Date;
  readonly subscriptionId: string;
}

export function setPlanStatus(write: PlanStatusWrite): TaskStoreEffect<void> {
  return updatePlanStatus({
    ...write,
    statusBy: write.statusBy ?? write.savedBy,
    limitResetsAt:
      write.status === PROVIDER_KEY_STATUS.LIMIT_REACHED ? (write.limitResetsAt ?? null) : null,
  });
}

interface PlanUsageWrite {
  readonly userId: string;
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly window: StoredUsageWindow;
  readonly heardAt: Date;
  readonly savedBy: Date;
  readonly subscriptionId: string;
}

export function setPlanUsage(write: PlanUsageWrite): TaskStoreEffect<void> {
  return mergePlanUsage(write);
}

export function claimPlanUsageAsk(
  userId: string,
  subscriptionId: string,
  at: Date,
  since: Date,
): TaskStoreEffect<boolean> {
  return Effect.map(claimUsageAsk({ userId, subscriptionId, at, since }), Option.isSome);
}

export function setPlanUsageWindows(
  userId: string,
  subscriptionId: string,
  windows: readonly StoredUsageWindow[],
  askedAt: Date,
  resetCredits: StoredResetCredits | null = null,
  savedBy?: Date,
): TaskStoreEffect<void> {
  return replacePlanUsage({
    userId,
    subscriptionId,
    windows,
    resetCredits,
    askedAt,
    ...(savedBy === undefined ? undefined : { savedBy }),
  });
}

interface PlanModelsWrite {
  readonly userId: string;
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly models: readonly string[];
  readonly savedBy: Date;
  readonly subscriptionId: string;
}

export function setPlanOfferedModels(write: PlanModelsWrite): TaskStoreEffect<void> {
  return replaceOfferedModels(write);
}

const COPY_LOCK_SEED = 7919;

const COPY_COLUMNS = {
  id: accountProviderKey.id,
  hint: accountProviderKey.hint,
  label: accountProviderKey.label,
  accountEmail: accountProviderKey.accountEmail,
  baseUrl: accountProviderKey.baseUrl,
  createdAt: accountProviderKey.createdAt,
  provider: accountProviderKey.provider,
  kind: accountProviderKey.kind,
  keyVersion: accountProviderKey.keyVersion,
  sealedDataKey: accountProviderKey.sealedDataKey,
  sealedKey: accountProviderKey.sealedKey,
};

const findCopyCandidates = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
  }),
  execute: (read) =>
    Database.use((db) =>
      db
        .select({
          workspaceId: accountProviderKey.organizationId,
          workspaceName: WORKSPACE_NAME,
          ...COPY_COLUMNS,
        })
        .from(accountProviderKey)
        .innerJoin(
          member,
          and(
            eq(member.organizationId, accountProviderKey.organizationId),
            eq(member.userId, accountProviderKey.userId),
          ),
        )
        .innerJoin(organization, eq(organization.id, accountProviderKey.organizationId))
        .where(
          and(
            eq(accountProviderKey.userId, read.userId),
            ne(accountProviderKey.kind, PROVIDER_KEY_KIND.CHATGPT_OAUTH),
            inArray(accountProviderKey.status, CONNECTED_PROVIDER_KEY_STATUSES),
            known(),
          ),
        )
        .orderBy(
          asc(accountProviderKey.organizationId),
          asc(accountProviderKey.provider),
          asc(accountProviderKey.position),
          asc(accountProviderKey.createdAt),
          asc(accountProviderKey.id),
        ),
    ),
});

const CopyWorkspacesSchema = Schema.Struct({
  userId: Schema.String,
  sourceWorkspaceId: Schema.String,
  workspaceId: Schema.String,
});

const lockCopyMemberships = findRows({
  Request: CopyWorkspacesSchema,
  execute: ({ userId, sourceWorkspaceId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({ id: member.organizationId })
        .from(member)
        .where(
          and(
            eq(member.userId, userId),
            inArray(member.organizationId, [sourceWorkspaceId, workspaceId]),
          ),
        )
        .orderBy(asc(member.organizationId))
        .for("key share"),
    ),
});

const lockCopyRows = findRows({
  Request: CopyWorkspacesSchema,
  decode: SEALED_ROW_DECODERS,
  execute: (key) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(accountProviderKey)
        .where(
          and(
            eq(accountProviderKey.userId, key.userId),
            inArray(accountProviderKey.organizationId, [key.sourceWorkspaceId, key.workspaceId]),
            known(),
          ),
        )
        .orderBy(
          asc(accountProviderKey.organizationId),
          asc(accountProviderKey.provider),
          asc(accountProviderKey.kind),
          asc(accountProviderKey.position),
          asc(accountProviderKey.createdAt),
          asc(accountProviderKey.id),
        )
        .for("update"),
    ),
});

const writeCopiedRow = SqlSchema.void({
  Request: Schema.Struct({
    ...SavedSchema.fields,
    replaceId: Schema.NullOr(Schema.String),
    status: Schema.Literals(Object.values(PROVIDER_KEY_STATUS)),
    statusAt: Schema.Date,
    forAgents: Schema.Boolean,
    limitResetsAt: Schema.NullOr(Schema.Date),
    usageWindows: SEALED_ROW_DECODERS.usageWindows,
    usageHeardAt: Schema.NullOr(Schema.Date),
    offeredModels: SEALED_ROW_DECODERS.offeredModels,
    stopAtPercent: Schema.NullOr(Schema.Int),
    position: Schema.Int,
    label: Schema.NullOr(Schema.String),
    accountEmail: Schema.NullOr(Schema.String),
  }),
  execute: (write) =>
    Database.use((db) => {
      const { createdAt, usageAskedAt, ...saved } = savedColumns(write);

      const credential = {
        ...saved,
        status: write.status,
        statusAt: write.statusAt,
        limitResetsAt: write.limitResetsAt,
        usageWindows: write.usageWindows,
        usageHeardAt: write.usageHeardAt,
        offeredModels: write.offeredModels,
      };

      if (write.replaceId !== null) {
        return db
          .update(accountProviderKey)
          .set({
            ...credential,
            accountEmail: sql`coalesce(${accountProviderKey.accountEmail}, ${write.accountEmail}::text)`,
            stopAtPercent: sql`least(${accountProviderKey.stopAtPercent}, ${write.stopAtPercent}::int)`,
          })
          .where(and(ofKind(write), eq(accountProviderKey.id, write.replaceId)));
      }

      return db.insert(accountProviderKey).values({
        ...credential,
        createdAt,
        usageAskedAt,
        organizationId: write.workspaceId,
        userId: write.userId,
        provider: write.provider,
        kind: write.kind,
        forAgents: write.forAgents,
        stopAtPercent: write.stopAtPercent,
        position: write.position,
        label: write.label,
        accountEmail: write.accountEmail,
      });
    }),
});

function openedKey(
  ring: KeyRing,
  userId: string,
  row: SealedProviderKey & {
    readonly provider: ProviderKeyProvider;
    readonly kind: ProviderKeyKind;
  },
) {
  return Result.getOrUndefined(
    openProviderKey(ring, { userId, provider: row.provider, kind: row.kind }, row),
  );
}

const sameSecret = Redacted.makeEquivalence(Equivalence.strictEqual<string>());

type CredentialIdentity = Pick<ProviderKeyRow, "provider" | "kind" | "baseUrl">;

function sameCredential(
  left: CredentialIdentity,
  right: CredentialIdentity,
  leftSecret: Redacted.Redacted<string> | undefined,
  rightSecret: Redacted.Redacted<string>,
): boolean {
  return (
    left.provider === right.provider &&
    left.kind === right.kind &&
    left.baseUrl === right.baseUrl &&
    leftSecret !== undefined &&
    sameSecret(leftSecret, rightSecret)
  );
}

type CopyCandidate = RowOf<typeof findCopyCandidates>;

type Source = AvailableConnection["sources"][number];

export interface KeysReader {
  readonly userId: string;
  readonly workspaceId: string;
  readonly ring: KeyRing;
}

export function listOtherWorkspaceProviderKeys({
  userId,
  workspaceId,
  ring,
}: KeysReader): TaskStoreEffect<readonly AvailableConnection[]> {
  return Effect.map(findCopyCandidates({ userId }), (rows) => {
    const groups: {
      row: CopyCandidate;
      secret: Redacted.Redacted<string>;
      sources: [Source, ...Source[]];
    }[] = [];

    for (const row of rows) {
      const secret = openedKey(ring, userId, row);

      if (secret === undefined) continue;
      const source = { workspaceId: row.workspaceId, workspaceName: row.workspaceName };
      const match = groups.find((group) => sameCredential(group.row, row, group.secret, secret));

      if (match === undefined) {
        groups.push({ row, secret, sources: [source] });
      } else if (
        match.row.label === null &&
        match.row.accountEmail === null &&
        row.accountEmail !== null
      ) {
        match.row = row;
        match.sources = [
          source,
          ...match.sources.filter((entry) => entry.workspaceId !== source.workspaceId),
        ];
      } else if (!match.sources.some((entry) => entry.workspaceId === source.workspaceId)) {
        match.sources.push(source);
      }
    }

    return groups.flatMap(({ row, sources }) => {
      if (sources.some((source) => source.workspaceId === workspaceId)) return [];

      return [
        {
          id: row.id,
          provider: row.provider,
          kind: row.kind,
          addedAt: row.createdAt.getTime(),
          hint: row.kind === PROVIDER_KEY_KIND.API_KEY ? row.hint : "",
          ...(row.label === null ? undefined : { label: row.label }),
          ...(row.kind === PROVIDER_KEY_KIND.API_KEY ||
          row.label !== null ||
          row.accountEmail === null
            ? undefined
            : { email: row.accountEmail }),
          ...(row.baseUrl === null ? undefined : { baseUrl: row.baseUrl }),
          sources,
        },
      ];
    });
  });
}

interface ProviderKeyCopy extends KeysReader {
  readonly sourceWorkspaceId: string;
  readonly providers: readonly ProviderKeyProvider[];
  readonly now: Date;
  readonly sourceCredentialId?: string;
}

export function copyProviderKeysToWorkspace({
  userId,
  sourceWorkspaceId,
  workspaceId,
  providers,
  ring,
  now,
  sourceCredentialId,
}: ProviderKeyCopy): TaskStoreEffect<
  Option.Option<{
    readonly copied: readonly ProviderKeyProvider[];
    readonly connected: readonly ProviderKeyProvider[];
  }>
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, hashtextextended(${userId}, ${COPY_LOCK_SEED})))`;
        const pair = { userId, sourceWorkspaceId, workspaceId };
        const memberships = yield* lockCopyMemberships(pair);

        if (memberships.length !== 2) return Option.none();

        const rows = yield* lockCopyRows(pair);

        const source = rows.filter(
          (row) =>
            row.organizationId === sourceWorkspaceId &&
            providers.includes(row.provider) &&
            (sourceCredentialId === undefined || row.id === sourceCredentialId),
        );

        const destination = rows.filter((row) => row.organizationId === workspaceId);

        const existing = destination.map((row) => ({
          provider: row.provider,
          kind: row.kind,
          baseUrl: row.baseUrl,
          position: row.position,
          secret: openedKey(ring, userId, row),
          usageHeardAt: row.usageHeardAt,
          usageWindows: row.usageWindows,
          replaceId: CONNECTED_PROVIDER_KEY_STATUSES.includes(row.status) ? null : row.id,
        }));

        const covered = new Set(
          existing
            .filter((entry) => entry.replaceId === null && entry.secret !== undefined)
            .map((entry) => entry.provider),
        );

        const copied: ProviderKeyProvider[] = [];
        const connected = new Set<ProviderKeyProvider>();

        for (const row of source) {
          const { provider, kind, baseUrl } = row;

          if (
            kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH ||
            !CONNECTED_PROVIDER_KEY_STATUSES.includes(row.status)
          )
            continue;
          const secret = openedKey(ring, userId, row);

          if (secret === undefined) continue;
          connected.add(provider);

          if (sourceCredentialId === undefined && covered.has(provider)) continue;
          const providerRows = existing.filter((entry) => entry.provider === provider);

          const matches = providerRows.filter((entry) =>
            sameCredential(entry, row, entry.secret, secret),
          );

          if (matches.some((entry) => entry.replaceId === null)) continue;
          const match = matches[0];

          const usage =
            match?.usageHeardAt != null &&
            (row.usageHeardAt === null || match.usageHeardAt > row.usageHeardAt)
              ? match
              : row;

          const position = match?.position ?? bottomOf(providerRows);
          const sealed = sealProviderKey(ring, { userId, provider, kind }, secret);

          yield* writeCopiedRow({
            replaceId: match?.replaceId ?? null,
            userId,
            workspaceId,
            provider,
            kind,
            ...sealed,
            hint: row.hint,
            status: row.status,
            statusAt: row.statusAt,
            fastAccess: row.fastAccess,
            accessExpiresAt: row.accessExpiresAt,
            forAgents: row.forAgents,
            limitResetsAt: row.limitResetsAt,
            usageWindows: usage.usageWindows,
            usageHeardAt: usage.usageHeardAt,
            offeredModels: row.offeredModels,
            stopAtPercent: row.stopAtPercent,
            position,
            label: row.label,
            accountEmail: row.accountEmail,
            baseUrl,
            now,
          });

          if (match === undefined)
            existing.push({
              provider,
              kind,
              baseUrl,
              position,
              secret,
              replaceId: null,
              usageHeardAt: row.usageHeardAt,
              usageWindows: row.usageWindows,
            });
          else match.replaceId = null;
          copied.push(provider);
        }

        return Option.some({ copied, connected: [...connected] });
      }),
    ),
  );
}

export function listEveryProviderKeyRow(): TaskStoreEffect<readonly OwnedProviderKeyRow[]> {
  return findEveryRow(undefined);
}

export function rewrapProviderKeyRow(
  row: OwnedProviderKeyRow,
  rewrapped: SealedProviderKey,
): TaskStoreEffect<boolean> {
  return Effect.map(
    rewrapRow({
      userId: row.userId,
      organizationId: row.organizationId,
      id: row.id,
      fromVersion: row.keyVersion,
      sealedKey: row.sealedKey,
      keyVersion: rewrapped.keyVersion,
      sealedDataKey: rewrapped.sealedDataKey,
    }),
    (moved) => moved.length > 0,
  );
}
