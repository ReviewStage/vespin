import { Clock, Duration, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { InstantColumnSchema } from "./columns.js";
import { PRESENCE_KEPT, PRESENCE_KEY } from "./presence-store.js";

const StampsSchema = Schema.Array(
  Schema.Struct({
    user_id: Schema.String,
    last_active_at: Schema.NullOr(InstantColumnSchema),
    last_messaged_at: Schema.NullOr(InstantColumnSchema),
  }),
);

export const copyPresence: Effect.Effect<number, StoreFailure, DatabaseServices> = Effect.gen(
  function* () {
    const sql = yield* SqlClient.SqlClient;
    const redis = yield* Redis;
    const now = yield* Clock.currentTimeMillis;

    const rows = yield* Schema.decodeUnknownEffect(StampsSchema)(
      yield* sql`select user_id, last_active_at, last_messaged_at from member_presence`,
    );

    const stamps = rows.flatMap(({ user_id, last_active_at, last_messaged_at }) =>
      [
        { key: `${PRESENCE_KEY.ACTIVE}${user_id}`, at: last_active_at },
        { key: `${PRESENCE_KEY.MESSAGED}${user_id}`, at: last_messaged_at },
      ].flatMap(({ key, at }) => {
        const left = at === null ? 0 : at.getTime() + Duration.toMillis(PRESENCE_KEPT) - now;

        return at === null || left <= 0 ? [] : [{ key, at: at.getTime(), left }];
      }),
    );

    if (stamps.length === 0) return 0;

    const written = yield* redis.use((client) => {
      const pipeline = client.pipeline();

      for (const { key, at, left } of stamps) pipeline.set(key, at, { px: left, nx: true });

      return pipeline.exec<(string | null)[]>();
    });

    return written.filter((answer) => answer !== null).length;
  },
);
