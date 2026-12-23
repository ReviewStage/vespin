import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { appendSessionEntries } from "@repo/database/models/claude-session-entries";
import { agentTable } from "@repo/database/schemas/agent";
import { runnerLine } from "@repo/database/schemas/runner-line";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { eq } from "drizzle-orm";
import { ConfigProvider, Duration, Effect, Fiber, Layer, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import {
  AGENT_SANDBOX_RETENTION,
  AUTOMATION_RUN_RETENTION,
  MAINTENANCE_RETENTION_PATH,
  RUNNER_LINE_RETENTION,
  SESSION_ENTRY_RETENTION,
} from "./maintenance-bounds.js";
import { retentionApp } from "./retention-app.js";
import { deletedInBatches } from "./retention-batches.js";

const CRON_SECRET = "cron-secret-1";

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: Redacted.make(CRON_SECRET),
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

const AnswerSchema = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Number));

const swept = (...flags: readonly string[]) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const database = yield* Database;

    const { handler, dispose } = HttpRouter.toWebHandler(
      retentionApp().pipe(
        HttpRouter.provideRequest(
          Layer.mergeAll(
            Layer.succeed(SqlClient.SqlClient, sql),
            Layer.succeed(Database, database),
            Layer.succeed(HostedEnvironment, ENVIRONMENT),
            ConfigProvider.layer(
              ConfigProvider.fromUnknown(Object.fromEntries(flags.map((flag) => [flag, "true"]))),
            ),
          ),
        ),
      ),
      { disableLogger: true },
    );

    const response = yield* Effect.promise(() =>
      handler(
        new Request(`https://app.test${MAINTENANCE_RETENTION_PATH}`, {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        }),
      ),
    );

    const answer: unknown = yield* Effect.promise(() => response.json());
    yield* Effect.promise(() => dispose());

    return Schema.decodeUnknownSync(AnswerSchema)(answer);
  });

it.layer(getTestDB())("the retention cron", (it) => {
  it.effect("counts what it would delete, and deletes it only once the sweep's flag is on", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));
      yield* appendSessionEntries(
        userId,
        conversationId,
        { projectKey: "-workspace-repository", sessionId: randomUUID() },
        [
          {
            entry: { type: "user", uuid: "opening", parentUuid: null },
            blobKeys: [],
            blobBytes: 0,
          },
        ],
      );
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ archivedAt: new Date("2020-01-01T00:00:00Z") })
          .where(eq(agentTable.conversationId, conversationId)),
      );

      expect((yield* swept())["sessionEntries"]).toEqual({ eligible: 1 });
      expect((yield* swept())["sessionEntries"]).toEqual({ eligible: 1 });
      expect((yield* swept(SESSION_ENTRY_RETENTION.LIVE_FLAG))["sessionEntries"]).toEqual({
        deleted: 1,
      });
      expect((yield* swept())["sessionEntries"]).toEqual({ eligible: 0 });
    }),
  );

  it.effect("deletes a table's rows only on that table's own flag", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

      yield* Database.use((db) =>
        db.insert(runnerLine).values({ agentId, userId, launch: 1, text: "{}" }),
      );
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ archivedAt: new Date("1969-10-01T00:00:00Z") })
          .where(eq(agentTable.id, agentId)),
      );

      const others = [
        SESSION_ENTRY_RETENTION.LIVE_FLAG,
        AGENT_SANDBOX_RETENTION.LIVE_FLAG,
        AUTOMATION_RUN_RETENTION.LIVE_FLAG,
      ];

      expect((yield* swept(...others))["runnerLines"]).toEqual({ eligible: 1 });
      expect((yield* swept(RUNNER_LINE_RETENTION.LIVE_FLAG))["runnerLines"]).toEqual({
        deleted: 1,
      });
    }),
  );
});

it.effect("a retention sweep stops at its rows for a run", () =>
  Effect.gen(function* () {
    let left = 100;

    const running = yield* Effect.forkChild(
      deletedInBatches(
        (limit) =>
          Effect.sync(() => {
            const rows = Math.min(limit, left);
            left -= rows;

            return rows;
          }),
        { rowsPerBatch: 10, rowsPerRun: 25, budget: Duration.minutes(1) },
      ),
    );

    yield* TestClock.adjust(Duration.seconds(10));
    expect(yield* Fiber.join(running)).toBe(25);
    expect(left).toBe(75);
  }),
);
