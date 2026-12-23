import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { createTask } from "@repo/database/models/task-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { Clock, ConfigProvider, Duration, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import {
  GIT_CREDENTIAL_ACCESS,
  type GitCredentialAccess,
  gitCredentialUrl,
  githubCredentialAnswer,
} from "./github-credential.js";
import { gitCredentialApp } from "./sandbox-git-credential-app.js";
import {
  type BoxClaims,
  boxGitCredentialKey,
  boxGitCredentialToken,
  GIT_CREDENTIAL_PATH,
} from "./sandbox-git-credential-token.js";

const ORIGIN = "https://app.test";

const SESSION_SECRET = "fixture-session-secret-for-git-credentials";

const OTHER_SECRET = "another-deployment-session-secret-entirely";

const GIT_ASK = "protocol=https\nhost=github.com\npath=Acme/Relay.git\n\n";

const configOf = (secret: string) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown({ BETTER_AUTH_SECRET: secret }));

const tokenUnder = (secret: string, claims: BoxClaims) =>
  Effect.provide(
    Effect.map(boxGitCredentialKey, (key) =>
      Option.match(key, {
        onNone: () => assert.fail("no box key"),
        onSome: (held) => Redacted.value(boxGitCredentialToken(held, claims)),
      }),
    ),
    configOf(secret),
  );

const BOX_AGENT = {
  MANAGER: "Manager",
  REPOSITORY: "repository agent",
  NO_REPOSITORY: "repo-less coding agent",
} as const;

type BoxAgent = (typeof BOX_AGENT)[keyof typeof BOX_AGENT];

const boxStanding = (sessionId: string, name: string, kind: BoxAgent = BOX_AGENT.MANAGER) =>
  Effect.gen(function* () {
    const id = randomInt(100_000, 1_000_000_000);

    const installation: InstallationFixture = {
      id,
      login: "Acme",
      accountId: id + 1,
      repositories: [
        { owner: "Acme", name: "Relay" },
        { owner: "Acme", name: "api" },
      ],
    };

    const owner = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(owner);
    yield* connectWorkspaceGitHub(workspaceId, installation);

    const agentId =
      kind === BOX_AGENT.MANAGER
        ? (yield* openManagerAgent(owner, workspaceId)).id
        : kind === BOX_AGENT.REPOSITORY
          ? yield* openAgentOnOwnTask(owner, workspaceId)
          : yield* Effect.gen(function* () {
              const { id: taskId } = yield* createTask(owner, {
                organizationId: workspaceId,
                name: "Repo-less task",
              });

              const created = yield* createAgent(owner, {
                taskId,
                idempotencyKey: randomUUID(),
                model: "anthropic/claude-opus-5.5",
                effort: "high",
                repository: null,
                descriptionSnapshot: null,
                prompt: null,
                runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
                kind: AGENT_KIND.CODER,
              });

              return Option.getOrThrow(created).agent.id;
            });

    const sandbox = memorySandbox();

    yield* adoptedSessionSandbox(
      { sessionId, agentId, recordedAt: new Date(0) },
      { provider: MEMORY_PROVIDER, namespace: "", instanceId: name },
    );

    const record = sandbox.stand({ name });
    const github = githubReaching([installation]);

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      sandbox.layer,
      github.layer,
      configOf(SESSION_SECRET),
    );

    const web = HttpRouter.toWebHandler(
      gitCredentialApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    const ask = (token: string, access?: GitCredentialAccess) =>
      Effect.promise(async () => {
        const url = `${ORIGIN}${GIT_CREDENTIAL_PATH}`;

        const response = await web.handler(
          new Request(access === undefined ? url : gitCredentialUrl(url, access), {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: GIT_ASK,
          }),
        );

        return { status: response.status, body: await response.text() };
      });

    const mints = () => github.sent.filter((sent) => sent.url.endsWith("/access_tokens")).length;

    const mintedBodies = () =>
      github.sent
        .filter((sent) => sent.url.endsWith("/access_tokens"))
        .map((sent) => JSON.parse(sent.body))
        .filter((body) => body?.permissions?.contents !== undefined);

    return { ask, mints, mintedBodies, running: record.running };
  });

