import type { RowsNow, RowWindow, StoredKind } from "@repo/sync";
import { Predicate, Schema } from "effect";
import type { KeptReadNow, LocalDatabaseValue } from "./local-database.js";

const INDEXES = `
SELECT registry.table_name AS tableName, indexed.expression_sql AS expressions
FROM cache_generation AS generation
JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
JOIN persisted_index_registry AS indexed ON indexed.collection_id = generation.physical_id
WHERE generation.logical_id = ? AND generation.retired = 0
  AND registry.schema_version = ? AND indexed.removed = 0
`;

const decodeIndexes = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      tableName: Schema.String,
      expressions: Schema.fromJsonString(Schema.Array(Schema.String)),
    }),
  ),
);

type Index = ReturnType<typeof decodeIndexes>[number];

const NOT_PLAIN_JSON = "__tanstack_db_persisted_type__";

const decodeTexts = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ value: Schema.String })));

const decodeRow = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

function expressionIn(index: Index, field: string): string | undefined {
  return index.expressions.find((sql) => sql.includes(`ELSE json_extract(value, '$.${field}')`));
}

function servedBy(indexes: readonly Index[], fields: readonly string[]) {
  for (const index of indexes) {
    const sqls = fields.flatMap((field) => expressionIn(index, field) ?? []);
    const [leading] = index.expressions;

    if (sqls.length === fields.length && leading !== undefined && sqls.includes(leading)) {
      return { table: index.tableName, sqls };
    }
  }

  return undefined;
}

function bound(value: string | boolean): LocalDatabaseValue {
  return Predicate.isBoolean(value) ? Number(value) : value;
}

export function keptRowsNow(readNow: KeptReadNow): RowsNow {
  return (stored: StoredKind, { where, newest }: RowWindow) => {
    const indexes = readNow(INDEXES, [stored.name, stored.version]);

    if (indexes === undefined) return undefined;

    const wanted = Object.entries(where).flatMap(([field, value]) =>
      value === undefined ? [] : [{ field, value }],
    );

    const fields = wanted.map(({ field }) => field);

    const served = servedBy(
      decodeIndexes(indexes),
      newest === undefined ? fields : [...fields, newest.by],
    );

    if (served === undefined) return undefined;
    const matched = served.sqls.slice(0, fields.length).map((sql) => `${sql} = ?`);
    const values = wanted.map(({ value }) => bound(value));
    const read = `SELECT value FROM "${served.table}" WHERE ${matched.join(" AND ")}`;

    const found =
      newest === undefined
        ? readNow(read, values)
        : readNow(`${read} ORDER BY ${served.sqls.at(-1)} DESC LIMIT ?`, [...values, newest.limit]);

    if (found === undefined) return undefined;
    const texts = decodeTexts(found).map(({ value }) => value);

    return texts.some((text) => text.includes(NOT_PLAIN_JSON))
      ? undefined
      : texts.map((text) => decodeRow(text));
  };
}
