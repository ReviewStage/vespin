import type { SqlStatement } from "@repo/host/account-sql";
import { DEVICE_STORED } from "@repo/host/device-stored";
import type { SqliteRow } from "@repo/host/kept-sqlite";
import { UNSEQUENCED } from "@repo/host/pool-rows";
import { SQLITE_MIGRATION_NAME, type SqliteMigrationName } from "@repo/host/storage-telemetry";
import { HELD_MARK, type StoredKind } from "@repo/sync";
import { TASK_SETTLED } from "@repo/wire/tasks";

interface CachedTable {
  readonly name: string;
  readonly version: number;
  readonly rows?: StoredKind;
  readonly derived?: readonly string[];
  readonly cursorOn?: string;
  readonly carriedBy?: SqliteMigrationName;
  readonly create: string;
}

const VERSION_KEY_PREFIX = "schema_version:";

export const META_TABLE = `CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;`;

export const STORED_VERSIONS = "SELECT key, value FROM meta";

const HELD_READ_IN_ORDER = "CREATE INDEX IF NOT EXISTS idx_held_read_lru ON held_read (at)";

const CURSORS_TABLE: CachedTable = {
  name: "sync_cursors",
  version: 1,
  create: `
CREATE TABLE sync_cursors (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  table_name TEXT NOT NULL,
  cursor TEXT,
  PRIMARY KEY (read, workspace)
) WITHOUT ROWID;`,
};

const SETTLED = TASK_SETTLED.map((status) => `'${status}'`).join(", ");

const WORKS_FOR_ADDED = `INSERT INTO agent_works_for (user_id, created_at, agent_id)
  SELECT DISTINCT value, new.created_at, new.id
  FROM json_each(ifnull(json_extract(new.payload, '$.worksFor'), json_array(new.started_by_user_id)))
  WHERE new.archived_at IS NULL AND value IS NOT NULL;`;

