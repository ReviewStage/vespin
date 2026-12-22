import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { accountBearer, HOSTED_API_ERROR } from "@repo/features";
import { askLiveRead } from "@repo/features/hosted-call";
import { hostedClient } from "@repo/features/hosted-link";
import { LIVE_POLL_URL, pagedSyncParams } from "@repo/features/live-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { LIVE_RESTART } from "./live-follow.js";
import { followTaskList } from "./task-list-follow.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

function part(rows: readonly unknown[]) {
  return { capability: LIVE_POLL_URL, queryFingerprint: "fingerprint", expiresAt: 0, rows };
}

function onWire(rows: readonly unknown[]) {
  return { ...part(rows), rows: JSON.stringify(rows) };
}

it.effect(
  "an answer's row of a shape this build does not read is told as dropped, by its part and how many, and the rest are taken",
  () =>
    Effect.gen(function* () {
      const task = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
      const unread = { ...agentListRow(task, 2), id: "agent-2", title: 42 };
      const dropped: Array<readonly [string, number]> = [];
      const taken: number[] = [];

      const answer = {
        url: LIVE_POLL_URL,
        queries: {
          tasks: part([planListRow(task, "Task 1")]),
          agents: part([{ ...agentListRow(task, 1), id: "agent-1" }, unread]),
          issues: part([]),
        },
      };

      let polls = 0;

      const following = yield* Effect.forkChild(
        followTaskList({
          live: () => {
            polls += 1;

            return polls === 1 ? Effect.succeed(answer) : Effect.never;
          },
          take: (rows) =>
            Effect.sync(() => {
              taken.push(rows.agents.length);
            }),
          failed: () => undefined,
          behind: () => undefined,
          dropped: (name, count) => {
            dropped.push([name, count]);
          },
        }),
      );

      yield* settled;
      assert.deepEqual(dropped, [["agents", 1]]);
      assert.equal(taken[0], 1);
      yield* Fiber.interrupt(following);
    }),
);

it.effect(
  "a first read that failed is told, read again after the restart wait, and its rows taken",
  () =>
    Effect.gen(function* () {
      const task = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

      const reads = [
        { failure: "unavailable" },
        {
          url: LIVE_POLL_URL,
          queries: {
            tasks: part([planListRow(task, "Task 1")]),
            agents: part([{ ...agentListRow(task, 1), id: "agent-1" }]),
          },
        },
      ];

      const taken: string[] = [];

      let failures = 0;

      const following = yield* Effect.forkChild(
        followTaskList({
          live: () => {
            const read = reads.shift();

            return read === undefined ? Effect.never : Effect.succeed(read);
          },
          take: (rows) =>
            Effect.sync(() => {
              taken.push(...rows.agents.map((row) => row.id));
            }),
          failed: () => {
            failures += 1;
          },
          behind: () => undefined,
        }),
      );

      yield* settled;
      assert.equal(failures, 1);
      assert.deepEqual(taken, []);
      yield* TestClock.adjust(LIVE_RESTART);
      yield* settled;
      assert.deepEqual(taken, ["agent-1"]);
      yield* Fiber.interrupt(following);
    }),
);

it.effect(
  "an agent started after the access token expired is listed, where the first renewal got no answer",
  () =>
    Effect.gen(function* () {
      const task = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
      const agents = [{ ...agentListRow(task, 1), id: "agent-1" }];
      const renewals = [undefined, "fresh"];
      const taken: string[] = [];
      let accepted = "first";
      let token = "first";

      const service = recordingHttpClient((request) => {
        if (request.authorization !== `Bearer ${accepted}`) {
          return jsonResponse({ error: HOSTED_API_ERROR.INVALID_TOKEN }, HTTP_STATUS.UNAUTHORIZED);
        }

        return jsonResponse({
          url: LIVE_POLL_URL,
          queries: {
            tasks: onWire([planListRow(task, "Task 1")]),
            agents: onWire(agents),
            issues: onWire([]),
          },
        });
      });

      const hosted = hostedClient({
        baseUrl: "https://app.test",
        credential: accountBearer({
          readAccessToken: () => Effect.sync(() => token),
          refreshAccount: () =>
            Effect.sync(() => {
              token = renewals.shift() ?? token;
            }),
        }),
      });

      const following = yield* Effect.forkChild(
        followTaskList({
          live: (sync) =>
            Effect.provide(
              askLiveRead(hosted.live, TASK_LIST_READ, {
                userId: "user-1",
                ...pagedSyncParams(sync, undefined),
              }),
              service.layer,
            ),
          take: (rows) =>
            Effect.sync(() => {
              taken.push(...rows.agents.map((row) => row.id));
            }),
          failed: () => undefined,
          behind: () => undefined,
        }),
      );

      const listed = (id: string) =>
        Effect.gen(function* () {
          for (let tries = 0; tries < 200 && !taken.includes(id); tries += 1) {
            yield* TestClock.adjust("1 second");
            yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
          }
        });

      yield* listed("agent-1");
      expect(taken).toContain("agent-1");
      accepted = "fresh";
      agents.push({ ...agentListRow(task, 2), id: "agent-2" });
      yield* listed("agent-2");
      expect(taken).toContain("agent-2");
      yield* Fiber.interrupt(following);
    }),
);
