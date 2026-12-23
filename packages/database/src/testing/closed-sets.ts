import { getColumnTable, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Database } from "../core/query.js";
import { knownName } from "../schemas/_helpers.js";

export const admitLaterBuildsValues = (column: AnyPgColumn) =>
  Database.use((db) =>
    db.execute(
      sql`alter table ${getColumnTable(column)} drop constraint if exists ${sql.identifier(knownName(column))}`,
    ),
  );
