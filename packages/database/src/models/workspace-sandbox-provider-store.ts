import { SANDBOX_PROVIDER, type SandboxProviderKey, StoredSandboxProviderSchema } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Data, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { workspaceSandboxProvider as chosen } from "../schemas/workspace-sandbox-provider.js";
import { workspaceSandboxSetting as setting } from "../schemas/workspace-sandbox-setting.js";

type ProviderEffect<A, E = never> = Effect.Effect<A, E | StoreFailure, DatabaseServices>;

export class WorkspaceSandboxProviderRefused extends Data.TaggedError(
  "WorkspaceSandboxProviderRefused",
)<{ readonly provider: SandboxProviderKey }> {}

const findProvider = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ provider: StoredSandboxProviderSchema }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ provider: chosen.provider })
        .from(chosen)
        .where(eq(chosen.organizationId, organizationId)),
    ),
});

const upsertProvider = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ organizationId, provider, now }) =>
    Database.use((db) =>
      db
        .insert(chosen)
        .values({ organizationId, provider, updatedAt: now })
        .onConflictDoUpdate({ target: chosen.organizationId, set: { provider, updatedAt: now } }),
    ),
});

const upsertSetting = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ organizationId, provider, now }) =>
    Database.use((db) =>
      db
        .insert(setting)
        .values({ organizationId, provider, updatedAt: now })
        .onConflictDoUpdate({ target: setting.organizationId, set: { provider, updatedAt: now } }),
    ),
});

export function readWorkspaceSandboxProvider(
  organizationId: string,
): ProviderEffect<SandboxProviderKey | undefined> {
  return Effect.map(findProvider(organizationId), (row) =>
    Option.getOrUndefined(Option.flatMap(row, (each) => Option.fromNullishOr(each.provider))),
  );
}

export function setWorkspaceSandboxProvider(
  organizationId: string,
  provider: SandboxProviderKey,
  now: Date,
): ProviderEffect<void, WorkspaceSandboxProviderRefused> {
  return provider === SANDBOX_PROVIDER.HOST
    ? Effect.fail(new WorkspaceSandboxProviderRefused({ provider }))
    : inTransaction(
        Effect.andThen(
          upsertProvider({ organizationId, provider, now }),
          upsertSetting({ organizationId, provider, now }),
        ),
      );
}
