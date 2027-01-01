import type { AccountSql, SqlStatement } from "@repo/host/account-sql";
import { CHAT_KEPT_READ, DEVICE_STORED } from "@repo/host/device-stored";
import { OTHER_DATABASE } from "@repo/host/other-database";
import type { StoredKind } from "@repo/sync";
import type { AccountTable } from "./account-schema.js";

interface CarriedKind {
  readonly stored: StoredKind;
  readonly read: string;
  readonly table: AccountTable;
  readonly columns: Readonly<Record<string, string>>;
}

const CHAT_KINDS: readonly CarriedKind[] = [
  {
    stored: DEVICE_STORED.MESSAGE,
    read: CHAT_KEPT_READ.MESSAGES,
    table: "messages",
    columns: {
      id: "id",
      agent_id: "agentId",
      item_id: "itemId",
      chat_id: "chatId",
      thread_root: "threadRoot",
      item_agent_id: "item.agentId",
      top_level: "topLevel",
      seq: "seq",
      client_key: "clientKey",
      pinned_at: "pinnedAt",
    },
  },
  {
    stored: DEVICE_STORED.TURN,
    read: CHAT_KEPT_READ.TURNS,
    table: "turns",
    columns: { id: "id", agent_id: "agentId", call: "call", seq: "seq" },
  },
  {
    stored: DEVICE_STORED.TRANSCRIPT_HEAD,
    read: CHAT_KEPT_READ.TRANSCRIPT_HEADS,
    table: "transcript_heads",
    columns: { id: "id" },
  },
  {
    stored: DEVICE_STORED.MANAGER_THREAD,
    read: CHAT_KEPT_READ.MANAGER_THREADS,
    table: "manager_threads",
    columns: { id: "id", agent_id: "agentId", latest_seq: "latestSeq" },
  },
];

const CARRIED_KEY = "chat_carried";

const CARRIED = "SELECT value FROM main.meta WHERE key = ?";

const CARRIED_NOW = "INSERT INTO main.meta (key, value) VALUES (?, '1')";

async function kindCarried(
  sql: AccountSql,
  { stored, read, table, columns }: CarriedKind,
  other: string | undefined,
): Promise<readonly SqlStatement[]> {
  const from = other === undefined ? "main" : OTHER_DATABASE;

  const [collection] = await sql.all(
    `SELECT registry.collection_id AS id, registry.table_name AS rows
FROM ${from}.cache_generation AS generation
JOIN ${from}.collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.logical_id = ? AND generation.retired = 0 AND registry.schema_version = ?`,
    [stored.name, stored.version],
    other,
  );

  if (collection === undefined) return [];
  const taken = Object.values(columns).map((path) => `json_extract(value, '$.${path}')`);

  return [
    {
      sql: `INSERT INTO main.${table} (${Object.keys(columns).join(", ")}, payload)
SELECT ${taken.join(", ")}, value FROM ${from}."${collection.rows}"`,
    },
    {
      sql: `INSERT INTO main.sync_cursors (read, workspace, table_name, cursor)
SELECT mark.key, moved.key, ?, moved.value
FROM ${from}.collection_metadata AS mark, json_each(mark.value) AS moved
WHERE mark.collection_id = ? AND mark.key = ?`,
      params: [table, collection.id ?? null, read],
    },
  ];
}

export async function chatCarriedOver(sql: AccountSql, other?: string): Promise<void> {
  const carried = await sql.all(CARRIED, [CARRIED_KEY]);

  if (carried.length > 0) return;
  const from = other === undefined ? "main" : OTHER_DATABASE;

  const kept = await sql.all(
    `SELECT name FROM ${from}.sqlite_master WHERE type = 'table' AND name = 'collection_registry'`,
    [],
    other,
  );

  const statements: SqlStatement[] = [];

  if (kept.length > 0) {
    for (const kind of CHAT_KINDS) statements.push(...(await kindCarried(sql, kind, other)));
  }

  await sql.batch([...statements, { sql: CARRIED_NOW, params: [CARRIED_KEY] }], other);
}
