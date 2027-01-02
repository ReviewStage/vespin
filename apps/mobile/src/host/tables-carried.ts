import type { AccountSql, SqlStatement } from "@repo/host/account-sql";
import type { ThreadMessage } from "@repo/host/inbox-messages";
import type { SqliteRow } from "@repo/host/kept-sqlite";
import { messageSaid } from "@repo/host/kept-words";
import { OTHER_DATABASE } from "@repo/host/other-database";
import { SQLITE_MIGRATION_NAME, type SqliteMigrationName } from "@repo/host/storage-telemetry";
import { HELD_MARK } from "@repo/sync";
import type { Migrating } from "./account-sqlite.js";
import {
  CHAT_KINDS,
  INBOX_MESSAGES,
  INBOX_THREADS,
  TASK_KINDS,
  type TableKind,
} from "./table-kinds.js";

const CARRIED = "SELECT value FROM main.meta WHERE key = ?";

const CARRIED_NOW = "INSERT INTO main.meta (key, value) VALUES (?, '1')";

const MESSAGES_A_PAGE = 500;

interface CarriedFrom {
  readonly sql: AccountSql;
  readonly other: string | undefined;
  readonly from: string;
}

interface Carry {
  readonly mark: SqliteMigrationName;
  readonly statements: (carried: CarriedFrom) => Promise<readonly SqlStatement[]>;
}

function keptCollection(
  { sql, other, from }: CarriedFrom,
  { stored }: TableKind,
): Promise<readonly SqliteRow[]> {
  return sql.all(
    `SELECT registry.collection_id AS id, registry.table_name AS rows, registry.schema_version AS version
FROM ${from}.cache_generation AS generation
JOIN ${from}.collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.logical_id = ? AND generation.retired = 0 AND registry.schema_version BETWEEN ? AND ?`,
    [stored.name, stored.readsFrom ?? stored.version, stored.version],
    other,
  );
}

const pathsOf = ({ columns }: TableKind, value: string) =>
  Object.values(columns).map((path) => `json_extract(${value}, '$.${path}')`);

async function kindCarried(
  carried: CarriedFrom,
  kind: TableKind,
): Promise<readonly SqlStatement[]> {
  const { from } = carried;
  const { stored, reads, table, columns } = kind;
  const [collection] = await keptCollection(carried, kind);

  if (collection === undefined) return [];

  const rows = {
    sql: `INSERT INTO main.${table} (${Object.keys(columns).join(", ")}, payload)
SELECT ${pathsOf(kind, "value").join(", ")}, value FROM ${from}."${collection.rows}"`,
  };

  const marks =
    collection.version === stored.version ? reads : reads.filter((read) => read === HELD_MARK);

  if (marks.length === 0) return [rows];

  return [
    rows,
    {
      sql: `INSERT INTO main.sync_cursors (read, workspace, table_name, cursor)
SELECT mark.key, moved.key, ?, moved.value
FROM ${from}.collection_metadata AS mark, json_each(mark.value) AS moved
WHERE mark.collection_id = ? AND mark.key IN (SELECT value FROM json_each(?))`,
      params: [table, collection.id ?? null, JSON.stringify(marks)],
    },
  ];
}

async function messagesCarried(carried: CarriedFrom): Promise<readonly SqlStatement[]> {
  const { sql, other, from } = carried;
  const [collection] = await keptCollection(carried, INBOX_MESSAGES);

  if (collection === undefined) return [];
  const kept = `${from}."${collection.rows}"`;
  const statements: SqlStatement[] = [];
  let after = "";

  for (;;) {
    const page = await sql.all(
      `SELECT key, value FROM ${kept} WHERE key > ? ORDER BY key LIMIT ${MESSAGES_A_PAGE}`,
      [after],
      other,
    );

    const last = page.at(-1);

    if (last === undefined) return statements;

    const said = page.map(({ key, value }) => {
      // SAFETY: the pool decoded each message before its collection kept it as JSON, under this same version.
      const message = JSON.parse(String(value)) as ThreadMessage;

      return [key, messageSaid(message)];
    });

    statements.push({
      sql: `INSERT INTO main.inbox_messages (${Object.keys(INBOX_MESSAGES.columns).join(", ")}, words, payload)
SELECT ${pathsOf(INBOX_MESSAGES, "kept.value").join(", ")}, json_extract(said.value, '$[1]'), kept.value
FROM json_each(?) AS said JOIN ${kept} AS kept ON kept.key = json_extract(said.value, '$[0]')`,
      params: [JSON.stringify(said)],
    });

    after = String(last.key);
  }
}

const CHAT_CARRY: Carry = {
  mark: SQLITE_MIGRATION_NAME.CHAT_CARRIED,
  statements: async (carried) => {
    const statements: SqlStatement[] = [];

    for (const kind of CHAT_KINDS) statements.push(...(await kindCarried(carried, kind)));

    return statements;
  },
};

const emptied = ({ table }: TableKind): readonly SqlStatement[] => [
  { sql: `DELETE FROM main.${table}` },
  { sql: "DELETE FROM main.sync_cursors WHERE table_name = ?", params: [table] },
];

const INBOX_CARRY: Carry = {
  mark: SQLITE_MIGRATION_NAME.INBOX_CARRIED,
  statements: async (carried) => {
    const messages = await messagesCarried(carried);

    const threads = await kindCarried(
      carried,
      messages.length === 0 ? { ...INBOX_THREADS, reads: [] } : INBOX_THREADS,
    );

    return threads.length === 0
      ? []
      : [...emptied(INBOX_MESSAGES), ...emptied(INBOX_THREADS), ...threads, ...messages];
  },
};

const TASK_CARRIES = TASK_KINDS.map(
  (kind): Carry => ({
    mark: kind.mark,
    statements: async (carried) => {
      const rows = await kindCarried(carried, kind);

      return rows.length === 0 ? [] : [...emptied(kind), ...rows];
    },
  }),
);

async function carriedOver(
  sql: AccountSql,
  { mark, statements }: Carry,
  other: string | undefined,
): Promise<void> {
  const from = other === undefined ? "main" : OTHER_DATABASE;

  const kept = await sql.all(
    `SELECT name FROM ${from}.sqlite_master WHERE type = 'table' AND name = 'collection_registry'`,
    [],
    other,
  );

  const carried = kept.length === 0 ? [] : await statements({ sql, other, from });
  await sql.batch([...carried, { sql: CARRIED_NOW, params: [mark] }], other);
}

export async function tablesCarriedOver(
  sql: AccountSql,
  other: string | undefined,
  migrating: Migrating,
  uncarried: (cause: unknown) => Promise<void>,
): Promise<void> {
  for (const carry of [CHAT_CARRY, INBOX_CARRY, ...TASK_CARRIES]) {
    try {
      await migrating(carry.mark, async () => {
        if ((await sql.all(CARRIED, [carry.mark])).length > 0) return;
        await carriedOver(sql, carry, other);
      });
    } catch (cause) {
      await uncarried(cause);
      await sql.batch([{ sql: CARRIED_NOW, params: [carry.mark] }]);
    }
  }
}
