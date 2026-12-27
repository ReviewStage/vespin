import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { slackInstallation } from "../../schemas/slack-installation.js";
import { messages } from "../../schemas/storage.js";
import { SLACK_THREAD_ORIGIN } from "../../storage-vocabulary.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { recordSlackAgentThread } from "../slack-installation-store.js";

const MIGRATION = "20261226220538_slack_installation_team_url_backfill";

const WRITTEN_AT = new Date("2026-12-20T12:00:00.000Z");

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

const installHearing = (teamUrl: string | null, permalinks: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = yield* openAccount;
    const organizationId = yield* openWorkspace(userId);
    const agent = yield* openManagerAgent(userId, organizationId);

    yield* db.insert(slackInstallation).values({
      organizationId,
      teamId: "T0001",
      teamName: "Team",
      teamUrl,
      createdAt: WRITTEN_AT,
      updatedAt: WRITTEN_AT,
    });
    yield* recordSlackAgentThread({
      organizationId,
      channelId: "C0001",
      threadTs: "1764000000.000100",
      agentId: agent.id,
      userId,
      origin: SLACK_THREAD_ORIGIN.START,
    });
    yield* db.insert(messages).values(
      permalinks.map((url, at) => ({
        userId,
        conversationId: agent.conversationId,
        seq: at + 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [],
        metadata: { channel: MESSAGE_CHANNEL.SLACK, words: "Hello", url },
        placedAt: WRITTEN_AT,
      })),
    );

    return organizationId;
  });

const teamUrlOf = (organizationId: string) =>
  Effect.gen(function* () {
    const [row] = yield* (yield* Database)
      .select({ teamUrl: slackInstallation.teamUrl })
      .from(slackInstallation)
      .where(eq(slackInstallation.organizationId, organizationId));

    return row?.teamUrl;
  });

it.layer(getTestDB())("the Slack workspace address backfill", (it) => {
  it.effect(
    "fills an install from the one address its messages' permalinks name, and leaves one that names two, one whose permalinks are to another workspace's channel, and one already filled, as they stand on every run",
    () =>
      Effect.gen(function* () {
        const acme = "https://acme.slack.com/archives/C0001/p1764000000000100";
        const other = "https://other.slack.com/archives/C0001/p1764000000000200";
        const former = "https://former.slack.com/archives/C0FORMER/p1764000000000300";

        const installs = [
          yield* installHearing(null, [acme, former]),
          yield* installHearing(null, [acme, other]),
          yield* installHearing(null, [former]),
          yield* installHearing("https://kept.slack.com/", [acme]),
        ];

        const expected = ["https://acme.slack.com/", null, null, "https://kept.slack.com/"];

        yield* runBackfill;
        expect(yield* Effect.forEach(installs, teamUrlOf)).toEqual(expected);

        yield* runBackfill;
        expect(yield* Effect.forEach(installs, teamUrlOf)).toEqual(expected);
      }),
  );
});
