import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { KEPT_ROWS_GENERATION_VALUE, keptRowsHash, META_KEY } from "../local-database.js";

const FIXTURES = new URL("../../fixtures/previous-store/", import.meta.url);

function laid(file: string, fixture: string): DatabaseSync {
  const database = new DatabaseSync(file);
  database.exec("PRAGMA auto_vacuum = INCREMENTAL");
  database.exec("PRAGMA journal_mode = WAL");
  database.exec(readFileSync(new URL(fixture, FIXTURES), "utf8"));

  return database;
}

export function previousStoreLaid(stateRoot: string, accountId: string): Effect.Effect<void> {
  return Effect.map(keptRowsHash, (hash) => {
    const folder = join(stateRoot, "accounts", accountId);
    mkdirSync(folder, { recursive: true });
    const local = laid(join(folder, "local.sqlite"), "local.sql");
    const meta = local.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");
    meta.run(META_KEY.SCHEMA_HASH, hash);
    meta.run(META_KEY.ROWS_GENERATION, KEPT_ROWS_GENERATION_VALUE);
    local.close();
    laid(join(folder, "collections.sqlite"), "collections.sql").close();
  });
}
