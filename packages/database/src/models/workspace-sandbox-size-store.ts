import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { workspacePreference as preference } from "../schemas/workspace-preference.js";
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

const VcpusWriteSchema = Schema.Struct({
  organizationId: Schema.String,
  vcpus: VcpusSchema,
  now: Schema.Date,
});

const upsertVcpus = SqlSchema.void({
  Request: VcpusWriteSchema,
  execute: ({ organizationId, vcpus, now }) =>
    Database.use((db) =>
      db
        .insert(size)
        .values({ organizationId, vcpus, updatedAt: now })
        .onConflictDoUpdate({ target: size.organizationId, set: { vcpus, updatedAt: now } }),
    ),
});

const upsertPreferredVcpus = SqlSchema.void({
  Request: VcpusWriteSchema,
  execute: ({ organizationId, vcpus, now }) =>
    Database.use((db) =>
      db
        .insert(preference)
        .values({ organizationId, sandboxVcpus: vcpus, updatedAt: now })
        .onConflictDoUpdate({
          target: preference.organizationId,
          set: { sandboxVcpus: vcpus, updatedAt: now },
        }),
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
  organizationId: string,
  vcpus: SandboxVcpus,
  now: Date,
): SizeEffect<void> {
  const write = { organizationId, vcpus, now };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.andThen(upsertVcpus(write), upsertPreferredVcpus(write))),
  );
}