it.layer(getTestDB())("a sandbox's git credential helper asking the service", (it) => {
  it.effect(
    "answers git with a minted token for the box its token names, and still answers past the hour a token lives",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const box = yield* boxStanding("wrun_git_fresh", "agent-sandbox-git-fresh");

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_git_fresh",
            name: "agent-sandbox-git-fresh",
            running: box.running,
          });

          const first = yield* box.ask(token);
          yield* TestClock.adjust(Duration.hours(2));
          const later = yield* box.ask(token);

          for (const answered of [first, later]) {
            assert.equal(answered.status, 200);
            assert.match(answered.body, /^username=x-access-token\npassword=ghs_\w+\n$/u);
          }
        }),
      ),
  );

  it.effect.each(Object.values(BOX_AGENT))(
    "answers a %s's git read helper with a token on every checked repository that can only read contents, and its default ask with one that can write",
    (kind) =>
      Effect.scoped(
        Effect.gen(function* () {
          const slug =
            kind === BOX_AGENT.MANAGER
              ? "manager"
              : kind === BOX_AGENT.REPOSITORY
                ? "repository"
                : "repoless";

          const session = `wrun_git_read_${slug}`;
          const name = `agent-sandbox-${session}`;
          const box = yield* boxStanding(session, name, kind);
          const token = yield* tokenUnder(SESSION_SECRET, { session, name, running: box.running });

          const read = yield* box.ask(token, GIT_CREDENTIAL_ACCESS.READ);
          const [readBody] = box.mintedBodies();
          const written = yield* box.ask(token);
          const writeBody = box.mintedBodies().at(-1);

          expect({
            read: read.status,
            readPassword: /^username=x-access-token\npassword=ghs_\w+\n$/u.test(read.body),
            readPermissions: readBody?.permissions,
            readRepositories: readBody?.repositories,
            written: written.status,
            writesContents: writeBody?.permissions?.contents,
            writeRepositories: writeBody?.repositories,
          }).toEqual({
            read: 200,
            readPassword: true,
            readPermissions: { contents: "read" },
            readRepositories: ["Relay", "api"],
            written: 200,
            writesContents: "write",
            writeRepositories: ["Relay", "api"],
          });
        }),
      ),
  );

  it.effect.each([
    {
      case: "another session's box",
      secret: SESSION_SECRET,
      claims: (running: string) => ({
        session: "wrun_git_other",
        name: "agent-sandbox-git-held",
        running,
      }),
    },
    {
      case: "an earlier boot of the same box",
      secret: SESSION_SECRET,
      claims: () => ({
        session: "wrun_git_held",
        name: "agent-sandbox-git-held",
        running: "1",
      }),
    },
    {
      case: "a token another deployment's secret signed",
      secret: OTHER_SECRET,
      claims: (running: string) => ({
        session: "wrun_git_held",
        name: "agent-sandbox-git-held",
        running,
      }),
    },
  ])("refuses a token naming $case and mints nothing", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* boxStanding("wrun_git_held", "agent-sandbox-git-held");
        const token = yield* tokenUnder(row.secret, row.claims(box.running));

        const answered = yield* box.ask(token);

        assert.equal(answered.status, 401);
        assert.equal(answered.body.includes("password="), false);
        assert.equal(box.mints(), 0);
      }),
    ),
  );
});

it.effect("a member's own token answers git only for its agent's repository", () =>
  Effect.sync(() => {
    const credential = {
      token: Redacted.make("ghp_member_fixture"),
      fullName: "Acme/Relay",
      access: {
        kind: GITHUB_ACCESS.TOKEN,
        githubLogin: "octo-member",
        githubUserId: "4242",
        markInvalid: Effect.void,
      },
    };

    assert.deepEqual(
      ["acme/relay.git", "Acme/Other.git", undefined].map((path) =>
        githubCredentialAnswer(credential, path),
      ),
      ["username=octo-member\npassword=ghp_member_fixture\n", undefined, undefined],
    );
  }),
);
