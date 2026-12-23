import { expect, it } from "@effect/vitest";
import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { member, user } from "@repo/database/schemas/auth";
import { getTestDB, planOf } from "@repo/database/testing";
import { eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { pollSealer } from "./poll-sealer.js";

const joined = queryBuilder
  .select({ count: sql`count(*)` })
  .from(member)
  .where(eq(member.userId, user.id));

const statement = Option.getOrThrow(
  liveStatementOf(
    queryBuilder.select({ id: user.id, joined: sql`(${joined})`.as("joined") }).from(user),
  ),
);

it.layer(getTestDB())("a live read's digest", (it) => {
  it.effect("computes each row's columns once", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const asked: string[] = [];

      const recording = new Proxy(client, {
        get: (target, key, receiver) =>
          key === "unsafe"
            ? (text: string, params?: readonly unknown[]) => {
                asked.push(text);

                return target.unsafe(text, params);
              }
            : Reflect.get(target, key, receiver),
      });

      yield* pollSealer(recording).digest(statement);
      const plan = yield* planOf(asked[0] ?? "");

      expect(plan.match(/ on member\b/gu)).toHaveLength(1);
    }),
  );
});
