BEGIN TRANSACTION;
CREATE TABLE applied_tx (
         collection_id TEXT NOT NULL,
         term INTEGER NOT NULL,
         seq INTEGER NOT NULL,
         tx_id TEXT NOT NULL,
         row_version INTEGER NOT NULL,
         replay_json TEXT,
         replay_requires_full_reload INTEGER NOT NULL DEFAULT 0,
         applied_at INTEGER NOT NULL,
         PRIMARY KEY (collection_id, term, seq)
       );
INSERT INTO "applied_tx" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6',1,1,'5d17f09a-8289-449a-af2d-69a5311ebdb8',1,'{"txId":"5d17f09a-8289-449a-af2d-69a5311ebdb8","latestRowVersion":1,"changedRows":[{"key":"turn-1","value":{"id":"turn-1","agentId":"agent-1","call":"call-1","seq":1,"text":"Ship it"}}],"deletedKeys":[],"rowMetadataMutations":[{"type":"delete","key":"turn-1"}],"collectionMetadataMutations":[{"type":"set","key":"turns","value":{"":{"syncId":"9"}}}]}',0,1798143250);
CREATE TABLE "c_c75pinv_1i" (
         key TEXT PRIMARY KEY,
         value TEXT NOT NULL,
         metadata TEXT,
         row_version INTEGER NOT NULL
       );
INSERT INTO "c_c75pinv_1i" VALUES('s:turn-1','{"id":"turn-1","agentId":"agent-1","call":"call-1","seq":1,"text":"Ship it"}',NULL,1);
CREATE TABLE cache_generation (
         logical_id TEXT NOT NULL,
         generation INTEGER NOT NULL,
         physical_id TEXT NOT NULL UNIQUE,
         retired INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (logical_id, generation)
       );
INSERT INTO "cache_generation" VALUES('turn',0,'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6',0);
CREATE TABLE cache_generation_claim (
         claim_id TEXT PRIMARY KEY,
         logical_id TEXT NOT NULL,
         physical_id TEXT NOT NULL,
         expires_at_ms INTEGER NOT NULL
       );
CREATE TABLE cache_generation_sequence (
         logical_id TEXT PRIMARY KEY,
         next_generation INTEGER NOT NULL
       );
CREATE TABLE collection_expected_keys (
         collection_id TEXT NOT NULL,
         key TEXT NOT NULL,
         PRIMARY KEY (collection_id, key)
       );
INSERT INTO "collection_expected_keys" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6','s:turn-1');
CREATE TABLE collection_metadata (
         collection_id TEXT NOT NULL,
         key TEXT NOT NULL,
         value TEXT NOT NULL,
         updated_at INTEGER NOT NULL,
         PRIMARY KEY (collection_id, key)
       );
INSERT INTO "collection_metadata" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6','turns','{"":{"syncId":"9"}}',1798143250);
CREATE TABLE collection_registry (
         collection_id TEXT PRIMARY KEY,
         table_name TEXT NOT NULL UNIQUE,
         tombstone_table_name TEXT NOT NULL UNIQUE,
         schema_version INTEGER NOT NULL,
         updated_at INTEGER NOT NULL
       );
INSERT INTO "collection_registry" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6','c_c75pinv_1i','t_c75pinv_1i',1,1798143250);
CREATE TABLE collection_reset_epoch (
         collection_id TEXT PRIMARY KEY,
         reset_epoch INTEGER NOT NULL,
         updated_at INTEGER NOT NULL
       );
INSERT INTO "collection_reset_epoch" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6',0,1798143250);
CREATE TABLE collection_version (
         collection_id TEXT PRIMARY KEY,
         latest_row_version INTEGER NOT NULL,
         key_set_evidence_available INTEGER NOT NULL DEFAULT 0,
         key_set_evidence_incompatible INTEGER NOT NULL DEFAULT 0,
         source_progress_incompatible INTEGER NOT NULL DEFAULT 0
       );
