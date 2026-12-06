import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { MIGRATIONS_FOLDER } from "../core/migrator.js";

const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

export function migrationStatements(migration: string): Effect.Effect<readonly string[]> {
  return Effect.promise(async () =>
    (await readFile(join(MIGRATIONS_FOLDER, migration, "migration.sql"), "utf8"))
      .split(STATEMENT_BREAKPOINT)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0),
  );
}
