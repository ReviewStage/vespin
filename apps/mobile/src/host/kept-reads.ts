import type { PersistenceAdapter, SqliteRow, SqliteValue } from "@repo/host/kept-sqlite";
import type { KeptReadNow } from "@repo/host/local-database";
import type { RowWindow } from "@repo/sync";
import { UNSEQUENCED } from "@repo/sync/store-contract";
import { INBOX_STATUS } from "@repo/wire/inbox";
import { compileSingleRowExpression, IR, type LoadSubsetOptions } from "@tanstack/react-db";
import { Array as Arr, Predicate } from "effect";
import type { TableKind } from "./table-kinds.js";

interface Sql {
  readonly sql: string;
  readonly params: readonly SqliteValue[];
}

type Expression = IR.BasicExpression;

type Loaded = Awaited<ReturnType<PersistenceAdapter["loadSubset"]>>;

export type StoredRow = Loaded[number]["value"];

type ReadRow = NonNullable<ReturnType<KeptReadNow>>[number];

export type ReadTables = (
  sql: string,
  params: readonly SqliteValue[],
) => Promise<readonly SqliteRow[]>;

const PLAIN_FIELD = /^\w+$/u;

const COMPARED = new Map([
  ["eq", "="],
  ["gt", ">"],
  ["gte", ">="],
  ["lt", "<"],
  ["lte", "<="],
]);

const PLACED_AT = new Set(["seq", "latest_seq", "updated_at", "created_at"]);

const ATTENTION = [`(status = ?)|${INBOX_STATUS.OPEN}`, "(unread = ?)|1", "remind_at IS NOT NULL|"];

function attentionIndexed({ table }: TableKind, parts: readonly (Sql | undefined)[]) {
  if (table !== "inbox_threads") return parts;
  const written = parts.map((part) => part && `${part.sql}|${part.params.join()}`);

  return ATTENTION.every((each) => written.includes(each))
    ? [
        { sql: "needs_attention = 1", params: [] },
        ...parts.filter((_, place) => !ATTENTION.includes(written[place] ?? "")),
      ]
    : parts;
}

function columnOf({ columns }: TableKind, path: string): string | undefined {
  return Object.entries(columns).find(([, field]) => field === path)?.[0];
}

function refSql(kind: TableKind, ref: IR.PropRef): Sql | undefined {
  const path = IR.getPropRefPropertyPath(ref);

  if (path.length === 0 || !path.every((field) => PLAIN_FIELD.test(field))) return undefined;
  const field = path.join(".");

  return { sql: columnOf(kind, field) ?? `json_extract(payload, '$.${field}')`, params: [] };
}

function valueSql({ value }: IR.Value): Sql | undefined {
  if (value === UNSEQUENCED) return { sql: String(UNSEQUENCED), params: [] };

  if (Predicate.isBoolean(value)) return { sql: "?", params: [Number(value)] };

  return value === null || Predicate.isString(value) || Predicate.isNumber(value)
    ? { sql: "?", params: [value] }
    : undefined;
}

function joined(parts: readonly (Sql | undefined)[], by: string): Sql | undefined {
  const known = parts.filter(Predicate.isNotUndefined);

  return known.length < parts.length || known.length === 0
    ? undefined
    : {
        sql: `(${known.map(({ sql }) => sql).join(by)})`,
        params: known.flatMap(({ params }) => params),
      };
}

function amongSql(field: Sql | undefined, { value }: IR.Value): Sql | undefined {
  if (field === undefined || !Arr.isArray(value)) return undefined;

  if (value.length === 0) return { sql: "0", params: [] };

  const listed = joined(
    value.map((each) => valueSql(new IR.Value(each))),
    ", ",
  );

  return listed && { sql: `${field.sql} IN ${listed.sql}`, params: listed.params };
}

function expressionSql(kind: TableKind, expression: Expression): Sql | undefined {
  if (expression.type === "val") return valueSql(expression);

  if (expression.type === "ref") return refSql(kind, expression);

  if (expression.type !== "func") return undefined;
  const { name, args } = expression;
  const [first, second] = args;
  const sqlOf = (each: Expression) => expressionSql(kind, each);

  if (name === "and") return joined(args.map(sqlOf), " AND ");

  if (name === "or") return joined(attentionIndexed(kind, args.map(sqlOf)), " OR ");

  if (first === undefined) return undefined;

  if (name === "isNull" || name === "isUndefined") {
    const field = sqlOf(first);

    return field && { sql: `${field.sql} IS NULL`, params: field.params };
  }

  if (name === "not" && first.type === "func" && first.name === "isUndefined") {
    const [field] = first.args.map(sqlOf);

    return field && { sql: `${field.sql} IS NOT NULL`, params: field.params };
  }

  if (name === "in") return second?.type === "val" ? amongSql(sqlOf(first), second) : undefined;
  const compared = COMPARED.get(name);

  return compared === undefined ? undefined : joined(args.map(sqlOf), ` ${compared} `);
}

