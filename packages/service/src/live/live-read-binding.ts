import {
  type LiveSelect,
  type LiveSelection,
  type LiveStatement,
  liveSelection,
  liveStatementOf,
} from "@repo/database/core/live-statement";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readViewerReach, type ViewerReach } from "@repo/database/models/workspace-store";
import type { SyncTopic, TopicKind } from "@repo/database/sync/notification";
import type { SyncTable } from "@repo/database/sync/sync-table";
import {
  type AnyLiveRead,
  type AnyLiveRows,
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadParams,
  ORDER,
} from "@repo/features/live-read";
import { LIVE_POLL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { Viewer } from "@repo/wire";
import {
  asc,
  type Column,
  desc,
  type GetColumnData,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  Array as Arr,
  Context,
  Duration,
  Effect,
  Record as EffectRecord,
  Option,
  type Schema,
} from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import type { LiveReadName, LiveTopics, OwnMovedSource, SyncMoved } from "../sync/live-query.js";
import type { LivePage, LivePageBinding } from "./live-pages.js";
import {
  admitted,
  type LiveHome,
  type LiveHomeScope,
  type LiveListScope,
  type LiveRowScope,
  lostStatement,
} from "./live-scope.js";

export const WithheldHealedAt = Context.Reference<number>("@repo/service/WithheldHealedAt", {
  defaultValue: () => 57_000_000,
});

export const WATCHED_LOOK = Duration.seconds(1);

export const QUIET_LOOK = Duration.seconds(10);

type LiveColumns = Readonly<Record<string, SQLWrapper>>;

type NoInstants = Readonly<Record<never, SQLWrapper>>;

type SelectedRow<Columns, Instants> = {
  readonly [Key in keyof LiveSelection<Columns, Instants>]: LiveSelection<
    Columns,
    Instants
  >[Key] extends SQL.Aliased<infer Value>
    ? Value
    : never;
};

type Agrees<Selected, Declared> = [Selected] extends [Declared]
  ? (null extends Selected ? true : false) extends (null extends Declared ? true : false)
    ? true
    : false
  : false;

type Disagreeing<Selected, Declared> = {
  readonly [Key in keyof Selected | keyof Declared]-?: Key extends keyof Selected
    ? Key extends keyof Declared
      ? Agrees<Selected[Key], Declared[Key]> extends true
        ? never
        : Key
      : Key
    : Key;
}[keyof Selected | keyof Declared];

type RowTie<Part extends AnyLiveRows, Columns, Instants> = [
  Disagreeing<SelectedRow<Columns, Instants>, Part["row"]["Encoded"]>,
] extends [never]
  ? unknown
  : {
      readonly "the selection disagrees with its declared row at": `${Disagreeing<
        SelectedRow<Columns, Instants>,
        Part["row"]["Encoded"]
      > &
        string}`;
    };

export interface Orderable {
  orderBy(...columns: SQL[]): LiveSelect;
}

interface LivePartColumns<Columns extends LiveColumns, Instants extends LiveColumns> {
  readonly columns: Columns;
  readonly instants?: Instants;
  readonly ordered?: boolean;
}

export function outerJoined<Joined extends Column>(
  column: Joined,
): SQL<GetColumnData<Joined> | null> {
  return sql<GetColumnData<Joined> | null>`${column}`;
}

export function columnAs<Declared>(column: Column): SQLWrapper<Declared> {
  // SAFETY: the column renders as itself; only the type a row is held to narrows.
  return column as SQLWrapper<Declared>;
}

export function ownOrder(select: LiveSelect): Orderable {
  return {
    orderBy: (...columns) => {
      if (columns.length > 0) throw new Error("a statement that orders itself takes no order");

      return select;
    },
  };
}

export function liveRowsStatement<
  Part extends AnyLiveRows,
  const Columns extends LiveColumns,
  const Instants extends LiveColumns = NoInstants,
>(
  part: Part,
  selected: LivePartColumns<Columns, Instants> & RowTie<Part, Columns, Instants>,
  build: (selection: LiveSelection<Columns, Instants>) => Orderable,
): Option.Option<LiveStatement> {
  const instants: LiveColumns = selected.instants ?? {};
  const columns: LiveColumns = selected.columns;
  const declared = selected.ordered === false ? [] : part.order;

  const order = declared.map(([field, way]) => {
    const column = columns[field] ?? instants[field];

    if (column === undefined)
      throw new Error(`a live read orders by ${field}, which it does not select`);

    return way === ORDER.ASC ? asc(column) : desc(column);
  });

  return liveStatementOf(
    build(liveSelection(selected.columns, selected.instants)).orderBy(...order),
  );
}

export type BesideOf<Read extends AnyLiveRead> = Schema.Struct<Read["beside"]>["Type"];

export type PartOf<Read extends AnyLiveRead> = keyof Read["parts"] & string;

type PartStatements<Read extends AnyLiveRead> = {
  readonly [Part in keyof Read["parts"]]: Option.Option<LiveStatement>;
};

interface LiveReadRequest<Read extends AnyLiveRead> {
  readonly request: Request;
  readonly params: LiveReadParams<Read>;
}

export type ServedParams<Read extends AnyLiveRead> = Readonly<{
  [Key in keyof Read["params"] & string as Read["params"][Key] extends typeof LIVE_PARAM.SERVED
    ? Key
    : never]: string;
}>;

interface LiveCursorStanding {
  readonly next: string;
  stands(asked: string): boolean;
}

interface LiveCursorMoving<Read extends AnyLiveRead> {
  readonly on: PartOf<Read>;
  read(params: LiveReadParams<Read>): Effect.Effect<string, StoreFailure, DatabaseServices>;
}

interface LiveCursorBinding<Read extends AnyLiveRead> {
  readonly parts: readonly PartOf<Read>[];
  standing(
    params: LiveReadParams<Read>,
  ): Effect.Effect<LiveCursorStanding, StoreFailure, DatabaseServices>;
  readonly moving?: LiveCursorMoving<Read>;
}

type OwnSource =
  | SyncTable
  | {
      readonly table: SyncTable;
      readonly column: PgColumn;
      readonly where?: { readonly column: PgColumn; readonly is: string };
    }
  | { readonly table: SyncTable; readonly topic: TopicKind };

interface OwnPart {
  readonly key: string;
  readonly sources: readonly OwnMovedSource[];
}

interface LiveDeltaBinding<Read extends AnyLiveRead> {
  readonly whole: readonly SyncTable[];
  readonly anyTopic: readonly SyncTable[];
  readonly unlogged?: readonly SyncTable[];
  reach?(params: LiveReadParams<Read>): LiveTopics;
  readonly own: Readonly<Partial<Record<PartOf<Read>, OwnSource | readonly OwnSource[]>>>;
  withheld?(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reach?: ViewerReach,
  ): Readonly<Partial<Record<PartOf<Read>, Option.Option<LiveStatement>>>>;
  lost?(params: LiveReadParams<Read>, moved: SyncMoved): Option.Option<LiveStatement> | undefined;
  statements(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reach?: ViewerReach,
  ): PartStatements<Read>;
  readonly page?: PageBinding<Read>;
}

type LiveReadQuery = Readonly<Record<string, string | undefined>>;

interface LiveReadAnswering<Read extends AnyLiveRead> {
  admit?(
    params: LiveReadParams<Read>,
    query: LiveReadQuery,
  ): Effect.Effect<void, HostedRefusal, WebServices>;
  admitTopics?(
    params: LiveReadParams<Read>,
    query: LiveReadQuery,
  ): Effect.Effect<readonly SyncTopic[], HostedRefusal, WebServices>;
  serve?(
    params: Omit<LiveReadParams<Read>, keyof ServedParams<Read>>,
    query: LiveReadQuery,
    request: Request,
  ): Effect.Effect<ServedParams<Read>, HostedRefusal, WebServices>;
  readonly look?: Duration.Duration;
  beside?(asked: LiveReadRequest<Read>): Effect.Effect<BesideOf<Read>, HostedRefusal, WebServices>;
  woken?(heardAt: bigint): Effect.Effect<void>;
  answered?(queries: Readonly<Record<string, SealedLiveQueryWire>>): Effect.Effect<unknown>;
}

type ReachRead = Effect.Effect<ViewerReach, StoreFailure, DatabaseServices>;

interface LiveReadBinding<Read extends AnyLiveRead, Topics extends LiveTopics = LiveTopics>
  extends LiveReadAnswering<Read> {
  readonly reads: readonly SyncTable[];
  topics(params: LiveReadParams<Read>): Topics;
  reachOf?(params: LiveReadParams<Read>): ReachRead;
  statements(
    params: LiveReadParams<Read>,
    past?: string,
    reach?: ViewerReach,
  ): PartStatements<Read>;
  readonly cursor?: LiveCursorBinding<Read>;
  readonly delta?: LiveDeltaBinding<Read>;
}

type PageBinding<Read extends AnyLiveRead> = LivePageBinding<
  LiveReadParams<Read>,
  PartStatements<Read>
>;

export interface ScopedPageBinding<Read extends AnyLiveRead, Reached>
  extends Omit<PageBinding<Read>, "parents" | "statements"> {
  parents(params: LiveReadParams<Read>, reached: Reached): ReturnType<PageBinding<Read>["parents"]>;
  statements(params: LiveReadParams<Read>, page: LivePage, reached: Reached): PartStatements<Read>;
}

export interface ScopedDeltaBinding<Read extends AnyLiveRead, Reached>
  extends Omit<LiveDeltaBinding<Read>, "whole" | "lost" | "withheld" | "statements" | "page"> {
  readonly whole?: readonly SyncTable[];
  withheld?(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reached: Reached,
  ): Readonly<Partial<Record<PartOf<Read>, Option.Option<LiveStatement>>>>;
  lost?(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reached: Reached,
  ): Option.Option<LiveStatement> | undefined;
  statements(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reached: Reached,
  ): PartStatements<Read>;
  readonly page?: ScopedPageBinding<Read, Reached>;
}

interface ScopeByParam<Read extends AnyLiveRead, Scope> {
  readonly param: keyof Read["params"] & string;
  readonly scopes: Readonly<Record<string, Scope>>;
}

interface RowScopeBinding<Read extends AnyLiveRead, Reached = SQL> {
  readonly of: LiveRowScope<Reached> | ScopeByParam<Read, LiveRowScope<Reached>>;
  readonly id: keyof Read["params"] & string;
  readonly foldsReach?: true;
  alsoLost?(params: LiveReadParams<Read>, moved: SyncMoved): SQL | undefined;
}

interface ListScopeBinding<Read extends AnyLiveRead, Reached> {
  readonly of: LiveListScope<Reached>;
  readonly foldsReach?: true;
  readonly within?: RowScopeBinding<Read>;
}

type ScopeBinding<Read extends AnyLiveRead, Reached> =
  | RowScopeBinding<Read, Reached>
  | ListScopeBinding<Read, Reached>;

export interface ScopedLiveReadBinding<
  Read extends AnyLiveRead,
  Topics extends LiveTopics = LiveTopics,
  Reached = SQL,
> extends Omit<LiveReadBinding<Read, Topics>, "admitTopics" | "reachOf" | "statements" | "delta"> {
  readonly scope: ScopeBinding<Read, Reached>;
  statements(params: LiveReadParams<Read>, reached: Reached, past?: string): PartStatements<Read>;
  readonly delta?: ScopedDeltaBinding<Read, Reached>;
}

interface HomeScopeBinding<Read extends AnyLiveRead> extends RowScopeBinding<Read> {
  readonly of: LiveHomeScope | ScopeByParam<Read, LiveHomeScope>;
}

export interface HomedLiveReadBinding<Read extends AnyLiveRead>
  extends Omit<ScopedLiveReadBinding<Read>, "scope" | "topics"> {
  readonly scope: HomeScopeBinding<Read>;
  homeTopics(params: LiveReadParams<Read>, home: Option.Option<LiveHome>): readonly SyncTopic[];
}

interface BoundDelta<Read extends AnyLiveRead> {
  readonly whole: readonly SyncTable[];
  readonly anyTopic: readonly SyncTable[];
  reach?(params: LiveReadParams<Read>): LiveTopics;
  readonly own: ReadonlyMap<PartOf<Read>, OwnPart>;
  withheld?(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reach?: ViewerReach,
  ): Readonly<Partial<Record<PartOf<Read>, Option.Option<LiveStatement>>>>;
  lost?(params: LiveReadParams<Read>, moved: SyncMoved): Option.Option<LiveStatement> | undefined;
  statements(
    params: LiveReadParams<Read>,
    moved: SyncMoved,
    reach?: ViewerReach,
  ): Option.Option<Readonly<Record<PartOf<Read>, LiveStatement>>>;
  readonly page?: LivePageBinding<
    LiveReadParams<Read>,
    Option.Option<Readonly<Record<PartOf<Read>, LiveStatement>>>
  >;
}

export interface BoundLiveRead<
  Read extends AnyLiveRead = AnyLiveRead,
  Topics extends LiveTopics = LiveTopics,
> extends LiveReadAnswering<Read> {
  readonly declaration: Read;
  readonly name: LiveReadName;
  readonly params: readonly (keyof Read["params"] & string)[];
  readonly reads: readonly SyncTable[];
  topics(params: LiveReadParams<Read>): Topics;
  reachOf?(params: LiveReadParams<Read>): ReachRead;
  statements(
    params: LiveReadParams<Read>,
    past?: string,
    reach?: ViewerReach,
  ): Option.Option<Readonly<Record<PartOf<Read>, LiveStatement>>>;
  readonly cursor?: LiveCursorBinding<Read>;
  readonly delta?: BoundDelta<Read>;
}

function allBuilt<Read extends AnyLiveRead>(
  statements: PartStatements<Read>,
): Option.Option<Readonly<Record<PartOf<Read>, LiveStatement>>> {
  // SAFETY: every part's statement is built, under the part's own name.
  return Option.all(statements) as Option.Option<Readonly<Record<PartOf<Read>, LiveStatement>>>;
}

function isOwnSources(value: OwnSource | readonly OwnSource[]): value is readonly OwnSource[] {
  return Arr.isArray(value);
}

function ownParts<Read extends AnyLiveRead>(
  read: Read,
  own: LiveDeltaBinding<Read>["own"],
): BoundDelta<Read>["own"] {
  const parts = new Map<PartOf<Read>, OwnPart>();

  // SAFETY: `own`'s keys are parts of the read, each naming its tables or none.
  for (const [part, named] of Object.entries(own) as [
    PartOf<Read>,
    OwnSource | readonly OwnSource[] | undefined,
  ][]) {
    if (named === undefined) continue;
    const key = read.parts[part]?.key ?? "";
    const sources: readonly OwnSource[] = isOwnSources(named) ? named : [named];

    const keyed = sources.map((source): OwnMovedSource => {
      if ("topic" in source) {
        if (!source.table.topics.some((topic) => topic.kind === source.topic)) {
          throw new Error(
            `the live read ${read.name}'s ${part} is keyed by ${source.topic}, which ${source.table.name}'s rows name no topic of`,
          );
        }

        return source;
      }

      const table = "table" in source ? source.table : source;
      const column = "table" in source ? source.column.name : key;

      if (!table.log?.key.includes(column)) {
        throw new Error(
          `the live read ${read.name}'s ${part} is keyed by ${column}, which ${table.name}'s log names no row by`,
        );
      }

      const where = "table" in source ? source.where : undefined;

      return where === undefined
        ? { table, column }
        : { table, column, where: { column: where.column.name, is: where.is } };
    });

    parts.set(part, { key, sources: keyed });
  }

  return parts;
}

export function viewerParam<Read extends AnyLiveRead>(read: Read): keyof Read["params"] & string {
  const named = EffectRecord.keys(read.params).find((key) => read.params[key] === LIVE_PARAM.USER);

  if (named === undefined)
    throw new Error(`the live read ${read.name} is scoped to a viewer it names no param of`);

  return named;
}

function scopesOf<Read extends AnyLiveRead, Scope extends object>(
  read: Read,
  of: Scope | ScopeByParam<Read, Scope>,
) {
  if (!("scopes" in of)) return { among: [of], scopeOf: () => of };

  const { param, scopes } = of;

  return {
    among: Object.values(scopes),
    scopeOf: (params: LiveReadParams<Read>): Scope => {
      const scope = scopes[params[param]];

      if (scope === undefined)
        throw new Error(`the live read ${read.name} has no scope for ${param} ${params[param]}`);

      return scope;
    },
  };
}

type ScopeDerived<Read extends AnyLiveRead, Reached> = Pick<
  LiveReadBinding<Read>,
  "admit" | "reachOf"
> &
  Required<Pick<LiveDeltaBinding<Read>, "lost">> & {
    readonly rows: readonly SyncTable[];
    readonly admission: readonly SyncTable[];
    reached(params: LiveReadParams<Read>, reach?: ViewerReach): Reached;
  };

function scopeDerived<Read extends AnyLiveRead, Reached>(
  read: Read,
  scope: ScopeBinding<Read, Reached>,
): ScopeDerived<Read, Reached> {
  const user = viewerParam(read);

  const viewer = (params: LiveReadParams<Read>) =>
    Viewer.cases.Member.make({ userId: params[user] });

  const reachOf = (params: LiveReadParams<Read>) =>
    Effect.flatMap(memberDb(params[user]), readViewerReach);

  if (!("id" in scope)) {
    const { of, within } = scope;

    return {
      rows: of.rows,
      admission: of.admission,
      ...(scope.foldsReach === true ? { reachOf } : undefined),
      reached: (params, reach) => of.reached(viewer(params), reach),
      lost: (params, moved) => of.lost(params[user], moved),
      ...(within === undefined
        ? undefined
        : {
            admit: (params: LiveReadParams<Read>) =>
              admitted(
                scopesOf(read, within.of)
                  .scopeOf(params)
                  .reached(viewer(params), params[within.id]),
              ),
          }),
    };
  }

  const { id } = scope;
  const { among, scopeOf } = scopesOf(read, scope.of);

  const reached = (params: LiveReadParams<Read>, reach?: ViewerReach) =>
    scopeOf(params).reached(viewer(params), params[id], reach);

  return {
    rows: among.flatMap((of) => of.rows),
    admission: among.flatMap((of) => of.admission),
    ...(scope.foldsReach === true ? { reachOf } : undefined),
    reached,
    admit: (params) => admitted(reached(params)),
    lost: (params, moved) => {
      const own = scopeOf(params).mayLose(params[id], moved) ? reached(params) : undefined;
      const also = scope.alsoLost?.(params, moved);

      return own === undefined && also === undefined
        ? undefined
        : lostStatement(params[id], own, also);
    },
  };
}

function admittedThen<Read extends AnyLiveRead>(
  first: LiveReadBinding<Read>["admit"],
  then: LiveReadBinding<Read>["admit"],
): Pick<LiveReadBinding<Read>, "admit"> {
  if (first === undefined || then === undefined) {
    const admit = first ?? then;

    return admit === undefined ? {} : { admit };
  }

  return {
    admit: (params, query) => Effect.andThen(first(params, query), then(params, query)),
  };
}

function scopedBinding<Read extends AnyLiveRead, Topics extends LiveTopics, Reached>(
  read: Read,
  {
    scope,
    statements,
    delta,
    reads,
    admit,
    ...binding
  }: ScopedLiveReadBinding<Read, Topics, Reached>,
): LiveReadBinding<Read, Topics> {
  const { rows, admission, reached, reachOf, lost, admit: admitScope } = scopeDerived(read, scope);
  const whole = [...new Set([...admission, ...(delta?.whole ?? [])])];

  const derived: LiveReadBinding<Read, Topics> = {
    ...binding,
    ...admittedThen(admitScope, admit),
    reads: [...new Set([...rows, ...reads, ...whole])],
    ...(reachOf === undefined ? undefined : { reachOf }),
    statements: (params, past, reach) => statements(params, reached(params, reach), past),
  };

  if (delta === undefined) return derived;

  const { page, withheld, lost: ownLost, ...narrowed } = delta;

  return {
    ...derived,
    delta: {
      ...narrowed,
      whole,
      lost:
        ownLost === undefined ? lost : (params, moved) => ownLost(params, moved, reached(params)),
      ...(withheld === undefined
        ? undefined
        : {
            withheld: (params, moved, reach) => withheld(params, moved, reached(params, reach)),
          }),
      statements: (params, moved, reach) => delta.statements(params, moved, reached(params, reach)),
      ...(page === undefined
        ? undefined
        : {
            page: {
              ...page,
              parents: (params, reach) => page.parents(params, reached(params, reach)),
              statements: (params, parents, reach) =>
                page.statements(params, parents, reached(params, reach)),
            },
          }),
    },
  };
}

type HomeTopics = Effect.Effect<readonly SyncTopic[], StoreFailure, DatabaseServices>;

function homedBinding<Read extends AnyLiveRead>(
  read: Read,
  { homeTopics, admit, ...binding }: HomedLiveReadBinding<Read>,
): LiveReadBinding<Read, HomeTopics> {
  const { scope } = binding;
  const { scopeOf } = scopesOf(read, scope.of);
  const { reached } = scopeDerived<Read, SQL>(read, scope);

  const homeOf = (params: LiveReadParams<Read>) =>
    scopeOf(params).home(params[scope.id], reached(params));

  const { admit: _scopeAdmit, ...derived } = scopedBinding<Read, HomeTopics, SQL>(read, {
    ...binding,
    topics: (params) => Effect.map(homeOf(params), (home) => homeTopics(params, home)),
  });

  return {
    ...derived,
    ...(admit === undefined ? undefined : { admit }),
    admitTopics: (params) =>
      Effect.flatMap(hostedStoreOrUnavailable(homeOf(params)), (home) =>
        Option.isNone(home)
          ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
          : Effect.succeed(homeTopics(params, home)),
      ),
  };
}

export function bindLiveRead<Read extends AnyLiveRead & { readonly name: LiveReadName }>(
  read: Read,
  binding: HomedLiveReadBinding<Read>,
): BoundLiveRead<Read, HomeTopics>;
export function bindLiveRead<
  Read extends AnyLiveRead & { readonly name: LiveReadName },
  Topics extends LiveTopics,
>(read: Read, binding: ScopedLiveReadBinding<Read, Topics>): BoundLiveRead<Read, Topics>;
export function bindLiveRead<
  Read extends AnyLiveRead & { readonly name: LiveReadName },
  Topics extends LiveTopics,
>(read: Read, binding: ScopedLiveReadBinding<Read, Topics, Viewer>): BoundLiveRead<Read, Topics>;
export function bindLiveRead<
  Read extends AnyLiveRead & { readonly name: LiveReadName },
  Topics extends LiveTopics,
  Reached,
>(read: Read, binding: ScopedLiveReadBinding<Read, Topics, Reached>): BoundLiveRead<Read, Topics>;
export function bindLiveRead<
  Read extends AnyLiveRead & { readonly name: LiveReadName },
  Topics extends LiveTopics,
  Reached,
>(
  read: Read,
  declared: ScopedLiveReadBinding<Read, Topics, Reached> | HomedLiveReadBinding<Read>,
): BoundLiveRead<Read> {
  const binding: LiveReadBinding<Read> =
    "homeTopics" in declared ? homedBinding(read, declared) : scopedBinding(read, declared);

  if (binding.reads.length === 0) throw new Error(`the live read ${read.name} reads no table`);
  const cursor = binding.cursor !== undefined && binding.cursor.parts.length > 0;

  if (cursor !== (read.mode === LIVE_MODE.CURSOR))
    throw new Error(`the live read ${read.name} names cursor parts only in cursor mode`);

  if ((binding.delta !== undefined) !== (read.mode === LIVE_MODE.DELTA))
    throw new Error(`the live read ${read.name} answers deltas only in delta mode`);

  const { delta, statements, ...answering } = binding;

  const unlogged = binding.reads.find(
    (table) => table.log === undefined && !(delta?.unlogged ?? []).includes(table),
  );

  if (delta !== undefined && unlogged !== undefined) {
    throw new Error(
      `the live read ${read.name} answers deltas but reads ${unlogged.name}, which no log row records`,
    );
  }

  const asks = (key: string) => Object.hasOwn(read.params, key);

  if (
    delta !== undefined &&
    (asks(LIVE_POLL.SYNC) || (delta.page !== undefined && asks(LIVE_POLL.PAGE)))
  ) {
    throw new Error(`the live read ${read.name} names a param its delta answers are asked by`);
  }

  const moving = binding.cursor?.moving;

  if (moving !== undefined && binding.cursor?.parts.includes(moving.on) === true) {
    throw new Error(
      `the live read ${read.name} moves on a cursor part, whose digest is not compared`,
    );
  }

  const served = Object.values(read.params).includes(LIVE_PARAM.SERVED);

  if (served && binding.serve === undefined)
    throw new Error(`the live read ${read.name} serves a param it binds nowhere`);

  const built = (params: LiveReadParams<Read>, past?: string, reach?: ViewerReach) =>
    allBuilt(statements(params, past, reach));

  return {
    ...answering,
    declaration: read,
    name: read.name,
    params: EffectRecord.keys(read.params),
    statements: built,
    ...(delta === undefined ? undefined : { delta: boundDelta(read, delta) }),
  };
}

function boundDelta<Read extends AnyLiveRead>(
  read: Read,
  { page, statements, own, unlogged: _unlogged, ...delta }: LiveDeltaBinding<Read>,
): BoundDelta<Read> {
  return {
    ...delta,
    own: ownParts(read, own),
    statements: (params, moved, reach) => allBuilt(statements(params, moved, reach)),
    ...(page === undefined
      ? undefined
      : {
          page: {
            ...page,
            statements: (params: LiveReadParams<Read>, parents: LivePage, reach?: ViewerReach) =>
              allBuilt(page.statements(params, parents, reach)),
          },
        }),
  };
}
