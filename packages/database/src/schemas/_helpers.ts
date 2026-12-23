import { getColumnTable, getTableName, sql } from "drizzle-orm";
import { type AnyPgColumn, check, customType, timestamp } from "drizzle-orm/pg-core";

export const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const createdAt = () => timestamptz("created_at").notNull().defaultNow();

export const updatedAt = () => timestamptz("updated_at").notNull().defaultNow();

export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});

export const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => "tsvector",
});

export const literal = (value: string) => sql.raw(`'${value}'`);

export const bound = (value: number) => sql.raw(String(value));

export const literals = (values: Readonly<Record<string, string>>) =>
  sql.join(Object.values(values).map(literal), sql`, `);

export const knownName = (column: AnyPgColumn) =>
  `${getTableName(getColumnTable(column))}_${column.name}_known`;

export const known = (column: AnyPgColumn, vocabulary: Readonly<Record<string, string>>) =>
  check(knownName(column), sql`${column} in (${literals(vocabulary)})`);

export const knownEach = (column: AnyPgColumn, vocabulary: Readonly<Record<string, string>>) =>
  check(knownName(column), sql`${column} <@ array[${literals(vocabulary)}]::text[]`);
