import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import {
  notePullRequestsMoved,
  PULL_REQUEST_MOVE,
} from "@repo/database/models/github-pull-request-moves";
import {
  linkIntegrationInstallation,
  markIntegrationInstallationDeleted,
} from "@repo/database/models/integration-installation-store";
import { rememberMemory } from "@repo/database/models/memory-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { claimChapterGeneration } from "@repo/database/models/pull-request-chapters-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  setInstallScript,
  setRepositorySetup,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { setWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import { member, user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openWorkspace,
  registerRepositories,
  startTask,
  workspaceDb,
} from "@repo/database/testing";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { orderedLiveRows } from "@repo/features/live-read";
import { LIVE_POLL_URL, LIVE_USER_QUERY } from "@repo/features/live-wire";
import { memorySummaryOf, WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PULL_REQUEST_CHAPTERS_READ,
  pullRequestChaptersOfLive,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "@repo/features/pull-request-chapters-live";
import {
  pullRequestMovedOfLive,
  REPOSITORY_PULL_REQUEST_MOVED_READ,
} from "@repo/features/pull-request-moved-live";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import {
  WORKSPACE_ENVIRONMENT_READ,
  workspaceVariablesOf,
} from "@repo/features/workspace-environment-live";
import {
  WORKSPACE_INTEGRATIONS_READ,
  workspaceIntegrationsOfLive,
} from "@repo/features/workspace-integrations-live";
import { WORKSPACE_INVITATIONS_READ, WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  repositoryIdOf,
} from "../testing/github-app-fake.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import {
  ask,
  askHeld,
  CHAPTERS_ENVIRONMENT,
  idsOf,
  ORIGIN,
  openUser,
} from "../testing/live-asks.js";
import { posthogServing } from "../testing/posthog-flags.js";
import { saveWorkspaceVariables } from "../workspace-environment/workspace-environment.js";
import { liveProcedures } from "./live-procedures.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";

it.layer(getTestDB())("a workspace's people's live read", (it) => {
  it.effect(
    "a workspace's people are answered polled as its members and former members for a member, and not found for an outsider",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, outsider] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        const path = `/api/live/workspace-members?workspaceId=${workspaceId}`;

        const polled = yield* ask({ bearer: owner, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACE_MEMBERS_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), ["former", "members"]);
        assert.deepEqual(
          Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ userId: Schema.String })))(
            answer.queries.members.rows,
          ).map(({ userId }) => userId),
          [owner],
        );
        assert.equal(answer.queries.members.sync, undefined);
        assert.equal(answer.queries.former.sync, undefined);
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered the member whose role changed, the one who left gone, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ownerId = yield* openUser;
        const teammateId = yield* openUser;
        const leaverId = yield* openUser;
        const otherId = yield* openUser;
        const workspaceId = yield* openWorkspace(ownerId);
        const elsewhere = yield* openWorkspace(otherId);
        yield* joinWorkspace(workspaceId, teammateId);
        yield* joinWorkspace(workspaceId, leaverId);
        yield* joinWorkspace(elsewhere, teammateId);
        const path = `/api/live/workspace-members?workspaceId=${workspaceId}`;

        const membershipOf = (organizationId: string, userId: string) =>
          Effect.map(
            db
              .select({ id: member.id })
              .from(member)
              .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
            ([row]) => row?.id ?? "",
          );

        const teammateHere = yield* membershipOf(workspaceId, teammateId);
        const leaverHere = yield* membershipOf(workspaceId, leaverId);

        const askPeople = (sync: string) =>
          Effect.map(
            askHeld(ownerId, path, sync),
            (body) => Schema.decodeUnknownSync(WORKSPACE_MEMBERS_READ.answer)(body).queries,
          );

        const whole = yield* askPeople("");
        const past = whole.members.sync?.next;
        assert.ok(past !== undefined && whole.members.sync?.past === undefined);
        assert.equal(idsOf(whole.members).length, 3);

        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(eq(member.id, teammateHere));
        yield* leaveWorkspace(workspaceId, leaverId);
        yield* db
          .update(member)
          .set({ role: WORKSPACE_ROLE.ADMIN })
          .where(eq(member.id, yield* membershipOf(elsewhere, teammateId)));
        const moved = yield* askPeople(past);

        assert.deepEqual(
          [idsOf(moved.members), moved.members.gone, idsOf(moved.former), moved.former.gone],
          [[teammateHere], [leaverHere], [], [teammateId, leaverId].toSorted()],
        );
        assert.equal(moved.members.sync?.past, past);

        const newcomerId = yield* openUser;
        yield* joinWorkspace(workspaceId, newcomerId);
        const newcomerHere = yield* membershipOf(workspaceId, newcomerId);

        const withheldFrom = (readerId: string) =>
          Effect.gen(function* () {
            const sqlClient = yield* SqlClient.SqlClient;

            const statements =
              workspaceMembersRead.delta?.withheld?.(
                { userId: readerId, workspaceId },
                {
                  keys: (_table, column) => (column === member.id ? [newcomerHere] : []),
                  topics: () => [newcomerId],
                  named: () => [],
                },
              ) ?? {};

            const ids = (statement: Option.Option<LiveStatement> | undefined) => {
              const { sql: text, params } = Option.getOrThrow(statement ?? Option.none());

              return Effect.map(
                sqlClient.unsafe<{ readonly id: string }>(text, [...params]),
                (rows) => rows.map(({ id }) => id),
              );
            };

            return [yield* ids(statements.members), yield* ids(statements.former)];
          });

        assert.deepEqual(yield* withheldFrom(ownerId), [[], []]);
        yield* leaveWorkspace(workspaceId, ownerId);
        assert.deepEqual(yield* withheldFrom(ownerId), [[newcomerHere], [newcomerId]]);
      }),
  );

  it.effect(
    "a workspace's invitations are answered polled with the service's origin for its owner, refused to a member, and not found for an outsider",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = `user-${randomUUID()}`;
        const teammate = `user-${randomUUID()}`;
        const outsider = `user-${randomUUID()}`;

        for (const id of [owner, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const path = `/api/live/workspace-invitations?workspaceId=${workspaceId}`;

        const polled = yield* ask({ bearer: owner, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(WORKSPACE_INVITATIONS_READ.answer)(polled.body);
        assert.equal(answer.origin, ORIGIN);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(answer.queries.invitations.rows, [], "nobody is invited yet");
        assert.deepEqual(yield* ask({ bearer: teammate, path }), {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: { error: HOSTED_API_ERROR.NOT_PERMITTED },
        });
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

const turnDiscord = posthogServing(FEATURE_FLAG.DISCORD_SERVER_TOOLS);

it.layer(getTestDB())("a workspace's integrations live read", (it) => {
  it.effect(
    "a member is answered their workspace's active Sentry installations and Linear organizations, its Slack bot's team, default repository, and channels' repositories, and whether the deployment holds each integration; another workspace's never appear, an outsider is not found, and a read named for another account is signed out",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const id of [owner, teammate, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);

        const sentry = (externalId: string, organizationId: string, userId: string) =>
          linkIntegrationInstallation({
            provider: TRIGGER_PROVIDER.SENTRY,
            externalId,
            organizationId,
            userId,
            accountLabel: "acme",
          });

        const [active, uninstalled, theirs] = [randomUUID(), randomUUID(), randomUUID()];
        yield* sentry(active, workspaceId, owner);
        yield* sentry(uninstalled, workspaceId, owner);
        yield* markIntegrationInstallationDeleted(TRIGGER_PROVIDER.SENTRY, uninstalled);
        yield* sentry(theirs, elsewhere, outsider);
        const [linearOrganization, theirLinear] = [randomUUID(), randomUUID()];

        for (const [externalId, organizationId, userId] of [
          [linearOrganization, workspaceId, owner],
          [theirLinear, elsewhere, outsider],
        ] as const) {
          yield* linkIntegrationInstallation({
            provider: TRIGGER_PROVIDER.LINEAR,
            externalId,
            organizationId,
            userId,
            accountLabel: "Acme",
          });
        }

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Acme",
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        yield* linkSlackInstallation({
          organizationId: elsewhere,
          teamId: "T0001",
          teamName: "Acme",
          teamUrl: "https://team.slack.com/",
          userId: outsider,
        });
        const path = `/api/live/workspace-integrations?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);

            const answer = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.answer)(
              polled.body,
            );

            assert.equal(answer.url, LIVE_POLL_URL);
            assert.deepEqual(
              answer.queries.slackChannelRepositories?.rows,
              [],
              "a released client still reads the channel repositories part, now empty",
            );

            const rows = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.rows)({
              linearOrganizations: answer.queries.linearOrganizations.rows,
              sentryInstallations: answer.queries.sentryInstallations.rows,
              slackInstallation: answer.queries.slackInstallation.rows,
            });

            assert.deepEqual(
              rows.slackInstallation.map((row) => row.defaultRepository),
              [null],
              "a released client still reads a default repository, now always none",
            );

            return workspaceIntegrationsOfLive(answer, rows);
          });

        const expected = {
          linear: {
            configured: false,
            organizations: [{ organizationId: linearOrganization, name: "Acme" }],
          },
          sentry: {
            configured: true,
            installations: [{ installationId: active, account: "acme" }],
          },
          slack: {
            configured: false,
            team: { id: "T0001", name: "Acme" },
          },
        };

        assert.deepEqual(yield* read(owner), expected);
        assert.deepEqual(
          yield* read(teammate),
          expected,
          "any member reads them, not only a manager",
        );
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );

  it.effect(
    "a workspace with the Discord flag is told its server is connected, and one without it, or a deployment without a server, is told nothing of Discord",
    () =>
      Effect.gen(function* () {
        const [owner, outsider] = [yield* openUser, yield* openUser];
        const flagged = yield* openWorkspace(owner);
        const unflagged = yield* openWorkspace(outsider);
        turnDiscord(flagged, true);
        const discord = { connectorUid: "discord/fixture", guildId: "100000000000000001" };

        const read = (bearer: string, workspaceId: string, held?: typeof discord) =>
          Effect.map(
            ask({
              bearer,
              path: `/api/live/workspace-integrations?workspaceId=${workspaceId}`,
              ...(held === undefined ? undefined : { discord: held }),
            }),
            ({ body }) => {
              const answer = Schema.decodeUnknownSync(WORKSPACE_INTEGRATIONS_READ.answer)(body);

              return "discordConnected" in answer ? answer.discordConnected : "absent";
            },
          );

        assert.equal(yield* read(owner, flagged, discord), true);
        assert.equal(yield* read(outsider, unflagged, discord), "absent");
        assert.equal(yield* read(owner, flagged), "absent");
      }),
  );
});

it.layer(getTestDB())("a workspace's sandbox moved read", (it) => {
  it.effect(
    "a member is answered the size chosen and when each script and run action was last saved, never a script or a command; an outsider is not found, and a read named for another account is signed out",
    () =>
      Effect.gen(function* () {
        const [owner, teammate, outsider] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);
        const owned = yield* workspaceDb(owner, workspaceId, WORKSPACE_ROLE.OWNER);
        const outsiders = yield* workspaceDb(outsider, elsewhere, WORKSPACE_ROLE.OWNER);
        const savedAt = new Date("2026-12-01T12:00:00.000Z");
        const secretWords = "only-the-setup-get-answers-this";

        yield* setWorkspaceSandboxVcpus(owned, 8, savedAt);
        yield* setInstallScript(owned, `echo ${secretWords}`, savedAt);
        yield* registerRepositories("acme/relay");
        yield* setRepositorySetup(
          owned,
          "acme/relay",
          REPOSITORY_SCRIPT_KIND.SETUP,
          `echo ${secretWords}`,
          savedAt,
        );
        yield* setRunActions(
          owned,
          "acme/relay",
          [{ label: "Dev", command: `echo ${secretWords}` }],
          savedAt,
        );
        yield* setInstallScript(outsiders, "echo theirs", savedAt);
        const path = `/api/live/workspace-sandbox-moved?workspaceId=${workspaceId}`;

        const read = (bearer: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({ bearer, path });
            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            assert.ok(!JSON.stringify(polled.body).includes(secretWords));

            const answer = Schema.decodeUnknownSync(WORKSPACE_SANDBOX_MOVED_READ.answer)(
              polled.body,
            );

            return Schema.decodeUnknownSync(WORKSPACE_SANDBOX_MOVED_READ.rows)({
              size: answer.queries.size.rows,
              install: answer.queries.install.rows,
              setups: answer.queries.setups.rows,
              runActions: answer.queries.runActions.rows,
            });
          });

        const rows = yield* read(owner);
        assert.deepEqual(rows.size, [{ workspaceId, vcpus: 8 }]);
        assert.deepEqual(rows.install, [{ id: workspaceId, updatedAt: savedAt.getTime() }]);
        assert.deepEqual(
          [rows.setups.length, rows.runActions.length],
          [1, 1],
          "one setup script and one run action",
        );
        assert.deepEqual(yield* read(teammate), rows, "any member reads them, not only a manager");
        assert.deepEqual(yield* ask({ bearer: outsider, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.equal(
          (yield* ask({ bearer: owner, forUser: outsider, path })).status,
          HOSTED_HTTP_STATUS.UNAUTHORIZED,
        );
      }),
  );
});

it.layer(getTestDB())("a workspace's memories' live read", (it) => {
  it.effect(
    "a member is answered every memory of their workspace polled, named by its keeper and forgettable by its keeper and an owner but no other member; a member of another workspace reads only their own, and is not found asking for this one",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const [owner, keeper, teammate, outsider] = [
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
          `user-${randomUUID()}`,
        ];

        for (const [id, name] of [
          [owner, "Olive Owner"],
          [keeper, "Kai Keeper"],
          [teammate, "Tess Teammate"],
          [outsider, "Otto Outsider"],
        ] as const) {
          yield* db.insert(user).values({ id, name, email: `${id}@app.test` });
        }

        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, keeper);
        yield* joinWorkspace(workspaceId, teammate);
        const elsewhere = yield* openWorkspace(outsider);
        yield* rememberMemory(
          yield* memberDb(keeper),
          workspaceId,
          "Deployments go out from main.",
          undefined,
        );
        yield* rememberMemory(
          yield* memberDb(outsider),
          elsewhere,
          "Pricing lives in billing.",
          undefined,
        );

        const read = (bearer: string, workspace: string) =>
          Effect.gen(function* () {
            const polled = yield* ask({
              bearer,
              path: `/api/live/workspace-memories?workspaceId=${workspace}`,
            });

            assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
            const answer = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.answer)(polled.body);
            assert.equal(answer.url, LIVE_POLL_URL);

            const { memories } = Schema.decodeUnknownSync(WORKSPACE_MEMORIES_READ.rows)({
              memories: answer.queries.memories.rows,
            });

            return orderedLiveRows(WORKSPACE_MEMORIES_READ.parts.memories, memories)
              .map(memorySummaryOf)
              .map((memory) => [memory.text, memory.keptBy?.name, memory.forgettable]);
          });

        assert.deepEqual(yield* read(keeper, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", true],
        ]);
        assert.deepEqual(yield* read(owner, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", true],
        ]);
        assert.deepEqual(yield* read(teammate, workspaceId), [
          ["Deployments go out from main.", "Kai Keeper", false],
        ]);
        assert.deepEqual(yield* read(outsider, elsewhere), [
          ["Pricing lives in billing.", "Otto Outsider", true],
        ]);
        assert.deepEqual(
          yield* ask({
            bearer: outsider,
            path: `/api/live/workspace-memories?workspaceId=${workspaceId}`,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );
});

const RELAY = { owner: "Acme", name: "Relay" } as const;

const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

const RELAY_INSTALLATION: InstallationFixture = {
  id: 9_300,
  login: RELAY.owner,
  repositories: [RELAY],
};

const askChapters = (options: {
  readonly bearer: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly github: FakeGitHub;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(HostedEnvironment, CHAPTERS_ENVIRONMENT),
      options.github.layer,
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(options.path, ORIGIN);

    for (const [name, value] of Object.entries(options.query)) url.searchParams.set(name, value);
    url.searchParams.set(LIVE_USER_QUERY, options.bearer);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("a workspace's environment variables' live read", (it) => {
  it.effect(
    "a member is answered every variable of their workspace, a config's value beside them and never a secret's; an outsider is not found",
    () =>
      Effect.gen(function* () {
        const [owner, teammate, outsider] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(outsider);
        const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));
        const secretValue = `secret-${randomUUID()}`;

        yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
          workspaceId,
          secret: true,
          variables: [{ name: "API_TOKEN", value: secretValue }],
        });

        yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
          workspaceId,
          secret: false,
          variables: [
            { name: "REGION", value: "us-east-1" },
            { name: "__proto__", value: "proto-value" },
          ],
        });

        const read = (bearer: string) =>
          askChapters({
            bearer,
            path: "/api/live/workspace-environment",
            query: { workspaceId },
            github: githubReaching([]),
          });

        const polled = yield* read(teammate);
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        assert.ok(
          !JSON.stringify(polled.body).includes(secretValue),
          "no secret's value is answered",
        );
        const answer = Schema.decodeUnknownSync(WORKSPACE_ENVIRONMENT_READ.answer)(polled.body);

        const rows = Schema.decodeUnknownSync(WORKSPACE_ENVIRONMENT_READ.rows)({
          variables: answer.queries.variables.rows,
        });

        assert.deepEqual(
          workspaceVariablesOf(
            orderedLiveRows(WORKSPACE_ENVIRONMENT_READ.parts.variables, rows.variables),
            answer.configs,
          ).map(({ name, secret, value, createdBy }) => ({
            name,
            secret,
            value,
            by: createdBy?.userId,
          })),
          [
            { name: "API_TOKEN", secret: true, value: undefined, by: owner },
            { name: "REGION", secret: false, value: "us-east-1", by: owner },
            { name: "__proto__", secret: false, value: "proto-value", by: owner },
          ],
        );

        assert.deepEqual(yield* read(outsider), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );
});

it.layer(getTestDB())("a pull request's chapters' live read", (it) => {
  it.effect(
    "a member is answered the workspace's newest chapters polled, through the agent and by the repository and number alike, with whether they can generate them, and an account outside it is not found either way though its own workspace keeps chapters of the same pull request",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Invitations", repository: RELAY_FULL_NAME });
        yield* joinWorkspace(task.workspaceId, teammate);
        yield* connectAgentApiKeys(teammate);
        yield* connectWorkspaceGitHub(task.workspaceId, RELAY_INSTALLATION);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: RELAY_FULL_NAME,
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        assert.ok(Option.isSome(started));
        const agentId = started.value.agent.id;

        const claimed = (
          organizationId: string,
          requestedBy: string,
          headSha: string,
          at: number,
        ) =>
          Effect.flatMap(memberDb(requestedBy), (db) =>
            claimChapterGeneration(db, {
              organizationId,
              repository: RELAY_FULL_NAME,
              pullRequestNumber: 7,
              baseSha: "ba5e000",
              headSha,
              now: new Date(at),
            }),
          );

        yield* claimed(task.workspaceId, owner, "c0ffee1", 1_000);
        yield* claimed(yield* openWorkspace(stranger), stranger, "dec0de2", 2_000);
        const github = githubReaching([RELAY_INSTALLATION]);

        const throughAgent = {
          path: "/api/live/pull-request-chapters",
          query: { id: agentId, number: "7" },
          github,
        };

        const byRepository = {
          path: "/api/live/repository-pull-request-chapters",
          query: { workspaceId: task.workspaceId, repository: RELAY_FULL_NAME, number: "7" },
          github,
        };

        const polled = yield* askChapters({ bearer: teammate, ...throughAgent });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(PULL_REQUEST_CHAPTERS_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        const read = pullRequestChaptersOfLive(answer.queries.chapters.rows ?? [], 7, answer);
        const repositoryPolled = yield* askChapters({ bearer: teammate, ...byRepository });
        assert.equal(repositoryPolled.status, HOSTED_HTTP_STATUS.OK);

        const repositoryAnswer = Schema.decodeUnknownSync(
          REPOSITORY_PULL_REQUEST_CHAPTERS_READ.answer,
        )(repositoryPolled.body);

        assert.deepEqual(
          pullRequestChaptersOfLive(
            repositoryAnswer.queries.chapters.rows ?? [],
            7,
            repositoryAnswer,
          ),
          read,
        );
        assert.deepEqual(read, {
          pullRequest: {
            number: 7,
            generatable: true,
            runsOn: { provider: MODEL_PROVIDER.ANTHROPIC, model: "claude-haiku-5-5" },
            runsOnChoices: [
              { provider: MODEL_PROVIDER.ANTHROPIC, model: "claude-haiku-5-5" },
              { provider: MODEL_PROVIDER.OPENAI, model: "gpt-6-luna" },
            ],
            chapters: {
              status: "generating",
              headSha: "c0ffee1",
              baseSha: "ba5e000",
              startedAt: 1_000,
            },
          },
        });

        const notFound = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        assert.deepEqual(yield* askChapters({ bearer: stranger, ...throughAgent }), notFound);
        assert.deepEqual(yield* askChapters({ bearer: stranger, ...byRepository }), notFound);
      }),
  );
});

it.layer(getTestDB())("a pull request's move's live read", (it) => {
  it.effect(
    "a member is answered when the pull request last moved polled, an account outside the workspace is not found, and no row of the statement reaches one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);
        yield* connectWorkspaceGitHub(workspaceId, RELAY_INSTALLATION);
        const repositoryId = repositoryIdOf(RELAY);

        yield* notePullRequestsMoved(
          repositoryId,
          [{ number: 7, head: { ref: "invitations", sha: "c0ffee1" } }],
          new Date(1_000),
          PULL_REQUEST_MOVE.OVERVIEW,
        );
        yield* notePullRequestsMoved(
          repositoryId,
          [{ number: 7 }],
          new Date(2_000),
          PULL_REQUEST_MOVE.CHECKS,
        );

        const moved = {
          path: "/api/live/repository-pull-request-moved",
          query: { workspaceId, repository: RELAY_FULL_NAME, number: "7" },
          github: githubReaching([RELAY_INSTALLATION]),
        };

        const polled = yield* askChapters({ bearer: teammate, ...moved });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);

        const answer = Schema.decodeUnknownSync(REPOSITORY_PULL_REQUEST_MOVED_READ.answer)(
          polled.body,
        );

        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(
          pullRequestMovedOfLive(answer.queries.moved.rows ?? []),
          Option.some({ movedAt: 2_000, overviewMovedAt: 1_000, headSha: "c0ffee1" }),
        );

        const releasedRow = Schema.Struct({
          number: Schema.Number,
          headSha: Schema.NullOr(Schema.String),
          movedAt: Schema.Number,
        });

        assert.deepEqual(
          Schema.decodeUnknownSync(Schema.Array(releasedRow))(answer.queries.moved.rows ?? []),
          [{ number: 7, headSha: "c0ffee1", movedAt: 2_000 }],
        );
        assert.deepEqual(yield* askChapters({ bearer: stranger, ...moved }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });

        const statement = Option.getOrThrow(
          repositoryPullRequestMovedRead.statements({
            userId: stranger,
            workspaceId,
            repository: RELAY_FULL_NAME,
            number: "7",
            repositoryId: String(repositoryId),
          }),
        ).moved;

        const sql = yield* SqlClient.SqlClient;
        assert.deepEqual(yield* sql.unsafe(statement.sql, [...statement.params]), []);
      }),
  );
});
