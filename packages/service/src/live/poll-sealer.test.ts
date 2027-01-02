import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeViewChoice } from "@repo/database/models/account-view-choices";
import { inboxItem } from "@repo/database/schemas/inbox";
import { getTestDB } from "@repo/database/testing";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { sql } from "drizzle-orm";
import { Duration, Effect, Fiber, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { idsOf, openUser } from "../testing/live-asks.js";
import { liveQueryParts } from "./live-query-parts.js";
import { NO_ROWS_DIGEST, pollSealer, rowsSql, togetherSql } from "./poll-sealer.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import { inboxOutsideStatements } from "./reads/task-list-statements.js";
import { viewChoicesRead } from "./reads/view-choices.js";

const LOOK = Duration.seconds(3);
const HOLD = Duration.seconds(55);

const sealed = (sql: string) =>
  Effect.flatMap(SqlClient.SqlClient, (client) => pollSealer(client).seal({ sql, params: [] }));

const ROWS = "(1, 'kept', timestamp '2026-11-24 12:00'), (2, null, null)";

const rowsOf = (values: string, order = "") =>
  `select * from (values ${values}) as held(id, text, at) ${order}`;

const MOVES: readonly { readonly by: string; readonly values: string }[] = [
  { by: "a row added", values: `${ROWS}, (3, 'new', null)` },
  { by: "a row repeated", values: `${ROWS}, (2, null, null)` },
  { by: "a row removed", values: "(1, 'kept', timestamp '2026-11-24 12:00')" },
  { by: "a text changed", values: ROWS.replace("'kept'", "'changed'") },
  { by: "a null filled with no text", values: ROWS.replace("(2, null,", "(2, '',") },
  { by: "a value cleared", values: ROWS.replace("'kept'", "null") },
  { by: "a date moved by a millisecond", values: ROWS.replace("12:00'", "12:00:00.001'") },
  {
    by: "a value moved to another row",
    values: "(1, null, timestamp '2026-11-24 12:00'), (2, 'kept', null)",
  },
];

it.layer(getTestDB())("a sealed statement's digest", (it) => {
  it.effect("is the same for the same rows, in whatever order they are read", () =>
    Effect.gen(function* () {
      const first = yield* sealed(rowsOf(ROWS, "order by id asc"));
      const again = yield* sealed(rowsOf(ROWS, "order by id asc"));
      const turned = yield* sealed(rowsOf(ROWS, "order by id desc"));

      assert.equal(again.digest, first.digest);
      assert.equal(turned.digest, first.digest);
      assert.deepEqual(turned.rows, first.rows?.toReversed(), "the rows keep the order read");
    }),
  );

  it.effect("of no rows is the digest a cursor reads as nothing past it", () =>
    Effect.gen(function* () {
      const none = yield* sealed(`${rowsOf(ROWS)} where false`);

      assert.deepEqual([none.rows, none.digest], [[], NO_ROWS_DIGEST]);
      assert.match(none.snapshot ?? "", /^\d+:\d+:/u);
    }),
  );

  for (const { by, values } of MOVES) {
    it.effect(`moves with ${by}`, () =>
      Effect.gen(function* () {
        const before = yield* sealed(rowsOf(ROWS));
        const after = yield* sealed(rowsOf(values));

        assert.notEqual(after.digest, before.digest);
      }),
    );
  }
});

it.layer(getTestDB())("statements sealed together", (it) => {
  it.effect("are each answered as they are alone, by their own parameters", () =>
    Effect.gen(function* () {
      const sealer = pollSealer(yield* SqlClient.SqlClient);

      const statements: readonly LiveStatement[] = [
        {
          sql: `select id, id * 1.5::float8 as half, $2::text as "named $1", 'it''s $1' as quoted from generate_series(1, $1::int) as id order by id desc`,
          params: [3, "first"],
        },
        { sql: "select 1 as id where false", params: [] },
        {
          sql: `select $1::text as text, null::text as none, true as held, '{"b": [1, "$1"], "a": null}'::jsonb as part`,
          params: ["second"],
        },
      ];

      const alone = yield* Effect.forEach(statements, (statement) => sealer.seal(statement));
      const together = yield* sealer.sealTogether(statements);
      const answers = (sealed: typeof together) => sealed.map(({ rows, digest }) => [rows, digest]);

      assert.deepEqual(answers(together), answers(alone));
      assert.equal(new Set(together.map(({ snapshot }) => snapshot)).size, 1);
      assert.match(together[1]?.snapshot ?? "", /^\d+:\d+:/u);
    }),
  );
});

interface PlanNode {
  readonly "Node Type": string;
  readonly "Relation Name"?: string;
  readonly Plans?: readonly PlanNode[];
}

const planOf = ({ sql, params }: LiveStatement) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const [explained] = yield* client.unsafe<{
      readonly "QUERY PLAN": readonly { readonly Plan: PlanNode }[];
    }>(`explain (format json) ${sql}`, params);

    return explained?.["QUERY PLAN"][0]?.Plan ?? assert.fail("the statement was not explained");
  });

