import { Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

const BATCH_MESSAGES = 250;

const BATCH_PAUSE = Duration.millis(150);

const BEFORE_EVERY_ID = "00000000-0000-0000-0000-000000000000";

export interface MessagePartDrift {
  readonly messages: number;
  readonly missing: number;
  readonly differing: number;
}

type PartsEffect<A> = Effect.Effect<A, SqlError, SqlClient.SqlClient>;

const backfilledBatch = (after: string): PartsEffect<string | undefined> =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    sql.withTransaction(
      Effect.gen(function* () {
        const unfilled = yield* sql<{ readonly id: string }>`
          select m.id from messages m
          where m.id > ${after}::uuid and m.parts <> '[]'::jsonb
            and not exists (select 1 from message_part p where p.message_id = m.id)
          order by m.id limit ${BATCH_MESSAGES} for share of m skip locked
        `;

        if (unfilled.length === 0) return undefined;

        yield* sql`
          insert into message_part (message_id, place, part)
          select m.id, held.place - 1, held.part
          from messages m, jsonb_array_elements(m.parts) with ordinality as held(part, place)
          where ${sql.in(
            "m.id",
            unfilled.map((row) => row.id),
          )}
          on conflict do nothing
        `;

        return unfilled.at(-1)?.id;
      }),
    ),
  );

export const backfillMessageParts: PartsEffect<void> = Effect.gen(function* () {
  let after = yield* backfilledBatch(BEFORE_EVERY_ID);

  while (after !== undefined) {
    yield* Effect.sleep(BATCH_PAUSE);
    after = yield* backfilledBatch(after);
  }
});

const driftedBatch = (after: string) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql<MessagePartDrift & { readonly last: string | null }>`
      with batch as (
        select m.id, m.parts from messages m where m.id > ${after}::uuid order by m.id limit ${BATCH_MESSAGES}
      )
      select count(*)::int as messages,
        count(*) filter (where b.parts <> '[]'::jsonb and rows.parts is null)::int as missing,
        count(*) filter (where rows.parts <> b.parts)::int as differing,
        max(b.id::text) as last
      from batch b cross join lateral (
        select case when max(p.place) >= count(*) then 'null'::jsonb else jsonb_agg(p.part order by p.place) end as parts
        from message_part p where p.message_id = b.id
      ) rows
    `,
  );

export const readMessagePartDrift: PartsEffect<MessagePartDrift> = Effect.gen(function* () {
  let drift: MessagePartDrift = { messages: 0, missing: 0, differing: 0 };
  let after: string | null = BEFORE_EVERY_ID;

  while (after !== null) {
    const [batch]: readonly (MessagePartDrift & { readonly last: string | null })[] =
      yield* driftedBatch(after);

    if (batch === undefined) break;
    drift = {
      messages: drift.messages + batch.messages,
      missing: drift.missing + batch.missing,
      differing: drift.differing + batch.differing,
    };
    after = batch.last;
  }

  return drift;
});