INSERT INTO "collection_version" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6',1,1,0,0);
CREATE TABLE kind_opened (
  name TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;
INSERT INTO "kind_opened" VALUES('turn',1);
CREATE TABLE leader_term (
         collection_id TEXT PRIMARY KEY,
         latest_term INTEGER NOT NULL
       );
INSERT INTO "leader_term" VALUES('tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6',1);
CREATE TABLE persisted_index_registry (
         collection_id TEXT NOT NULL,
         signature TEXT NOT NULL,
         index_name TEXT NOT NULL,
         expression_sql TEXT NOT NULL,
         where_sql TEXT,
         removed INTEGER NOT NULL DEFAULT 0,
         created_at INTEGER NOT NULL,
         updated_at INTEGER NOT NULL,
         last_used_at INTEGER NOT NULL,
         PRIMARY KEY (collection_id, signature)
       );
ANALYZE "sqlite_master";
INSERT INTO "sqlite_stat1" VALUES('collection_metadata','sqlite_autoindex_collection_metadata_1','1 1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_expected_keys','sqlite_autoindex_collection_expected_keys_1','1 1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_version','sqlite_autoindex_collection_version_1','1 1');
INSERT INTO "sqlite_stat1" VALUES('applied_tx','idx_applied_tx_collection_tx_id','1 1 1');
INSERT INTO "sqlite_stat1" VALUES('applied_tx','sqlite_autoindex_applied_tx_1','1 1 1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_registry','sqlite_autoindex_collection_registry_3','1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_registry','sqlite_autoindex_collection_registry_2','1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_registry','sqlite_autoindex_collection_registry_1','1 1');
INSERT INTO "sqlite_stat1" VALUES('c_c75pinv_1i','c_c75pinv_1i_row_version_idx','1 1');
INSERT INTO "sqlite_stat1" VALUES('c_c75pinv_1i','sqlite_autoindex_c_c75pinv_1i_1','1 1');
INSERT INTO "sqlite_stat1" VALUES('collection_reset_epoch','sqlite_autoindex_collection_reset_epoch_1','1 1');
INSERT INTO "sqlite_stat1" VALUES('leader_term','sqlite_autoindex_leader_term_1','1 1');
INSERT INTO "sqlite_stat1" VALUES('kind_opened','kind_opened','1 1');
INSERT INTO "sqlite_stat1" VALUES('cache_generation','cache_generation_head','1 1');
INSERT INTO "sqlite_stat1" VALUES('cache_generation','sqlite_autoindex_cache_generation_2','1 1 1');
INSERT INTO "sqlite_stat1" VALUES('cache_generation','sqlite_autoindex_cache_generation_1','1 1');
CREATE TABLE "t_c75pinv_1i" (
         key TEXT PRIMARY KEY,
         value TEXT,
         row_version INTEGER NOT NULL,
         deleted_at TEXT NOT NULL
       );
CREATE UNIQUE INDEX cache_generation_head
       ON cache_generation (logical_id) WHERE retired = 0;
CREATE INDEX idx_applied_tx_collection_tx_id
       ON applied_tx (collection_id, tx_id);
CREATE INDEX "c_c75pinv_1i_row_version_idx"
       ON "c_c75pinv_1i" (row_version);
CREATE INDEX "t_c75pinv_1i_row_version_idx"
       ON "t_c75pinv_1i" (row_version);
CREATE TRIGGER "c_c75pinv_1i_key_evidence_insert"
       AFTER INSERT ON "c_c75pinv_1i"
       WHEN EXISTS (
         SELECT 1
         FROM collection_version
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6'
           AND key_set_evidence_available = 1
       ) AND NOT EXISTS (
         SELECT 1
         FROM collection_expected_keys
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6'
           AND key = NEW.key
       )
       BEGIN
         UPDATE collection_version
         SET key_set_evidence_incompatible = 1
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6';
       END;
CREATE TRIGGER "c_c75pinv_1i_key_evidence_delete"
       AFTER DELETE ON "c_c75pinv_1i"
       WHEN EXISTS (
         SELECT 1
         FROM collection_version
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6'
           AND key_set_evidence_available = 1
       ) AND EXISTS (
         SELECT 1
         FROM collection_expected_keys
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6'
           AND key = OLD.key
       )
       BEGIN
         UPDATE collection_version
         SET key_set_evidence_incompatible = 1
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6';
       END;
CREATE TRIGGER "c_c75pinv_1i_key_evidence_update"
       AFTER UPDATE OF key ON "c_c75pinv_1i"
       WHEN OLD.key <> NEW.key AND EXISTS (
         SELECT 1
         FROM collection_version
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6'
           AND key_set_evidence_available = 1
       )
       BEGIN
         UPDATE collection_version
         SET key_set_evidence_incompatible = 1
         WHERE collection_id = 'tanstack-db-cache:538f12bd-735f-4f48-8325-2e77d2fb95b6';
       END;
COMMIT;