const spelled = (node: PlanNode): string =>
  `${node["Node Type"]} ${node["Relation Name"] ?? ""}(${(node.Plans ?? []).map(spelled).join()})`;

const plansWithin = (node: PlanNode): readonly string[] => [
  spelled(node),
  ...(node.Plans ?? []).flatMap(plansWithin),
];

it.layer(getTestDB())("a statement read for its rows", (it) => {
  it.effect("runs on the plan it has alone", () =>
    Effect.gen(function* () {
      const outside = inboxOutsideStatements(
        "reader",
        sql`select ${inboxItem.taskId} from ${inboxItem}`,
        new Date(0),
        true,
      );

      const outsideAgents = Option.getOrThrow(outside.outsideAgents);

      const alone = yield* planOf(outsideAgents);
      const read = yield* planOf({ ...outsideAgents, sql: rowsSql(outsideAgents) });

      assert.ok(plansWithin(read).includes(spelled(alone)), spelled(read));
    }),
  );

  it.effect("runs on the plan it has alone beside a transcript's other parts", () =>
    Effect.gen(function* () {
      const id = randomUUID();

      const parts = agentTranscriptRead.statements(
        {
          id,
          call: "",
          head: "",
          held: "",
          userId: "reader",
          ownerId: "owner",
          conversationId: id,
          parentConversationId: id,
          agentId: id,
        },
        "1:1",
      );

      const statements = Object.values(Option.getOrThrow(parts));
      const together = plansWithin(yield* planOf(togetherSql(statements)));

      for (const statement of statements) {
        const alone = spelled(yield* planOf(statement));
        assert.ok(together.includes(alone), alone);
      }
    }),
  );
});

const choosing = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const userId = yield* openUser;
  const id = randomUUID();
  const ran: string[] = [];

  const choose = (value: string) =>
    Effect.flatMap(memberDb(userId), (db) =>
      writeViewChoice(db, {
        id,
        key: VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW,
        organizationId: null,
        value,
      }),
    );

  yield* choose("kept");

  const counted = new Proxy(sql, {
    get: (client, key: keyof SqlClient.SqlClient) =>
      key === "unsafe"
        ? (statement: string, params?: readonly unknown[]) => {
            ran.push(statement);

            return client.unsafe(statement, params);
          }
        : client[key],
  });

  const poll = (after?: string) =>
    Effect.map(
      liveQueryParts(viewChoicesRead, { userId }, after === undefined ? {} : { after }, LOOK),
      ({ queries }) => queries.choices,
    ).pipe(Effect.provideService(SqlClient.SqlClient, counted));

  const first = yield* poll();
  ran.length = 0;

  return { changed: choose("changed"), first, id, poll, ran };
});

it.layer(getTestDB())("a held poll", (it) => {
  it.effect("already past its digest is answered from the one run that found it", () =>
    Effect.gen(function* () {
      const { changed, first, id, poll, ran } = yield* choosing;
      yield* changed;
      const moved = yield* poll(first.digest);

      assert.equal(ran.length, 1);
      assert.deepEqual(idsOf(moved), [id]);
      assert.notEqual(moved.digest, first.digest);
      assert.equal(moved.digest, (yield* poll()).digest, "the digest names the rows it carries");
    }),
  );

  it.effect("runs its statement once a look, and is answered by the look that finds a change", () =>
    Effect.gen(function* () {
      const { changed, first, id, poll, ran } = yield* choosing;
      const held = yield* Effect.forkChild(poll(first.digest));
      yield* TestClock.adjust(Duration.millis(1));
      assert.equal(ran.length, 1);
      assert.equal(held.pollUnsafe(), undefined, "the poll is held");

      yield* changed;
      yield* TestClock.adjust(LOOK);
      const moved = yield* Fiber.join(held);

      assert.equal(ran.length, 2);
      assert.deepEqual(idsOf(moved), [id]);
    }),
  );

  it.effect("nothing moved ends with its digest and no rows", () =>
    Effect.gen(function* () {
      const { first, poll, ran } = yield* choosing;
      const held = yield* Effect.forkChild(poll(first.digest));
      yield* TestClock.adjust(Duration.millis(1));
      assert.equal(ran.length, 1);
      yield* TestClock.adjust(HOLD);
      const unchanged = yield* Fiber.join(held);

      assert.equal(unchanged.digest, first.digest);
      assert.ok(unchanged.snapshot !== undefined);
      assert.ok(!("rows" in unchanged), "an unchanged answer carries no rows");
    }),
  );
});
