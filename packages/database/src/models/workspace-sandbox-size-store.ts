import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import type { ManagedWorkspaceDatabase } from "../core/scoped-db.js";
import { workspaceSandboxSetting as setting } from "../schemas/workspace-sandbox-setting.js";
import { workspaceSandboxSize as size } from "../schemas/workspace-sandbox-size.js";

type SizeEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const VcpusSchema = Schema.Literals(SANDBOX_VCPU_SIZES);

const findVcpus = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ vcpus: VcpusSchema }),
  execute: (organizationId) =>
    Database.use((db) =>
      db.select({ vcpus: size.vcpus }).from(size).where(eq(size.organizationId, organizationId)),
    ),
});

const findAllVcpus = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ organizationId: Schema.String, vcpus: VcpusSchema }),
  execute: (organizationIds) =>
    Database.use((db) =>
      db
        .select({ organizationId: size.organizationId, vcpus: size.vcpus })
        .from(size)
        .where(inArray(size.organizationId, [...organizationIds])),
    ),
});

const upsertVcpus = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, vcpus: VcpusSchema, now: Schema.Date }),
  execute: ({ organizationId, vcpus, now }) =>
    Database.use((db) =>
      db
        .insert(size)
        .values({ organizationId, vcpus, updatedAt: now })
        .onConflictDoUpdate({ target: size.organizationId, set: { vcpus, updatedAt: now } }),
    ),
});

const upsertSetting = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, vcpus: VcpusSchema, now: Schema.Date }),
  execute: ({ organizationId, vcpus, now }) =>
    Database.use((db) =>
      db
        .insert(setting)
        .values({ organizationId, vcpus, updatedAt: now })
        .onConflictDoUpdate({ target: setting.organizationId, set: { vcpus, updatedAt: now } }),
    ),
});

export function readWorkspaceSandboxVcpus(
  organizationId: string,
  unchosen: SandboxVcpus,
): SizeEffect<SandboxVcpus> {
  return Effect.map(
    findVcpus(organizationId),
    Option.match({ onNone: () => unchosen, onSome: (row) => row.vcpus }),
  );
}

export function workspaceSandboxVcpusOf(
  organizationIds: readonly string[],
  unchosen: SandboxVcpus,
): SizeEffect<(organizationId: string) => SandboxVcpus> {
  if (organizationIds.length === 0) return Effect.succeed(() => unchosen);

  return Effect.map(findAllVcpus([...new Set(organizationIds)]), (rows) => {
    const chosen = new Map(rows.map((row) => [row.organizationId, row.vcpus]));

    return (organizationId) => chosen.get(organizationId) ?? unchosen;
  });
}

export function setWorkspaceSandboxVcpus(
  db: ManagedWorkspaceDatabase,
  vcpus: SandboxVcpus,
  now: Date,
): SizeEffect<void> {
  const write = { organizationId: db.workspace.id, vcpus, now };

  return inTransaction(Effect.andThen(upsertVcpus(write), upsertSetting(write)));
}
