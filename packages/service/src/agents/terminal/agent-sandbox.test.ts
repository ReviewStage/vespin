import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { type CommandRun, OPEN_INTERNET, SANDBOX_STATUS, type SandboxStatus } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer, Redacted } from "effect";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { agentSandboxName } from "../agent-sandbox-open.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { AgentSandbox, agentSandboxLayer } from "./agent-sandbox.js";
import { TMUX_EXIT } from "./tmux.js";

const SESSION = "wrun_fixture";

const FIXTURE_IMAGE = {
  reference: Effect.succeed("agent-image:fixture"),
  runner: Effect.succeed([]),
};

const SANDBOX = agentSandboxName(SESSION);
const RUNNING_SESSION = "sbs_running";
const SHELL = "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d";
const REPOSITORY = "Acme/Relay";
const MEMBER_TOKEN = "member-token-fixture";

const ownSession = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );

  return { userId, name: SANDBOX, sandboxSessionId: RUNNING_SESSION };
});

const ran = (exitCode: number, stdout = ""): CommandRun => ({ exitCode, stdout, stderr: "" });

function standing(
  status: SandboxStatus | undefined,
  shells: readonly string[] = [],
  listExit = 0,
  shellCheckExit: number = TMUX_EXIT.NO_SESSION,
) {
  const sandbox = memorySandbox({
    run: ({ ask }) => {
      const scriptAt = ask.args.indexOf("-c") + 1;
      const tmuxArgs = ask.args.slice(scriptAt + 2);

      if (tmuxArgs.length === 0) return ran(listExit, shells.join("\n"));

      if (tmuxArgs[0] === "new-session") return ran(0);
      const named = tmuxArgs.some((arg) => arg.startsWith(`=terminal-${SHELL}`));

      if (ask.args[scriptAt]?.includes("has-session")) return ran(named ? 0 : shellCheckExit);

      return ran(named ? 0 : 1);
    },
  });

  if (status !== undefined) {
    sandbox.stand({
      name: SANDBOX,
      status,
      running: RUNNING_SESSION,
      tags: { sessionId: SESSION },
    });
  }

  const layer = Layer.provide(
    agentSandboxLayer,
    Layer.mergeAll(
      LOCAL_AGENT_ENVIRONMENT,
      Layer.succeed(AgentImage, FIXTURE_IMAGE),
      sandbox.layer,
    ),
  );

  return { layer, state: sandbox.state, sandbox };
}

it.layer(getTestDB())("a coding agent's sandbox", (it) => {
  it.effect(
    "an installation's token is set at the firewall on GitHub's two hosts alone, every other host left open",
    () =>
      Effect.gen(function* () {
        const api = standing(SANDBOX_STATUS.RUNNING);
        const session = yield* ownSession;

        yield* Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(session, {
            token: Redacted.make("ghs_fixture"),
            fullName: REPOSITORY,
            access: { kind: GITHUB_ACCESS.APP },
          }),
        ).pipe(Effect.provide(api.layer));

        const authorization = `Basic ${Buffer.from("x-access-token:ghs_fixture").toString("base64")}`;
        const injected = [{ set: { authorization } }];
        assert.deepEqual(
          api.state.policies.map((each) => each.policy),
          [{ hosts: { "github.com": injected, "api.github.com": injected } }],
        );
        assert.notDeepEqual(api.state.policies[0]?.policy, OPEN_INTERNET);
      }),
  );

  it.effect(
    "a member's own token is set on the repository's git paths as Basic under their login and on its REST paths as a bearer, and nowhere else",
    () =>
      Effect.gen(function* () {
        const api = standing(SANDBOX_STATUS.RUNNING);
        const session = yield* ownSession;

        yield* Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(session, {
            token: Redacted.make(MEMBER_TOKEN),
            fullName: REPOSITORY,
            access: {
              kind: GITHUB_ACCESS.TOKEN,
              githubLogin: "octo-member",
              githubUserId: "4242",
              markInvalid: Effect.void,
            },
          }),
        ).pipe(Effect.provide(api.layer));

        const basic = `Basic ${Buffer.from(`octo-member:${MEMBER_TOKEN}`).toString("base64")}`;
        const bearer = `Bearer ${MEMBER_TOKEN}`;
        assert.deepEqual(
          api.state.policies.map((each) => each.policy),
          [
            {
              hosts: {
                "github.com": ["info/refs", "git-upload-pack", "git-receive-pack"].map(
                  (endpoint) => ({
                    path: { exact: `/${REPOSITORY}.git/${endpoint}` },
                    set: { authorization: basic },
                  }),
                ),
                "api.github.com": [
                  { path: { exact: `/repos/${REPOSITORY}` }, set: { authorization: bearer } },
                  { path: { startsWith: `/repos/${REPOSITORY}/` }, set: { authorization: bearer } },
                ],
              },
            },
          ],
        );
      }),
  );
});