function conjuncts(expression: Expression | undefined): readonly Expression[] {
  if (expression === undefined) return [];

  return expression.type === "func" && expression.name === "and"
    ? expression.args.flatMap(conjuncts)
    : [expression];
}

function orderedBy(kind: TableKind, { orderBy }: LoadSubsetOptions): string | undefined {
  const [leading] = orderBy ?? [];

  if (leading?.expression.type !== "ref") return undefined;
  const column = refSql(kind, leading.expression)?.sql;

  return column !== undefined && PLACED_AT.has(column) ? column : undefined;
}

function selected({ table }: TableKind, chosen: string, { sql, params }: Sql, then = ""): Sql {
  const where = sql === "" ? "" : ` WHERE ${sql}`;

  return { sql: `SELECT ${chosen} FROM ${table}${where}${then}`, params };
}

function allOf(conditions: readonly Sql[]): Sql {
  return {
    sql: conditions.map(({ sql }) => sql).join(" AND "),
    params: conditions.flatMap(({ params }) => params),
  };
}

export function storedRow({ payload }: ReadRow): StoredRow {
  // SAFETY: each payload is the JSON of a row the pool decoded before it was written.
  return JSON.parse(String(payload)) as StoredRow;
}

function byId(rows: readonly StoredRow[]): readonly StoredRow[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

function isDescending({ orderBy }: LoadSubsetOptions): boolean {
  return orderBy?.[0]?.compareOptions.direction === "desc";
}

function leadingRows(
  rows: readonly StoredRow[],
  limit: number,
  options: LoadSubsetOptions,
): readonly StoredRow[] {
  const [leading] = options.orderBy ?? [];

  if (leading === undefined || rows.length <= limit) return rows;
  const placeOf = compileSingleRowExpression(leading.expression);
  const way = isDescending(options) ? -1 : 1;
  const placed: { readonly row: StoredRow; readonly at: number }[] = [];

  for (const row of rows) {
    const at: unknown = placeOf(row);

    if (!Predicate.isNumber(at)) return rows;
    placed.push({ row, at: at * way });
  }

  return placed
    .sort((one, other) => one.at - other.at)
    .slice(0, limit)
    .map(({ row }) => row);
}

async function partRows(
  kind: TableKind,
  options: LoadSubsetOptions,
  read: ReadTables,
): Promise<readonly StoredRow[]> {
  const conditions: Sql[] = [];
  const unread: Expression[] = [];

  for (const each of conjuncts(options.where)) {
    const sql = expressionSql(kind, each);

    if (sql === undefined) unread.push(each);
    else conditions.push(sql);
  }

  const { offset = 0 } = options;
  const limit = options.limit === undefined ? undefined : options.limit + offset;
  const column = orderedBy(kind, options);

  if (limit !== undefined && column !== undefined && unread.length === 0) {
    const among = conditions.length === 0 ? [{ sql: `${column} >= 0`, params: [] }] : conditions;
    const way = isDescending(options) ? "DESC" : "ASC";

    const { sql, params } = selected(
      kind,
      "payload",
      allOf(among),
      ` ORDER BY ${column} ${way}, id ${way} LIMIT ?`,
    );

    return (await read(sql, [...params, limit])).map(storedRow);
  }

  const { sql, params } = selected(kind, "payload", allOf(conditions));
  const matches = unread.map((each) => compileSingleRowExpression(each));

  const rows = (await read(sql, params))
    .map(storedRow)
    .filter((row) => matches.every((match) => match(row) === true));

  return limit === undefined ? rows : leadingRows(rows, limit, options);
}

export async function subsetRows(
  kind: TableKind,
  { cursor, ...options }: LoadSubsetOptions,
  read: ReadTables,
): Promise<readonly StoredRow[]> {
  if (cursor === undefined) return partRows(kind, options, read);
  const { where } = options;

  const narrowed = (to: IR.BasicExpression<boolean>) =>
    where === undefined ? to : new IR.Func<boolean>("and", [where, to]);

  const parts = await Promise.all([
    partRows(kind, { where: narrowed(cursor.whereCurrent) }, read),
    partRows(kind, { ...options, where: narrowed(cursor.whereFrom) }, read),
  ]);

  return byId(parts.flat());
}

export function windowRead(kind: TableKind, { where, newest }: RowWindow): Sql | undefined {
  const conditions: Sql[] = [];

  for (const [field, value] of Object.entries(where)) {
    if (value === undefined) continue;
    const column = columnOf(kind, field);

    if (column === undefined) return undefined;

    conditions.push({
      sql: `${column} = ?`,
      params: [Predicate.isBoolean(value) ? Number(value) : value],
    });
  }

  const among = allOf(conditions);

  if (newest === undefined) return selected(kind, "payload", among);
  const placed = columnOf(kind, newest.by);

  if (placed === undefined) return undefined;

  const { sql, params } = selected(
    kind,
    "payload",
    among,
    ` ORDER BY ${placed} DESC, id DESC LIMIT ?`,
  );

  return { sql, params: [...params, newest.limit] };
}
