import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/wire";
import { eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { ManagedWorkspaceDatabase } from "../core/scoped-db.js";
import { jsonMerged, OrganizationSettingsSchema } from "../preferences-json.js";
import { organization } from "../schemas/auth.js";

type SizeEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const STORED_VCPUS = sql`${organization.settings} #> '{sandboxSize,vcpus}'`;

const VCPU_SIZES = sql.raw(SANDBOX_VCPU_SIZES.map((vcpus) => `'${vcpus}'::jsonb`).join(", "));

export const CHOSEN_SANDBOX_VCPUS = sql<SandboxVcpus | null>`case when ${STORED_VCPUS} in (${VCPU_SIZES}) then (${STORED_VCPUS})::integer end`;

const findSettings = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ settings: OrganizationSettingsSchema }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ settings: organization.settings })
        .from(organization)
        .where(eq(organization.id, organizationId)),
    ),
});

const findAllSettings = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ organizationId: Schema.String, settings: OrganizationSettingsSchema }),
  execute: (organizationIds) =>
    Database.use((db) =>
      db
        .select({ organizationId: organization.id, settings: organization.settings })
        .from(organization)
        .where(inArray(organization.id, [...organizationIds])),
    ),
});

const mergeSettings = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, settings: OrganizationSettingsSchema }),
  execute: ({ organizationId, settings }) =>
    Database.use((db) =>
      db
        .update(organization)
        .set({ settings: jsonMerged(organization.settings, [], settings) })
        .where(eq(organization.id, organizationId)),
    ),
});

export function readWorkspaceSandboxVcpus(
  organizationId: string,
  unchosen: SandboxVcpus,
): SizeEffect<SandboxVcpus> {
  return Effect.map(
    findSettings(organizationId),
    Option.match({
      onNone: () => unchosen,
      onSome: ({ settings }) => settings.sandboxSize?.vcpus ?? unchosen,
    }),
  );
}

export function workspaceSandboxVcpusOf(
  organizationIds: readonly string[],
  unchosen: SandboxVcpus,
): SizeEffect<(organizationId: string) => SandboxVcpus> {
  if (organizationIds.length === 0) return Effect.succeed(() => unchosen);

  return Effect.map(findAllSettings([...new Set(organizationIds)]), (rows) => {
    const chosen = new Map(
      rows.map((row) => [row.organizationId, row.settings.sandboxSize?.vcpus]),
    );

    return (organizationId) => chosen.get(organizationId) ?? unchosen;
  });
}

export function setWorkspaceSandboxVcpus(
  db: ManagedWorkspaceDatabase,
  vcpus: SandboxVcpus,
  now: Date,
): SizeEffect<void> {
  return mergeSettings({
    organizationId: db.workspace.id,
    settings: { sandboxSize: { vcpus, updatedAt: now } },
  });
}
