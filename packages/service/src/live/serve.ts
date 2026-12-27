import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  type ScopedDatabase,
  type ScopedQueries,
  scopedDb,
  scopedQueries,
} from "@repo/database/core/scoped-db";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import { Viewer } from "@repo/wire";
import type { AnsweredOnce, OPERATION_KIND } from "@repo/wire/operation";
import type { SQL } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { handle } from "../orpc/handle.js";
import type { WebServices } from "../runtime.js";
import type { LiveReadName, LiveTopics, SyncMoved } from "../sync/live-query.js";
import type { LivePage } from "./live-pages.js";
import {
  type BesideOf,
  bindLiveRead,
  type ScopedDeltaBinding,
  type ScopedLiveReadBinding,
  type ScopedPageBinding,
  type ServedParams,
  viewerParam,
  WHOLE_ON_MOVE,
} from "./live-read-binding.js";

type Query = AnsweredOnce & { readonly kind: typeof OPERATION_KIND.QUERY };

type InputOf<Entry extends Query> = Entry extends {
  readonly input: Schema.Codec<infer Input, unknown>;
}
  ? Input
  : undefined;

type ServedRead = AnyLiveRead & { readonly name: LiveReadName };

export interface ReadArgs<Input> {
  readonly userId: string;
  readonly input: Input;
}

interface ServePart {
  readonly moved?: SyncMoved;
  readonly page?: LivePage;
}

export interface ServeArgs<Input, Read extends AnyLiveRead = AnyLiveRead>
  extends ReadArgs<Input>,
    ServePart {
  readonly served: ServedParams<Read>;
}

type ServedStatements<Read extends ServedRead> = {
  readonly [Part in keyof Read["parts"]]: Option.Option<LiveStatement>;
};

type ServedSelect<Input, Read extends ServedRead> = (
  db: ScopedQueries,
  args: ReadArgs<Input> & ServePart & { readonly served: NoInfer<ServedParams<Read>> },
) => (ordered: boolean) => ServedStatements<Read>;

type ServedValues<Read extends ServedRead> = [keyof ServedParams<Read>] extends [never]
  ? { readonly serves?: undefined }
  : { readonly serves: (now: number) => ServedParams<Read> };

type BesideArgs<Read extends ServedRead> = [keyof Read["beside"]] extends [never]
  ? readonly []
  : readonly [beside: BesideOf<Read>];

type ServedDelta<Read extends ServedRead, Reached> = Omit<
  ScopedDeltaBinding<Read, Reached>,
  "statements" | "page"
> & { readonly page?: Omit<ScopedPageBinding<Read, Reached>, "statements"> };

type SelectBinding<Input, Read extends ServedRead, Topics extends LiveTopics, Reached> = Omit<
  ScopedLiveReadBinding<Read, Topics, Reached>,
  "statements" | "delta" | "cursor" | "serve"
> & {
  readonly serves?: ((now: number) => ServedParams<Read>) | undefined;
  readonly delta?: ServedDelta<Read, Reached> | typeof WHOLE_ON_MOVE;
  input(params: LiveReadParams<Read>): Input;
};

type RowsBinding<
  Input,
  Output,
  Read extends ServedRead,
  Topics extends LiveTopics,
  Reached,
> = SelectBinding<Input, Read, Topics, Reached> & {
  answer(rows: Read["rows"]["Type"], now: number, ...beside: BesideArgs<Read>): Output;
};

type QueryBinding<
  Entry extends Query,
  Read extends ServedRead,
  Topics extends LiveTopics,
  Reached,
> = SelectBinding<InputOf<Entry>, Read, Topics, Reached> & {
  asked?(
    input: InputOf<Entry>,
    userId: string,
  ): Effect.Effect<InputOf<Entry>, HostedRefusal, WebServices>;
  answer(
    rows: Read["rows"]["Type"],
    now: number,
    db: ScopedDatabase,
  ): Effect.Effect<Entry["output"]["Type"], StoreFailure, DatabaseServices>;
};

const rowsOf = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends ServedRead>(
  read: Read,
  statements: Readonly<Record<string, Option.Option<LiveStatement>>>,
) {
  const sql = yield* SqlClient.SqlClient;

  const parts = yield* Effect.all(
    Object.fromEntries(
      Object.entries(read.parts).map(([part, { row }]) => {
        const statement = statements[part];

        if (statement === undefined || Option.isNone(statement))
          throw new Error(`the live read ${read.name} selects no ${part}`);

        return [
          part,
          Effect.flatMap(
            sql.unsafe(statement.value.sql, statement.value.params),
            Schema.decodeUnknownEffect(Schema.Array(row)),
          ),
        ];
      }),
    ),
  );

  // SAFETY: every part the read declares is decoded above by its own row.
  return parts as Read["rows"]["Type"];
});

