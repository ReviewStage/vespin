import type { LiveStatement } from "@repo/database/core/live-statement";
import { type ScopedQueries, scopedQueries } from "@repo/database/core/scoped-db";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import { Viewer } from "@repo/wire";
import type { AnsweredOnce, OPERATION_KIND } from "@repo/wire/operation";
import type { SQL } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { handle } from "../orpc/handle.js";
import type { LiveReadName, LiveTopics, SyncMoved } from "../sync/live-query.js";
import {
  type BesideOf,
  bindLiveRead,
  type ScopedDeltaBinding,
  type ScopedLiveReadBinding,
  type ServedParams,
  viewerParam,
  type WHOLE_ON_MOVE,
} from "./live-read-binding.js";

type Query = AnsweredOnce & { readonly kind: typeof OPERATION_KIND.QUERY };

type InputOf<Entry extends Query> = Entry extends {
  readonly input: Schema.Codec<infer Input, unknown>;
}
  ? Input
  : undefined;

type ServedRead = AnyLiveRead & { readonly name: LiveReadName };

const NOTHING_BESIDE: readonly unknown[] = [];

export interface ReadArgs<Input> {
  readonly userId: string;
  readonly input: Input;
}

export interface ServeArgs<Input, Read extends AnyLiveRead = AnyLiveRead> extends ReadArgs<Input> {
  readonly served: ServedParams<Read>;
  readonly moved?: SyncMoved;
}

type ServedSelect<Input, Read extends ServedRead> = (
  db: ScopedQueries,
  args: ReadArgs<Input> & {
    readonly served: NoInfer<ServedParams<Read>>;
    readonly moved?: SyncMoved;
  },
) => (ordered: boolean) => {
  readonly [Part in keyof Read["parts"]]: Option.Option<LiveStatement>;
};

type ServedValues<Read extends ServedRead> = [keyof ServedParams<Read>] extends [never]
  ? { readonly serves?: undefined }
  : { readonly serves: (now: number) => ServedParams<Read> };

type BesideArgs<Read extends ServedRead> = [keyof Read["beside"]] extends [never]
  ? readonly []
  : readonly [beside: BesideOf<Read>];

type RowsBinding<Input, Output, Read extends ServedRead, Topics extends LiveTopics, Reached> = Omit<
  ScopedLiveReadBinding<Read, Topics, Reached>,
  "statements" | "delta" | "cursor" | "serve"
> & {
  readonly serves?: ((now: number) => ServedParams<Read>) | undefined;
  readonly delta?:
    | Omit<ScopedDeltaBinding<Read, Reached>, "statements" | "page">
    | typeof WHOLE_ON_MOVE;
  input(params: LiveReadParams<Read>): Input;
  answer(rows: Read["rows"]["Type"], now: number, ...beside: BesideArgs<Read>): Output;
};

const rowsOf = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends ServedRead>(
  read: Read,
  statements: Readonly<Record<string, Option.Option<LiveStatement>>>,
) {
  const built = Option.all(statements);

  if (Option.isNone(built))
    throw new Error(`the live read ${read.name} binds a param no statement can carry`);

  const sql = yield* SqlClient.SqlClient;

  const parts = yield* Effect.all(
    Object.fromEntries(
      Object.entries(read.parts).map(([part, { row }]) => {
        const statement = built.value[part];

        if (statement === undefined)
          throw new Error(`the live read ${read.name} selects no ${part}`);

        return [
          part,
          Effect.flatMap(
            sql.unsafe(statement.sql, statement.params),
            Schema.decodeUnknownEffect(Schema.Array(row)),
          ),
        ];
      }),
    ),
  );

  // SAFETY: every part the read declares is decoded above by its own row.
  return parts as Read["rows"]["Type"];
});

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
  const {
    input: inputOf,
    answer,
    serves,
    delta,
    ...live
  }: RowsBinding<Input, Output, Read, Topics, Reached> = binding;

  const user = viewerParam(read);

  // SAFETY: `ServedValues` holds a read that serves a param to `serves`; the rest serve none.
  const servedAt = (now: number) => (serves?.(now) ?? {}) as ServedParams<Read>;

  const statements = (params: LiveReadParams<Read>, moved?: SyncMoved) => {
    const userId = params[user];

    return select(scopedQueries(Viewer.cases.Member.make({ userId })), {
      input: inputOf(params),
      userId,
      served: params,
      ...(moved === undefined ? undefined : { moved }),
    })(false);
  };

  const readFor = Effect.fnUntraced(function* (
    viewer: Viewer,
    { userId, input }: ReadArgs<Input>,
    ...beside: BesideArgs<Read>
  ) {
    const served = servedAt(yield* Clock.currentTimeMillis);
    const parts = select(scopedQueries(viewer), { input, userId, served })(true);
    const rows = yield* rowsOf(read, parts);

    return answer(rows, yield* Clock.currentTimeMillis, ...beside);
  });

  return {
    readFor,
    read: (args: ReadArgs<Input>, ...beside: BesideArgs<Read>) =>
      readFor(Viewer.cases.Member.make({ userId: args.userId }), args, ...beside),
    live: bindLiveRead(read, {
      ...live,
      statements: (params: LiveReadParams<Read>) => statements(params),
      ...(serves === undefined
        ? undefined
        : { serve: () => Effect.map(Clock.currentTimeMillis, servedAt) }),
      ...(delta === undefined
        ? undefined
        : {
            delta:
              "wholeOnMove" in delta
                ? delta
                : {
                    ...delta,
                    statements: (params: LiveReadParams<Read>, moved: SyncMoved) =>
                      statements(params, moved),
                  },
          }),
    }),
  };
}

export function serve<
  Entry extends Query,
  Read extends ServedRead & { readonly beside: Readonly<Record<never, never>> },
  Topics extends LiveTopics,
  Reached = SQL,
>(
  query: Entry,
  read: Read,
  select: ServedSelect<InputOf<Entry>, Read>,
  binding: RowsBinding<InputOf<Entry>, Entry["output"]["Type"], Read, Topics, Reached> &
    ServedValues<Read>,
) {
  const bound = serveRows(read, select, binding);

  // SAFETY: `Read` declares nothing beside its rows, so its answer takes no such argument.
  const beside = NOTHING_BESIDE as BesideArgs<Read>;

  return {
    ...bound,
    first: handle(query, function* ({ input, userId, viewer }) {
      // SAFETY: the procedure decodes its input by the query's own schema.
      const asked = { userId, input: input as InputOf<Entry> };

      return yield* hostedStoreOrUnavailable(bound.readFor(viewer, asked, ...beside));
    }),
  };
}
