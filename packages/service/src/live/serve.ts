import type { LiveStatement } from "@repo/database/core/live-statement";
import { type ScopedQueries, scopedQueries } from "@repo/database/core/scoped-db";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import { Viewer } from "@repo/wire";
import type { AnsweredOnce, OPERATION_KIND } from "@repo/wire/operation";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { handle } from "../orpc/handle.js";
import type { LiveReadName, LiveTopics } from "../sync/live-query.js";
import { bindLiveRead, type ScopedLiveReadBinding, viewerParam } from "./live-read-binding.js";

type Query = AnsweredOnce & {
  readonly kind: typeof OPERATION_KIND.QUERY;
  readonly input: Schema.Codec<unknown, unknown>;
};

type ServedRead = AnyLiveRead & { readonly name: LiveReadName };

interface ServeArgs<Entry extends Query> {
  readonly userId: string;
  readonly input: Entry["input"]["Type"];
}

type ServedSelect<Entry extends Query, Read extends ServedRead> = (
  db: ScopedQueries,
  args: ServeArgs<Entry>,
) => (ordered: boolean) => {
  readonly [Part in keyof Read["parts"]]: Option.Option<LiveStatement>;
};

interface ServeBinding<Entry extends Query, Read extends ServedRead, Topics extends LiveTopics>
  extends Omit<
    ScopedLiveReadBinding<Read, Topics>,
    "statements" | "delta" | "cursor" | "serve" | "beside"
  > {
  readonly read: Read;
  input(params: LiveReadParams<Read>): Entry["input"]["Type"];
  answer(rows: Read["rows"]["Type"], now: number): Entry["output"]["Type"];
}

const rowsOf = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends ServedRead>(
  read: Read,
  statements: Readonly<Record<string, Option.Option<LiveStatement>>>,
) {
  const built = Option.all(statements);

  if (Option.isNone(built)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const parts = yield* hostedStoreOrUnavailable(
    Effect.all(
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
    ),
  );

  // SAFETY: every part the read declares is decoded above by its own row.
  return parts as Read["rows"]["Type"];
});

export function serve<Entry extends Query, Read extends ServedRead, Topics extends LiveTopics>(
  query: Entry,
  select: ServedSelect<Entry, Read>,
  { read, input: inputOf, answer, ...binding }: ServeBinding<Entry, Read, Topics>,
) {
  const user = viewerParam(read);

  return {
    first: handle(query, function* ({ input, userId, viewer }) {
      const statements = select(scopedQueries(viewer), { input, userId })(true);
      const rows = yield* rowsOf(read, statements);

      return answer(rows, yield* Clock.currentTimeMillis);
    }),
    live: bindLiveRead(read, {
      ...binding,
      statements: (params) => {
        const userId = params[user];
        const viewer = Viewer.cases.Member.make({ userId });

        return select(scopedQueries(viewer), { input: inputOf(params), userId })(false);
      },
    }),
  };
}
