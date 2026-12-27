import { Column, type GetColumnData, is, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Option, Schema } from "effect";

type LiveParameter = string | number | boolean | null;

export interface LiveSelect<Row = unknown> {
  readonly _: { readonly result: readonly Row[] };
  toSQL(): { readonly sql: string; readonly params: readonly unknown[] };
}

type LiveValue<Wrapper> = Wrapper extends Column
  ? GetColumnData<Wrapper>
  : Wrapper extends SQLWrapper<infer Value>
    ? Value
    : unknown;

type LiveInstant<Wrapper> = null extends LiveValue<Wrapper> ? number | null : number;

export type LiveSelection<Columns, Instants> = {
  readonly [Key in keyof Columns]: SQL.Aliased<LiveValue<Columns[Key]>>;
} & { readonly [Key in keyof Instants]: SQL.Aliased<LiveInstant<Instants[Key]>> };

export interface LiveStatement {
  readonly sql: string;
  readonly params: readonly LiveParameter[];
}

function epochMillis(column: SQLWrapper): SQL<number> {
  return sql<number>`floor(extract(epoch from (${column} at time zone 'UTC')) * 1000)::float8`;
}

export function liveSelection<
  const Columns extends Readonly<Record<string, SQLWrapper>>,
  const Instants extends Readonly<Record<string, SQLWrapper>> = Readonly<Record<never, SQLWrapper>>,
>(columns: Columns, instants?: Instants): LiveSelection<Columns, Instants> {
  const aliased = [
    ...Object.entries(columns).map(([key, column]) => [key, sql`${column}`.as(key)] as const),
    ...Object.entries(instants ?? {}).map(
      ([key, column]) => [key, epochMillis(column).as(key)] as const,
    ),
  ];

  // SAFETY: every key of `columns` and of `instants` is written above, and no other, each answering as its column or its instant does.
  return Object.fromEntries(aliased) as LiveSelection<Columns, Instants>;
}

export const LIVE_COUNT: SQL<number> = sql<number>`count(*)::int`;

export function liveKeysIn(expression: SQLWrapper, keys: readonly string[]): SQL {
  return keys.length === 0 ? sql`false` : liveKeysBound(expression, keys);
}

export function liveKeysBound(expression: SQLWrapper, keys: readonly string[]): SQL {
  return sql`${expression} in (${keysOf(expression, keys)})`;
}

export function livePageKeysIn(expression: SQLWrapper, keys: readonly string[]): SQL {
  return keys.length === 0
    ? sql`false`
    : sql`${expression} = any(array(${keysOf(expression, keys)}))`;
}

function keysOf(expression: SQLWrapper, keys: readonly string[]): SQL {
  const type = is(expression, Column) ? expression.getSQLType() : "text";

  return sql`select jsonb_array_elements_text(${JSON.stringify([...new Set(keys)])}::jsonb)::${sql.raw(type)}`;
}

const LiveValuesSchema = Schema.Array(
  Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null, Schema.Date]),
);

export function liveStatementOf(statement: LiveSelect): Option.Option<LiveStatement> {
  const { sql: text, params } = statement.toSQL();

  return Option.map(Schema.decodeUnknownOption(LiveValuesSchema)(params), (values) => ({
    sql: text,
    params: values.map((value) => (value instanceof Date ? value.toISOString() : value)),
  }));
}
