import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { Redacted, Result } from "effect";
import { Pool } from "pg";

export interface SeededKey {
  readonly provider: ProviderKeyProvider;
  readonly label: string;
}

export interface WorkspaceSetup {
  readonly model: string;
  readonly permissionMode: AgentPermissionMode;
  readonly keys: readonly SeededKey[];
}

export interface SeededWorkspace {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

export interface SeededMember {
  readonly id: string;
  readonly home: SeededWorkspace;
  readonly other: SeededWorkspace;
}

function required(name: string): string {
  const value = process.env[name];

  if (value === undefined) throw new Error(`${name} is not set`);

  return value;
}

export function openDatabase(): Pool {
  return new Pool({
    connectionString: readFileSync(required("E2E_DATABASE_URL_FILE"), "utf8").trim(),
    max: 2,
  });
}

function newWorkspace(name: string): SeededWorkspace {
  const id = randomUUID();

  return { id, name, slug: `${name.toLowerCase()}-${id.slice(0, 8)}` };
}

async function seedWorkspace(
  database: Pool,
  userId: string,
  workspace: SeededWorkspace,
  setup: WorkspaceSetup,
): Promise<void> {
  const ring = Result.getOrThrow(
    parseKeyRing(Redacted.make(required("PROVIDER_KEY_ENCRYPTION_KEYS"))),
  );

  await database.query(
    "insert into organization (id, name, slug, created_at) values ($1, $2, $3, now())",
    [workspace.id, workspace.name, workspace.slug],
  );
  await database.query(
    `insert into member (id, organization_id, user_id, role, created_at)
     values ($1, $2, $3, 'owner', now())`,
    [randomUUID(), workspace.id, userId],
  );
  await database.query(
    `insert into workspace_member_preference
       (organization_id, user_id, agent_model, agent_effort, agent_permission_mode)
     values ($1, $2, $3, 'medium', $4)
     on conflict (organization_id, user_id) do update
       set agent_model = excluded.agent_model,
           agent_effort = excluded.agent_effort,
           agent_permission_mode = excluded.agent_permission_mode`,
    [workspace.id, userId, setup.model, setup.permissionMode],
  );

  for (const [position, { provider, label }] of setup.keys.entries()) {
    const sealed = sealProviderKey(
      ring,
      { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY },
      Redacted.make(`e2e-${randomUUID()}`),
    );

    await database.query(
      `insert into account_provider_key
         (user_id, organization_id, provider, key_version, sealed_data_key, sealed_key,
          hint, status, status_at, created_at, label, position)
       values ($1, $2, $3, $4, $5, $6, '0000', $7, now(), now(), $8, $9)`,
      [
        userId,
        workspace.id,
        provider,
        sealed.keyVersion,
        sealed.sealedDataKey,
        sealed.sealedKey,
        PROVIDER_KEY_STATUS.VERIFIED,
        label,
        position,
      ],
    );
  }
}

export async function seedMember(
  database: Pool,
  setup: { readonly home: WorkspaceSetup; readonly other: WorkspaceSetup },
): Promise<SeededMember> {
  const id = randomUUID();
  const home = newWorkspace("Harbor");
  const other = newWorkspace("Orchard");

  await database.query(
    `insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)`,
    [id, home.name, `${id}@example.test`],
  );
  await database.query(
    "insert into account_preference (user_id, setup_finished) values ($1, true)",
    [id],
  );
  await seedWorkspace(database, id, home, setup.home);
  await database.query(
    "insert into personal_workspace (user_id, organization_id, created_at) values ($1, $2, now())",
    [id, home.id],
  );
  await seedWorkspace(database, id, other, setup.other);

  return { id, home, other };
}

export async function storedKeyLabels(
  database: Pool,
  userId: string,
  workspace: SeededWorkspace,
): Promise<readonly string[]> {
  const { rows } = await database.query<{ label: string }>(
    `select label from account_provider_key
     where user_id = $1 and organization_id = $2 order by label`,
    [userId, workspace.id],
  );

  return rows.map((row) => row.label);
}

export async function storedChoice(
  database: Pool,
  userId: string,
  workspace: SeededWorkspace,
): Promise<{ readonly model: string; readonly permissionMode: string } | undefined> {
  const { rows } = await database.query<{ model: string; permissionMode: string }>(
    `select agent_model as model, agent_permission_mode as "permissionMode"
     from workspace_member_preference where user_id = $1 and organization_id = $2`,
    [userId, workspace.id],
  );

  return rows[0];
}