const CACHED_TABLES: readonly CachedTable[] = [
  CURSORS_TABLE,
  {
    name: "tasks",
    version: 3,
    rows: DEVICE_STORED.PLAN,
    carriedBy: SQLITE_MIGRATION_NAME.TASKS_CARRIED,
    create: `
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  parent_task_id TEXT,
  number INTEGER,
  status TEXT,
  is_settled INTEGER NOT NULL GENERATED ALWAYS AS (ifnull(status IN (${SETTLED}), 0)) STORED,
  pinned_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  owner_id TEXT,
  assignee_user_id TEXT,
  origin_agent_id TEXT,
  manager_agent_id TEXT,
  from_message_agent_id TEXT,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_tasks_ws_open ON tasks (workspace_id, is_settled, created_at DESC, id DESC);
CREATE INDEX idx_tasks_ws_pinned ON tasks (workspace_id, created_at DESC, id DESC) WHERE pinned_at IS NOT NULL;
CREATE INDEX idx_tasks_ws_updated ON tasks (workspace_id, updated_at DESC, id DESC);
CREATE INDEX idx_tasks_updated ON tasks (updated_at DESC, id DESC);
CREATE INDEX idx_tasks_parent ON tasks (parent_task_id, created_at DESC, id DESC) WHERE parent_task_id IS NOT NULL;
CREATE INDEX idx_tasks_created ON tasks (created_at DESC, id DESC);
CREATE INDEX idx_tasks_number ON tasks (number, created_at DESC, id DESC) WHERE number IS NOT NULL;
CREATE INDEX idx_tasks_assignee ON tasks (assignee_user_id, created_at DESC, id DESC) WHERE assignee_user_id IS NOT NULL;
CREATE INDEX idx_tasks_owner ON tasks (owner_id, created_at DESC, id DESC) WHERE owner_id IS NOT NULL;
CREATE INDEX idx_tasks_origin_agent ON tasks (origin_agent_id, created_at DESC, id DESC) WHERE origin_agent_id IS NOT NULL;
CREATE INDEX idx_tasks_manager_agent ON tasks (manager_agent_id, created_at DESC, id DESC) WHERE manager_agent_id IS NOT NULL;
CREATE INDEX idx_tasks_from_mgr ON tasks (from_message_agent_id, created_at DESC, id DESC) WHERE from_message_agent_id IS NOT NULL;`,
  },
  {
    name: "agents",
    version: 2,
    rows: DEVICE_STORED.AGENT,
    carriedBy: SQLITE_MIGRATION_NAME.AGENTS_CARRIED,
    derived: ["agent_works_for"],
    create: `
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  task_id TEXT,
  kind TEXT,
  archived_at INTEGER,
  pinned_at INTEGER,
  created_at INTEGER NOT NULL,
  started_by_user_id TEXT,
  started_by_agent_id TEXT,
  started_from_agent_id TEXT,
  from_message_agent_id TEXT,
  has_pr INTEGER NOT NULL DEFAULT 0,
  grace_end_at INTEGER,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_agents_created ON agents (created_at, id);
CREATE INDEX idx_agents_ws_created ON agents (workspace_id, created_at, id);
CREATE INDEX idx_agents_ws_active ON agents (workspace_id, archived_at, created_at, id);
CREATE INDEX idx_agents_task ON agents (task_id, created_at, id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_agents_ws_kind ON agents (workspace_id, kind, archived_at, created_at, id);
CREATE INDEX idx_agents_pinned ON agents (pinned_at, id) WHERE pinned_at IS NOT NULL AND archived_at IS NULL;
CREATE INDEX idx_agents_started_by ON agents (started_by_agent_id, created_at, id) WHERE started_by_agent_id IS NOT NULL AND archived_at IS NULL;
CREATE INDEX idx_agents_started_from ON agents (started_from_agent_id, created_at, id) WHERE started_from_agent_id IS NOT NULL;
CREATE INDEX idx_agents_from_mgr ON agents (from_message_agent_id, created_at, id) WHERE from_message_agent_id IS NOT NULL;
CREATE TABLE agent_works_for (
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  agent_id TEXT NOT NULL,
  PRIMARY KEY (user_id, created_at, agent_id)
) WITHOUT ROWID;
CREATE INDEX idx_agent_works_for_agent ON agent_works_for (agent_id);
CREATE TRIGGER agent_works_for_added AFTER INSERT ON agents BEGIN
  ${WORKS_FOR_ADDED}
END;
CREATE TRIGGER agent_works_for_removed AFTER DELETE ON agents BEGIN
  DELETE FROM agent_works_for WHERE agent_id = old.id;
END;
CREATE TRIGGER agent_works_for_changed AFTER UPDATE ON agents BEGIN
  DELETE FROM agent_works_for WHERE agent_id = old.id;
  ${WORKS_FOR_ADDED}
END;`,
  },
  {
    name: "inbox_threads",
    version: 2,
    rows: DEVICE_STORED.INBOX_THREAD,
    carriedBy: SQLITE_MIGRATION_NAME.INBOX_CARRIED,
    create: `
CREATE TABLE inbox_threads (
  id TEXT PRIMARY KEY,
  agent_id TEXT,
  task_id TEXT,
  status TEXT NOT NULL,
  unread INTEGER,
  remind_at INTEGER,
  needs_attention INTEGER GENERATED ALWAYS AS (status = 'open' OR unread = 1 OR remind_at IS NOT NULL) STORED,
  updated_at INTEGER NOT NULL,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_inbox_attention ON inbox_threads (needs_attention, updated_at DESC, id DESC) WHERE needs_attention = 1;
CREATE INDEX idx_inbox_updated ON inbox_threads (updated_at DESC, id DESC);
CREATE INDEX idx_inbox_agent ON inbox_threads (agent_id, updated_at DESC, id DESC) WHERE agent_id IS NOT NULL;
CREATE INDEX idx_inbox_task ON inbox_threads (task_id, updated_at DESC, id DESC) WHERE task_id IS NOT NULL;`,
  },
  {
    name: "inbox_messages",
    version: 2,
    rows: DEVICE_STORED.INBOX_MESSAGE,
    derived: ["inbox_messages_fts"],
    cursorOn: "inbox_threads",
    carriedBy: SQLITE_MIGRATION_NAME.INBOX_CARRIED,
    create: `
CREATE TABLE inbox_messages (
  message_row INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  thread_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  words TEXT NOT NULL DEFAULT '',
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_inbox_messages_thread ON inbox_messages (thread_id, created_at, id);
CREATE VIRTUAL TABLE inbox_messages_fts USING fts5(
  words,
  content = 'inbox_messages',
  content_rowid = 'message_row',
  tokenize = 'trigram'
);
CREATE TRIGGER inbox_messages_fts_added AFTER INSERT ON inbox_messages BEGIN
  INSERT INTO inbox_messages_fts (rowid, words) VALUES (new.message_row, new.words);
END;
CREATE TRIGGER inbox_messages_fts_removed AFTER DELETE ON inbox_messages BEGIN
  INSERT INTO inbox_messages_fts (inbox_messages_fts, rowid, words) VALUES ('delete', old.message_row, old.words);
END;
CREATE TRIGGER inbox_messages_fts_changed AFTER UPDATE OF words ON inbox_messages WHEN old.words IS NOT new.words BEGIN
  INSERT INTO inbox_messages_fts (inbox_messages_fts, rowid, words) VALUES ('delete', old.message_row, old.words);
  INSERT INTO inbox_messages_fts (rowid, words) VALUES (new.message_row, new.words);
END;`,
  },
  {
    name: "messages",
    version: 3,
    rows: DEVICE_STORED.MESSAGE,
    create: `
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  agent_id TEXT,
  item_id TEXT,
  chat_id TEXT,
  thread_root TEXT,
  item_agent_id TEXT,
  top_level INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  client_key TEXT,
  pinned_at INTEGER,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_msg_chat_top ON messages (agent_id, top_level, seq DESC, id DESC) WHERE agent_id IS NOT NULL;
CREATE INDEX idx_msg_chat_id ON messages (agent_id, chat_id, seq DESC, id DESC) WHERE chat_id IS NOT NULL;
CREATE INDEX idx_msg_thread_root ON messages (thread_root, agent_id, seq DESC, id DESC) WHERE thread_root IS NOT NULL;
CREATE INDEX idx_msg_item ON messages (item_id, seq DESC, id DESC) WHERE item_id IS NOT NULL;
CREATE INDEX idx_msg_item_agent ON messages (item_agent_id, seq DESC, id DESC) WHERE item_agent_id IS NOT NULL;
CREATE INDEX idx_msg_unsequenced ON messages (seq DESC, id DESC) WHERE seq = ${UNSEQUENCED};
CREATE INDEX idx_msg_pinned ON messages (agent_id, seq DESC, id DESC) WHERE pinned_at IS NOT NULL;
CREATE INDEX idx_msg_client_key ON messages (client_key) WHERE client_key IS NOT NULL;`,
  },
  {
    name: "manager_threads",
    version: 1,
    rows: DEVICE_STORED.MANAGER_THREAD,
    create: `
CREATE TABLE manager_threads (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  latest_seq INTEGER NOT NULL,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_mgr_threads_latest ON manager_threads (latest_seq DESC, id DESC);
CREATE INDEX idx_mgr_threads_agent ON manager_threads (agent_id, latest_seq DESC, id DESC);`,
  },
  {
    name: "turns",
    version: 1,
    rows: DEVICE_STORED.TURN,
    create: `
CREATE TABLE turns (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  call TEXT NOT NULL,
  seq INTEGER NOT NULL,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_turns_transcript ON turns (agent_id, call, seq DESC, id DESC);`,
  },
  {
    name: "transcript_heads",
    version: 1,
    rows: DEVICE_STORED.TRANSCRIPT_HEAD,
    create: `
CREATE TABLE transcript_heads (
  id TEXT PRIMARY KEY,
  taken_at INTEGER,
  payload TEXT NOT NULL
) WITHOUT ROWID;`,
  },
  {
    name: "task_records",
    version: 1,
    rows: DEVICE_STORED.TASK_RECORD,
    carriedBy: SQLITE_MIGRATION_NAME.TASK_RECORDS_CARRIED,
    create: `
CREATE TABLE task_records (
  id TEXT PRIMARY KEY,
  taken_at INTEGER,
  payload TEXT NOT NULL
) WITHOUT ROWID;`,
  },
  {
    name: "comment_threads",
    version: 3,
    rows: DEVICE_STORED.COMMENT_THREAD,
    carriedBy: SQLITE_MIGRATION_NAME.COMMENT_THREADS_CARRIED,
    create: `
CREATE TABLE comment_threads (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  page_id TEXT,
  created_at INTEGER NOT NULL,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_comments_task ON comment_threads (task_id, created_at, id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_comments_page ON comment_threads (page_id, created_at, id) WHERE page_id IS NOT NULL;`,
  },
  {
    name: "pages",
    version: 2,
    rows: DEVICE_STORED.PAGE,
    carriedBy: SQLITE_MIGRATION_NAME.PAGES_CARRIED,
    create: `
CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  agent_id TEXT,
  at INTEGER NOT NULL,
  taken_at INTEGER,
  payload TEXT NOT NULL
);
CREATE INDEX idx_pages_task ON pages (task_id, at DESC, id DESC) WHERE task_id IS NOT NULL;
CREATE INDEX idx_pages_agent ON pages (agent_id, at DESC, id DESC) WHERE agent_id IS NOT NULL;`,
  },
  {
    name: "revisions",
    version: 2,
    rows: DEVICE_STORED.REVISION,
    carriedBy: SQLITE_MIGRATION_NAME.REVISIONS_CARRIED,
    create: `
CREATE TABLE revisions (
  id TEXT PRIMARY KEY,
  taken_at INTEGER,
  payload TEXT NOT NULL
) WITHOUT ROWID;`,
  },
];

