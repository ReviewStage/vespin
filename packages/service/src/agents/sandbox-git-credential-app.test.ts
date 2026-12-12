import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { Clock, ConfigProvider, Duration, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { githubCredentialAnswer } from "./github-credential.js";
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

const boxStanding = (sessionId: string, name: string) =>
  Effect.gen(function* () {
    const id = randomInt(100_000, 1_000_000_000);

    const installation: InstallationFixture = {
      id,
      login: "Acme",
      accountId: id + 1,
      repositories: [{ owner: "Acme", name: "Relay" }],
    };

    const owner = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(owner);
    yield* connectWorkspaceGitHub(workspaceId, installation);
    const manager = yield* openManagerAgent(owner, workspaceId);
    const sandbox = memorySandbox();

    yield* adoptedSessionSandbox(
      { sessionId, agentId: manager.id, recordedAt: new Date(0) },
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

    const ask = (token: string) =>
      Effect.promise(async () => {
        const response = await web.handler(
          new Request(`${ORIGIN}${GIT_CREDENTIAL_PATH}`, {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: GIT_ASK,
          }),
        );

        return { status: response.status, body: await response.text() };
      });

    const mints = () => github.sent.filter((sent) => sent.url.endsWith("/access_tokens")).length;

    return { ask, mints, running: record.running };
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
