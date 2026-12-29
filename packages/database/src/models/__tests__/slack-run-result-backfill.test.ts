import { expect, it } from "@effect/vitest";
import { sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { slackAgentThread, slackInstallation } from "../../schemas/slack-installation.js";
import { SLACK_THREAD_ORIGIN } from "../../storage-vocabulary.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { slackAgentThreadAt } from "../slack-installation-store.js";

const MIGRATION = "20261229201925_slack_agent_thread_run_result_backfill";

const CHANNEL = "C0001";

const WRITTEN_AT = new Date("2026-12-10T12:00:00.000Z");

it.layer(getTestDB())("the Slack run result origin backfill", (it) => {
  it.effect("keeps a run result's thread with its agent, and leaves other origins alone", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);
      const agent = yield* openManagerAgent(userId, organizationId);

      const thread = {
        organizationId,
        channelId: CHANNEL,
        agentId: agent.id,
        userId,
        createdAt: WRITTEN_AT,
      };

      yield* db.insert(slackInstallation).values({
        organizationId,
        teamId: "T0001",
        teamName: "Team",
        createdAt: WRITTEN_AT,
        updatedAt: WRITTEN_AT,
      });

      yield* db.insert(slackAgentThread).values([
        { ...thread, threadTs: "1764000000.000100", origin: sql`'run_result'` },
        { ...thread, threadTs: "1764000000.000200", origin: SLACK_THREAD_ORIGIN.START },
      ]);

      yield* Effect.forEach(yield* migrationStatements(MIGRATION), (statement) =>
        client.unsafe(statement),
      );

      expect(yield* slackAgentThreadAt(organizationId, CHANNEL, "1764000000.000100")).toEqual(
        Option.some({ agentId: agent.id, userId, origin: SLACK_THREAD_ORIGIN.AGENT_POST }),
      );
      expect(yield* slackAgentThreadAt(organizationId, CHANNEL, "1764000000.000200")).toEqual(
        Option.some({ agentId: agent.id, userId, origin: SLACK_THREAD_ORIGIN.START }),
      );
    }),
  );
});
