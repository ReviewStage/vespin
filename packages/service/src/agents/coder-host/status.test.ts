import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import type { AgentLatestTurn } from "@repo/database/models/agent-store";
import { getTestDB } from "@repo/database/testing";
import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { HOSTED_API_ERROR } from "@repo/wire";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { CODER_REFUSAL } from "./bounds.js";
import {
  agentFailureOf,
  failureWordOf,
  HOST_REMOVED_DETAIL,
  HOST_VM_AWAY_DETAIL,
  hostAwayDetail,
} from "./status.js";

type Turn = Pick<AgentLatestTurn, "status" | "failure" | "failureDetail">;

const modelFailed = (failureDetail: string | null): Turn => ({
  status: TURN_STATUS.FAILED,
  failure: TURN_FAILURE.MODEL,
  failureDetail,
});

const machineAway = (failureDetail: string | null): Turn => ({
  ...modelFailed(failureDetail),
  failure: TURN_FAILURE.MACHINE_AWAY,
});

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
    { status: TURN_STATUS.FAILED, failure: "persistence", failureDetail: null },
    AGENT_FAILURE.OTHER,
  ],
  ["the model's failure with no detail", modelFailed(null), AGENT_FAILURE.MODEL],
  [
    "a host from before the Grok Build rename saying it is signed out",
    modelFailed(
      "Cursor isn't signed in on this Mac. Run vespin-host cursor-login in Terminal there and approve the sign-in in your browser, then send a message.",
    ),
    AGENT_FAILURE.MACHINE_SIGN_IN,
  ],
  [
    "a refusal past the window",
    modelFailed("400: prompt is too long: 2 > 1"),
    AGENT_FAILURE.CONTEXT_OVERFLOW,
  ],
  ["a host that went away", machineAway(hostAwayDetail("This Mac")), AGENT_FAILURE.MACHINE_AWAY],
  [
    "a host VM agent's Mac that lapsed",
    machineAway(HOST_VM_AWAY_DETAIL),
    AGENT_FAILURE.MACHINE_AWAY,
  ],
  ["an away machine with no detail", machineAway(null), AGENT_FAILURE.MACHINE_AWAY],
  ["a host that was removed", machineAway(HOST_REMOVED_DETAIL), AGENT_FAILURE.MACHINE_REMOVED],
  [
    "a host that went away, stored as the model's failure",
    modelFailed(hostAwayDetail("This Mac")),
    AGENT_FAILURE.MACHINE_AWAY,
  ],
  [
    "a host VM agent's Mac that lapsed, stored as the model's failure",
    modelFailed(HOST_VM_AWAY_DETAIL),
    AGENT_FAILURE.MACHINE_AWAY,
  ],
  [
    "a launch the runner lost to a full disk",
    {
      status: TURN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: "failed agy's settings could not be written: ENOSPC: no space left on device",
    },
    AGENT_FAILURE.DISK_FULL,
  ],
  [
    "a launch the sandbox refused for a full disk",
    {
      status: TURN_STATUS.FAILED,
      failure: TURN_FAILURE.SANDBOX,
      failureDetail: `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} mkdir: cannot create directory: No space left on device`,
    },
    AGENT_FAILURE.DISK_FULL,
  ],
  [
    "a model the plan leaves out",
    modelFailed(`${CODER_REFUSAL.MODEL_NOT_IN_PLAN}; failed agy offers no model a, only b`),
    AGENT_FAILURE.MODEL_NOT_IN_PLAN,
  ],
  [
    "a plan the service would not sign a launch in on",
    modelFailed(
      `failed account/login/start: The service refused the plan's sign-in: ${HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT}`,
    ),
    AGENT_FAILURE.PLAN_SIGNED_OUT,
  ],
  [
    "two refusals, the earlier listed winning",
    modelFailed(`${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} ${CODER_REFUSAL.NOT_REACHABLE}`),
    AGENT_FAILURE.GITHUB,
  ],
];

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
