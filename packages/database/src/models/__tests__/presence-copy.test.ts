import { expect, it } from "@effect/vitest";
import { Clock, Duration, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { memberDb } from "../../core/scoped-db.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { copyPresence } from "../presence-copy.js";
import {
  memberActiveSince,
  PRESENCE_KEPT,
  readLastActive,
  stampPresence,
} from "../presence-store.js";

it.layer(getTestDB())("the copy of member_presence into Redis", (it) => {
  it.effect("keeps each stamp's own time, and leaves a newer beat and a lapsed row alone", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      const [copied, beating, lapsed] = [
        yield* openAccount,
        yield* openAccount,
        yield* openAccount,
      ];

      yield* TestClock.adjust(Duration.days(20));
      const now = yield* Clock.currentTimeMillis;
      const yesterday = new Date(now - Duration.toMillis(Duration.days(1)));
      const old = new Date(now - Duration.toMillis(PRESENCE_KEPT));

      yield* sql`insert into member_presence (user_id, last_active_at, last_messaged_at) values
        (${copied}, ${yesterday}, ${yesterday}),
        (${beating}, ${yesterday}, null),
        (${lapsed}, ${old}, ${old})`;

      yield* stampPresence(beating);

      expect(yield* copyPresence).toBe(2);
      expect(yield* copyPresence).toBe(0);

      expect(yield* readLastActive(copied)).toEqual(Option.some(yesterday));
      expect(yield* memberActiveSince(yield* memberDb(copied), old)).toBe(true);
      expect(yield* readLastActive(beating)).toEqual(Option.some(new Date(now)));
      expect(yield* readLastActive(lapsed)).toEqual(Option.none());
    }),
  );
});
