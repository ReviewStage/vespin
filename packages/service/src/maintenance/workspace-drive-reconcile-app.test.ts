import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { recordWorkspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Duration, Effect, Layer, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { WorkspaceDriveBuilds } from "../agents/workspace-drive.js";
import { HostedEnvironment } from "../environment.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { cronRunOf, sentCronRun } from "../testing/sent-cron-runs.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import {
  CRON_JOB,
  WORKSPACE_DRIVE_RECONCILE,
  WORKSPACE_DRIVE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { workspaceDriveReconcileApp } from "./workspace-drive-reconcile-app.js";

const CRON_SECRET = "cron-secret-drives";

const ACTIVE_WORKSPACES = 51;

const MOST_STARTS_A_MINUTE = 15;

const MINUTE_MS = Duration.toMillis(Duration.minutes(1));

const activeWorkspaceOpened = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const conversationId = yield* openAgentConversation(userId, workspaceId);
  yield* recordWorkspaceDriveRepositories(
    workspaceId,
    { provider: MEMORY_PROVIDER, namespace: "" },
    ["acme/relay"],
    new Date(0),
  );
  yield* Database.use((db) =>
    db.insert(turns).values({
      userId,
      conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.SETTLED,
    }),
  );

  return workspaceId;
});

it.layer(getTestDB())("the daily reconcile of workspace drives", (it) => {
  it.effect(
    "asks for every active workspace's build, spread under the provider's start limit",
    () =>
      Effect.gen(function* () {
        const opened = yield* Effect.replicateEffect(activeWorkspaceOpened, ACTIVE_WORKSPACES);
        const sentry = recordingSentry();
        const startsAt = new Map<string, number>();

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Redis, yield* Redis),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(HostedEnvironment, {
            ...noHostedEnvironment,
            cronSecret: Redacted.make(CRON_SECRET),
          }),
          Layer.succeed(WorkspaceDriveBuilds, {
            started: (workspaceId, _provider, startsAfter) =>
              Effect.sync(() => void startsAt.set(workspaceId, Duration.toMillis(startsAfter))),
          }),
          memorySandbox().layer,
        );

        const { handler, dispose } = HttpRouter.toWebHandler(
          workspaceDriveReconcileApp().pipe(HttpRouter.provideRequest(services)),
          { disableLogger: true },
        );

        yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

        const response = yield* Effect.promise(() =>
          handler(
            new Request(`https://app.test${WORKSPACE_DRIVE_RECONCILE_PATH}`, {
              headers: { authorization: `Bearer ${CRON_SECRET}` },
            }),
          ),
        ).pipe(Effect.provide(sentry.layer));

        expect(response.status).toBe(200);
        expect(sentCronRun(sentry)).toEqual(
          cronRunOf(CRON_JOB.WORKSPACE_DRIVES, WORKSPACE_DRIVE_RECONCILE.CRONTAB, "ok"),
        );
        expect([...startsAt.keys()]).toEqual(expect.arrayContaining(opened));

        const starts = [...startsAt.values()];

        const busiestMinute = Math.max(
          ...starts.map(
            (from) => starts.filter((at) => at >= from && at < from + MINUTE_MS).length,
          ),
        );

        expect(busiestMinute).toBeLessThanOrEqual(MOST_STARTS_A_MINUTE);
      }),
  );
});
