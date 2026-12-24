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
  bindLiveRead,
  type ScopedDeltaBinding,
  type ScopedLiveReadBinding,
  type ScopedPageBinding,
  type ServedParams,
  viewerParam,
  WHOLE_ON_MOVE,
} from "./live-read-binding.js";

type Query = AnsweredOnce & {
  readonly kind: typeof OPERATION_KIND.QUERY;
  readonly input: Schema.Codec<unknown, unknown>;
};

type ServedRead = AnyLiveRead & { readonly name: LiveReadName };

export interface ServeAsked<Entry extends Query> {
  readonly userId: string;
  readonly input: Entry["input"]["Type"];
}

interface ServePart {
  readonly moved?: SyncMoved;
  readonly page?: LivePage;
}

interface ServeArgs<Entry extends Query, Read extends ServedRead>
  extends ServeAsked<Entry>,
    ServePart {
  readonly served: ServedParams<Read>;
}

type ServedStatements<Read extends ServedRead> = {
  readonly [Part in keyof Read["parts"]]: Option.Option<LiveStatement>;
};

type ServedSelect<Entry extends Query, Read extends ServedRead> = (
  db: ScopedQueries,
  args: ServeArgs<Entry, Read>,
) => (ordered: boolean) => ServedStatements<Read>;

type ServedDelta<Read extends ServedRead> = Omit<
  ScopedDeltaBinding<Read, SQL>,
  "statements" | "page"
> & { readonly page?: Omit<ScopedPageBinding<Read, SQL>, "statements"> };

interface ServeBinding<Entry extends Query, Read extends ServedRead, Topics extends LiveTopics>
  extends Omit<ScopedLiveReadBinding<Read, Topics>, "statements" | "delta" | "cursor" | "serve"> {
  readonly delta?: ServedDelta<Read> | typeof WHOLE_ON_MOVE;
  input(params: LiveReadParams<Read>): Entry["input"]["Type"];
  serves(now: number): ServedParams<Read>;
  asked?(
    input: Entry["input"]["Type"],
    userId: string,
  ): Effect.Effect<Entry["input"]["Type"], HostedRefusal, WebServices>;
  answer(
    rows: Read["rows"]["Type"],
    now: number,
    db: ScopedDatabase,
  ): Effect.Effect<Entry["output"]["Type"], StoreFailure, DatabaseServices>;
}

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

export function serve<Entry extends Query, Read extends ServedRead, Topics extends LiveTopics>(
  query: Entry,
  read: Read,
  select: ServedSelect<Entry, Read>,
  { input: inputOf, serves, asked, answer, delta, ...binding }: ServeBinding<Entry, Read, Topics>,
) {
  const user = viewerParam(read);

  const heldBy = (viewer: Viewer, { userId, input }: ServeAsked<Entry>) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const served = serves(now);

      const rows = yield* rowsOf(
        read,
        select(scopedQueries(viewer), { userId, input, served })(true),
      );

      return yield* answer(rows, now, scopedDb(yield* Database).for(viewer));
    });

  const live = (params: LiveReadParams<Read>, part: ServePart) => {
    const userId = params[user];
    const db = scopedQueries(Viewer.cases.Member.make({ userId }));

    return select(db, { userId, input: inputOf(params), served: params, ...part })(false);
  };

  return {
    first: handle(query, function* ({ input, userId, viewer }) {
      const checked = asked === undefined ? input : yield* asked(input, userId);

      return yield* hostedStoreOrUnavailable(heldBy(viewer, { userId, input: checked }));
    }),
    read: (args: ServeAsked<Entry>) =>
      heldBy(Viewer.cases.Member.make({ userId: args.userId }), args),
    live: bindLiveRead(read, {
      ...binding,
      serve: () => Effect.map(Clock.currentTimeMillis, serves),
      statements: (params) => live(params, {}),
      ...(delta === undefined ? undefined : { delta: servedDelta(delta, live) }),
    }),
  };
}

function servedDelta<Read extends ServedRead>(
  delta: ServedDelta<Read> | typeof WHOLE_ON_MOVE,
  live: (params: LiveReadParams<Read>, part: ServePart) => ServedStatements<Read>,
): ScopedDeltaBinding<Read, SQL> | typeof WHOLE_ON_MOVE {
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