function storedVersion({ version, rows }: CachedTable): string {
  return rows === undefined ? String(version) : `${version}.${rows.version}`;
}

function versionStored(table: CachedTable): SqlStatement {
  return {
    sql: "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
    params: [`${VERSION_KEY_PREFIX}${table.name}`, storedVersion(table)],
  };
}

function recreated(table: CachedTable): readonly SqlStatement[] {
  const { name, derived = [], cursorOn = name, carriedBy, create } = table;

  return [
    ...[...derived, name].map((table) => ({ sql: `DROP TABLE IF EXISTS ${table}` })),
    { sql: create },
    { sql: "DELETE FROM sync_cursors WHERE table_name IN (?, ?)", params: [name, cursorOn] },
    ...(carriedBy === undefined
      ? []
      : [{ sql: "DELETE FROM meta WHERE key = ?", params: [carriedBy] }]),
    versionStored(table),
  ];
}

function stillRead({ version, rows }: CachedTable, stored: string | undefined): boolean {
  if (rows?.readsFrom === undefined || stored === undefined) return false;
  const [tableVersion, rowsVersion] = stored.split(".").map(Number);

  return (
    tableVersion === version &&
    rowsVersion !== undefined &&
    rowsVersion >= rows.readsFrom &&
    rowsVersion < rows.version
  );
}

