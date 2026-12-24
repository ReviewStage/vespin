BEGIN TRANSACTION;
CREATE TABLE cursor (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  cursor TEXT,
  PRIMARY KEY (read, workspace)
) WITHOUT ROWID;
INSERT INTO "cursor" VALUES('taskList','w1','{"syncId":"7"}');
CREATE TABLE draft (
  task TEXT PRIMARY KEY,
  draft TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE held (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (read, workspace, key)
) WITHOUT ROWID;
INSERT INTO "held" VALUES('taskList','w1','task','t1',1);
INSERT INTO "held" VALUES('taskList','w1','task','t2',0);
CREATE TABLE held_read (
  read TEXT NOT NULL,
  key TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  json TEXT NOT NULL,
  PRIMARY KEY (read, key)
) WITHOUT ROWID;
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
INSERT INTO "meta" VALUES('rowsGeneration','2');
INSERT INTO "meta" VALUES('schemaHash','a8f473b029932b18c5a8fd4a2e8c2b32594d40b8dda6fb873b58ea51c217c81a');
CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  input TEXT NOT NULL,
  kept_at INTEGER
);
INSERT INTO "outbox" VALUES(1,'tasks.rename','k1','{"taskId":"t1"}',5);
INSERT INTO "outbox" VALUES(2,'tasks.rename','k2','{"taskId":"t2"}',6);
CREATE TABLE refused (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entry TEXT NOT NULL
);
CREATE TABLE row (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (kind, key)
) WITHOUT ROWID;
INSERT INTO "row" VALUES('task','t1','{"id":"t1","name":"First"}');
INSERT INTO "row" VALUES('task','t2','{"id":"t2","name":"Second"}');
CREATE INDEX held_row ON held (kind, key);
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('outbox',2);
COMMIT;