function servedDelta<Read extends ServedRead, Reached>(
  delta: ServedDelta<Read, Reached> | typeof WHOLE_ON_MOVE,
  live: (params: LiveReadParams<Read>, part: ServePart) => ServedStatements<Read>,
): ScopedDeltaBinding<Read, Reached> | typeof WHOLE_ON_MOVE {
  if ("wholeOnMove" in delta) return WHOLE_ON_MOVE;
  const { page, ...narrowed } = delta;

  return {
    ...narrowed,
    statements: (params, moved) => live(params, { moved }),
    ...(page === undefined
      ? undefined
      : { page: { ...page, statements: (params, at) => live(params, { page: at }) } }),
  };
}

function boundSelect<Input, Read extends ServedRead, Topics extends LiveTopics, Reached>(
  read: Read,
  select: ServedSelect<Input, Read>,
  { input: inputOf, serves, delta, ...binding }: SelectBinding<Input, Read, Topics, Reached>,
) {
  const user = viewerParam(read);

  // SAFETY: `ServedValues` holds a read that serves a param to `serves`; the rest serve none.
  const servedAt = (now: number) => (serves?.(now) ?? {}) as ServedParams<Read>;

  const live = (params: LiveReadParams<Read>, part: ServePart) => {
    const userId = params[user];
    const db = scopedQueries(Viewer.cases.Member.make({ userId }));

    return select(db, { userId, input: inputOf(params), served: params, ...part })(false);
  };

  return {
    rows: Effect.fnUntraced(function* (viewer: Viewer, { userId, input }: ReadArgs<Input>) {
      const served = servedAt(yield* Clock.currentTimeMillis);

      return yield* rowsOf(read, select(scopedQueries(viewer), { userId, input, served })(true));
    }),
    live: bindLiveRead(read, {
      ...binding,
      statements: (params: LiveReadParams<Read>) => live(params, {}),
      ...(serves === undefined
        ? undefined
        : { serve: () => Effect.map(Clock.currentTimeMillis, servedAt) }),
      ...(delta === undefined ? undefined : { delta: servedDelta(delta, live) }),
    }),
  };
}

export function serveRows<
  Input,
  Output,
  Read extends ServedRead,
  Topics extends LiveTopics,
  Reached = SQL,
>(
  read: Read,
  select: ServedSelect<Input, Read>,
  binding: RowsBinding<Input, Output, Read, Topics, Reached> & ServedValues<Read>,
) {
  const { answer, ...selected }: RowsBinding<Input, Output, Read, Topics, Reached> = binding;
  const bound = boundSelect(read, select, selected);

  return {
    read: Effect.fnUntraced(function* (args: ReadArgs<Input>, ...beside: BesideArgs<Read>) {
      const rows = yield* bound.rows(Viewer.cases.Member.make({ userId: args.userId }), args);

      return answer(rows, yield* Clock.currentTimeMillis, ...beside);
    }),
    live: bound.live,
  };
}

export function serve<
  Entry extends Query,
  Read extends ServedRead,
  Topics extends LiveTopics,
  Reached = SQL,
>(
  query: Entry,
  read: Read,
  select: ServedSelect<InputOf<Entry>, Read>,
  binding: QueryBinding<Entry, Read, Topics, Reached> & ServedValues<Read>,
) {
  const { asked, answer, ...selected }: QueryBinding<Entry, Read, Topics, Reached> = binding;
  const bound = boundSelect(read, select, selected);

  const heldBy = Effect.fnUntraced(function* (viewer: Viewer, args: ReadArgs<InputOf<Entry>>) {
    const rows = yield* bound.rows(viewer, args);
    const db = scopedDb(yield* Database).for(viewer);

    return yield* answer(rows, yield* Clock.currentTimeMillis, db);
  });

  return {
    first: handle(query, function* ({ input: decoded, userId, viewer }) {
      // SAFETY: the procedure decodes its input by the query's own schema.
      const input = decoded as InputOf<Entry>;
      const checked = asked === undefined ? input : yield* asked(input, userId);

      return yield* hostedStoreOrUnavailable(heldBy(viewer, { userId, input: checked }));
    }),
    read: (args: ReadArgs<InputOf<Entry>>) =>
      heldBy(Viewer.cases.Member.make({ userId: args.userId }), args),
    live: bound.live,
  };
}
