import type { LiveStatement } from "@repo/database/core/live-statement";
import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { ORDER } from "@repo/features/live-read";
import { and, asc, desc, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { Context, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";

export const FirstPagesHealedAt = Context.Reference<number>("@repo/service/FirstPagesHealedAt", {
  defaultValue: () => 44_749_068,
});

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

export interface LivePageBinding<Params, Statements> {
  readonly size: number;
  readonly order: PageParentOrder;
  parents(params: Params): { readonly table: PgTable; readonly where: SQL };
  statements(params: Params, page: LivePage): Statements;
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

function parentsStatement<Params>(
  binding: LivePageBinding<Params, unknown>,
  params: Params,
  after: readonly string[] | undefined,
): Option.Option<LiveStatement> {
  const { table, where } = binding.parents(params);

  const selection = Object.fromEntries(
    binding.order.map(([column], at) => [`o${at}`, sql<string>`${column}::text`.as(`o${at}`)]),
  );

  const ordered = binding.order.map(([column, way]) =>
    way === ORDER.DESC ? desc(column) : asc(column),
  );

  return liveStatementOf(
    queryBuilder
      .select(selection)
      .from(table)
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
): Effect.fn.Return<PageParents, HostedRefusal, SqlClient.SqlClient> {
  if (after !== undefined && after.length !== binding.order.length) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const statement = parentsStatement(binding, params, after);

  if (Option.isNone(statement)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql
    .unsafe<Readonly<Record<string, string>>>(statement.value.sql, statement.value.params)
    .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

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
