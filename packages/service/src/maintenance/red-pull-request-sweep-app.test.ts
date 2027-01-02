import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { task } from "@repo/database/schemas/task";
import {
  createTask,
  getTestDB,
  openAccount,
  openedPullRequest,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Logger, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { cronRunOf, sentCronRun } from "../testing/sent-cron-runs.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import {
  CRON_JOB,
  MAINTENANCE_RED_PULL_REQUESTS_PATH,
  RED_PULL_REQUEST_SWEEP,
} from "./maintenance-bounds.js";
import { redPullRequestSweepApp } from "./red-pull-request-sweep-app.js";

const CRON_SECRET = "cron-secret-red";

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  cronSecret: Redacted.make(CRON_SECRET),
};

const fullWarningsOfOneSweep = Effect.gen(function* () {
  const warnings: string[] = [];

  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Redis, yield* Redis),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(HostedEnvironment, ENVIRONMENT),
    NO_GITHUB,
    memorySandbox().layer,
    Logger.layer([
      Logger.make(({ logLevel, message }) => {
        if (logLevel === "Warn") warnings.push([message].flat().map(String).join(" "));
      }),
    ]),
  );

  const { handler, dispose } = HttpRouter.toWebHandler(
    redPullRequestSweepApp().pipe(HttpRouter.provideRequest(services)),
    { disableLogger: true },
  );

  yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

  const response = yield* Effect.promise(() =>
    handler(
      new Request(`https://app.test${MAINTENANCE_RED_PULL_REQUESTS_PATH}`, {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      }),
    ),
  );

  expect(response.status).toBe(200);

  return warnings.filter((warning) => warning.includes("sweep was full"));
});

it.layer(getTestDB())("the red pull request sweep", (it) => {
  it.effect("warns that it was full only once its candidates reach the cap", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, organizationId);
      const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
      yield* db.update(task).set({ managerAgentId: manager.id }).where(eq(task.id, taskId));
      const agent = yield* openTaskAgent(owner, organizationId, taskId);

      const openRed = (number: number) =>
        openedPullRequest(owner, agent, {
          number,
          title: `Fix ${number}`,
          url: `https://github.com/acme/api/pull/${number}`,
          state: PULL_REQUEST_STATE.OPEN,
          checks: CHECK_SUMMARY.FAILING,
          additions: 1,
          deletions: 1,
          changedFiles: 1,
        });

      for (let number = 1; number < RED_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN; number += 1) {
        yield* openRed(number);
      }

      expect(yield* fullWarningsOfOneSweep).toEqual([]);

      yield* openRed(RED_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN);

      const sentry = recordingSentry();

      expect(
        yield* Effect.provide(Effect.scoped(fullWarningsOfOneSweep), sentry.layer),
      ).toHaveLength(1);
      expect(sentCronRun(sentry)).toEqual(
        cronRunOf(CRON_JOB.RED_PULL_REQUESTS, RED_PULL_REQUEST_SWEEP.CRONTAB, "ok"),
      );
    }),
  );
});
