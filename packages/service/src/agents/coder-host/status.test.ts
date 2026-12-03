// status.test.ts -- the failure word's TS rule and its SQL fragment read one table alike.
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import type { AgentLatestTurn } from "@repo/database/models/agent-store";
import { getTestDB } from "@repo/database/testing";
import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { CODER_REFUSAL } from "./bounds.js";
import { agentFailureOf, failureWordOf, hostAwayDetail } from "./status.js";

type Turn = Pick<AgentLatestTurn, "status" | "failure" | "failureDetail">;

/** A failed turn the model's failure settled, carrying the detail given. */
const modelFailed = (failureDetail: string | null): Turn => ({
  status: TURN_STATUS.FAILED,
  failure: TURN_FAILURE.MODEL,
  failureDetail,
});

/** Each newest turn, none where no turn stands, and the word the wire says for it, worked out by hand from `FAILURE_WORDS` and `SETTLED_FAILURES`. */
const CASES: readonly (readonly [string, Turn | undefined, AgentFailure | undefined])[] = [
  ["no turn", undefined, AGENT_FAILURE.NOT_STARTED],
  [
    "a running turn",
    { status: TURN_STATUS.RUNNING, failure: null, failureDetail: null },
    undefined,
  ],
  [
    "a turn the sweep settled",
    { status: TURN_STATUS.FAILED, failure: TURN_FAILURE.DEADLINE, failureDetail: "anything" },
    AGENT_FAILURE.ABANDONED,
  ],
  [
    "a failure neither settled nor the model's",
    { status: TURN_STATUS.FAILED, failure: TURN_FAILURE.PERSISTENCE, failureDetail: null },
    AGENT_FAILURE.OTHER,
  ],
  ["the model's failure with no detail", modelFailed(null), AGENT_FAILURE.MODEL],
  [
    "a refusal past the window",
    modelFailed("400: prompt is too long: 2 > 1"),
    AGENT_FAILURE.CONTEXT_OVERFLOW,
  ],
  ["a host that went away", modelFailed(hostAwayDetail("This Mac")), AGENT_FAILURE.OTHER],
  [
    "two refusals, the earlier listed winning",
    modelFailed(`${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} ${CODER_REFUSAL.NOT_REACHABLE}`),
    AGENT_FAILURE.GITHUB,
  ],
];

/** The word `failureWordOf` selects for the turn given, its columns bound as text. */
const sqlWordOf = (turn: Turn | undefined) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const text = (value: string | null | undefined) => sql`${value ?? null}::text`;

    const rows = yield* db
      .select({
        word: failureWordOf({
          id: text(turn === undefined ? null : "turn"),
          status: text(turn?.status),
          failure: text(turn?.failure),
          failureDetail: text(turn?.failureDetail),
        }),
      })
      .from(sql`(values (1)) as one (x)`);

    return rows[0]?.word ?? undefined;
  });

it.layer(getTestDB())("an agent's failure word", (it) => {
  it.effect.each(CASES)("reads %s alike in TS and in SQL", ([, turn, expected]) =>
    Effect.gen(function* () {
      assert.deepEqual([agentFailureOf(turn), yield* sqlWordOf(turn)], [expected, expected]);
    }),
  );
});