function readAgain(table: CachedTable): readonly SqlStatement[] {
  return [
    {
      sql: "DELETE FROM sync_cursors WHERE table_name = ? AND read <> ?",
      params: [table.name, HELD_MARK],
    },
    versionStored(table),
  ];
}

export function schemaStatements(meta: readonly SqliteRow[]): readonly SqlStatement[] {
  const stored = new Map(meta.map(({ key, value }) => [String(key), String(value)]));
  const storedOf = ({ name }: CachedTable) => stored.get(`${VERSION_KEY_PREFIX}${name}`);
  const stale = CACHED_TABLES.filter((table) => storedOf(table) !== storedVersion(table));

  return [
    { sql: HELD_READ_IN_ORDER },
    ...stale.flatMap((table) =>
      stillRead(table, storedOf(table)) ? readAgain(table) : recreated(table),
    ),
  ];
}

const ROW_KEY = {
  tasks: "id",
  agents: "id",
  inbox_threads: "id",
  inbox_messages: "id",
  messages: "id",
  manager_threads: "id",
  turns: "id",
  transcript_heads: "id",
  task_records: "id",
  comment_threads: "id",
  pages: "id",
  revisions: "id",
} as const;

export type AccountTable = keyof typeof ROW_KEY;

export function rowUpserted(table: AccountTable, row: SqliteRow): SqlStatement {
  const key = ROW_KEY[table];
  const columns = Object.keys(row);

  const changes = columns
    .filter((column) => column !== key)
    .map((column) =>
      column === "taken_at"
        ? `taken_at = ifnull(excluded.taken_at, ${table}.taken_at)`
        : `${column} = excluded.${column}`,
    );

  return {
    sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
ON CONFLICT (${key}) DO UPDATE SET ${changes.join(", ")}
WHERE excluded.taken_at IS NULL OR ${table}.taken_at IS NULL OR excluded.taken_at >= ${table}.taken_at`,
    params: Object.values(row),
  };
}
