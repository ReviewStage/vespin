import type { LiveStatement } from "@repo/database/core/live-statement";
import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import type { ViewerReach } from "@repo/database/models/workspace-store";
import { ORDER } from "@repo/features/live-read";
import { and, asc, desc, getTableName, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

type PageOrder = (typeof ORDER)[keyof typeof ORDER];

const PageTokenSchema = Schema.Struct({
  at: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  after: Schema.Array(Schema.String),
});

type PageToken = typeof PageTokenSchema.Type;

const PageTokenWord = Schema.StringFromBase64Url.pipe(
  Schema.decodeTo(Schema.fromJsonString(PageTokenSchema)),
);

const decodeToken = Schema.decodeUnknownOption(PageTokenWord);

const encodeToken = Schema.encodeSync(PageTokenWord);

export interface LivePage {
  readonly keys: readonly string[];
  readonly first: boolean;
}

interface PageParentRows {
  readonly table: PgTable;
  readonly where: SQL;
  readonly firstPageWithin?: SQL;
}

export interface LivePageBinding<Params, Statements> {
  readonly size: number;
  readonly order: PageParentOrder;
  parents(params: Params, reach?: ViewerReach): PageParentRows;
  statements(params: Params, page: LivePage, reach?: ViewerReach): Statements;
}

type PageParentOrder = readonly (readonly [PgColumn, PageOrder])[];

interface PageParents {
  readonly keys: readonly string[];
  readonly next: Option.Option<string>;
}

export function pageTokenOf(word: string): Effect.Effect<PageToken, HostedRefusal> {
  return Option.match(decodeToken(word), {
    onNone: () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST),
    onSome: Effect.succeed,
  });
}

function pastOf(order: PageParentOrder, after: readonly string[]): SQL {
  const past = order.map(([column, way], at) => {
    const alike = order.slice(0, at).map(([earlier], index) => sql`${earlier} = ${after[index]}`);

    const beyond =
      way === ORDER.DESC ? sql`${column} < ${after[at]}` : sql`${column} > ${after[at]}`;

    return and(...alike, beyond);
  });

  return or(...past) ?? sql`true`;
}

const KEEPS_CHECKS_OUT_OF_SORT = sql`offset 0`;

function sortedBeforeChecks(table: PgTable, within: SQL, ordered: readonly SQL[]): SQL {
  return sql`(select * from ${table} where ${within} order by ${sql.join([...ordered], sql`, `)} ${KEEPS_CHECKS_OUT_OF_SORT}) as ${sql.identifier(getTableName(table))}`;
}

function parentsStatement<Params>(
  binding: LivePageBinding<Params, unknown>,
  params: Params,
  after: readonly string[] | undefined,
  reach: ViewerReach | undefined,
): Option.Option<LiveStatement> {
  const { table, where, firstPageWithin } = binding.parents(params, reach);

  const selection = Object.fromEntries(
    binding.order.map(([column], at) => [`o${at}`, sql<string>`${column}::text`.as(`o${at}`)]),
  );

  const ordered = binding.order.map(([column, way]) =>
    way === ORDER.DESC ? desc(column) : asc(column),
  );

  return liveStatementOf(
    queryBuilder
      .select(selection)
      .from(
        firstPageWithin === undefined || after !== undefined
          ? table
          : sortedBeforeChecks(table, firstPageWithin, ordered),
      )
      .where(and(where, after === undefined ? undefined : pastOf(binding.order, after)))
      .orderBy(...ordered)
      .limit(binding.size + 1),
  );
}

export const pageParents = /* @__PURE__ */ Effect.fnUntraced(function* <Params>(
  binding: LivePageBinding<Params, unknown>,
  params: Params,
  at: number,
  after: readonly string[] | undefined,
  reach: ViewerReach | undefined,
): Effect.fn.Return<PageParents, HostedRefusal, SqlClient.SqlClient> {
  if (after !== undefined && after.length !== binding.order.length) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const statement = parentsStatement(binding, params, after, reach);

  if (Option.isNone(statement)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* hostedStoreOrUnavailable(
    sql.unsafe<Readonly<Record<string, string>>>(statement.value.sql, statement.value.params),
  );

  const page = rows.slice(0, binding.size);
  const last = page.at(-1);
  const key = `o${binding.order.length - 1}`;
  const keys = page.map((row) => row[key] ?? "");

  const next =
    rows.length > binding.size && last !== undefined
      ? Option.some(
          encodeToken({
            at,
            after: binding.order.map((_column, index) => last[`o${index}`] ?? ""),
          }),
        )
      : Option.none();

  return { keys, next };
});
