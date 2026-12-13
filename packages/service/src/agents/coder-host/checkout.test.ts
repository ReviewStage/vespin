import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  type Agent,
  createAgent,
  hasRepository,
  readAgent,
} from "@repo/database/models/agent-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openAccount, startTask } from "@repo/database/testing";
import { AGENT_AUTHOR, type AgentAuthor } from "@repo/features/agent-wire";
import { COMMIT_AUTHOR } from "@repo/settings";
import { Effect, Option } from "effect";
import { LINK_OUTCOME } from "../../github/github-installations.js";
import {
  connectWorkspaceGitHub,
  GITHUB_FIXTURE_BOT,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
  openGithubUser,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { sandboxDouble } from "../../testing/repository-sandbox.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  type AgentRepositoryRead,
  agentAuthorship,
  agentCheckoutPlan,
  agentRepositoryRead,
  cloneAgentRepository,
  finishCheckoutWith,
  openWorkingFolder,
} from "./checkout.js";

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

const installationOf = (id: number): InstallationFixture => ({
  id,
  login: RELAY.owner,
  repositories: [RELAY],
});

const BOT_IDENTITY = {
  name: GITHUB_FIXTURE_BOT.login,
  email: `${GITHUB_FIXTURE_BOT.id}+${GITHUB_FIXTURE_BOT.login}@users.noreply.github.com`,
} as const;

const DEVELOPER = { id: 7_001, login: "ada", name: "Ada Lovelace" } as const;

const DEVELOPER_TOKEN = "ghu_standing";

const TOKEN_HEADER = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;

function carriesToken(text: string): boolean {
  return [GITHUB_FIXTURE_INSTALLATION_TOKEN, TOKEN_HEADER, DEVELOPER_TOKEN].some((token) =>
    text.includes(token),
  );
}

const RELAY_CLONE_URL = `https://github.com/${RELAY_FULL_NAME}.git`;

function tokenRuns(sandbox: ReturnType<typeof sandboxDouble>) {
  return sandbox.runs.flatMap((run) =>
    carriesToken(JSON.stringify(run))
      ? [run.env?.[REPOSITORY_SANDBOX_CONTRACT.VARIABLE.URL] ?? run.command]
      : [],
  );
}

function developerReach(pushes: boolean) {
  return (sent: SentToGitHub): Response | undefined => {
    if (sent.headers.get("authorization") !== `Bearer ${DEVELOPER_TOKEN}`) return undefined;
    const { pathname } = new URL(sent.url);

    if (pathname === "/user") return Response.json({ ...DEVELOPER, type: "User" });

    if (pathname === `/repos/${RELAY_FULL_NAME}`) {
      return Response.json({ full_name: RELAY_FULL_NAME, permissions: { push: pushes } });
    }

    return undefined;
  };
}

const openAgent = (installation: InstallationFixture, owner = openGithubUser()) =>
  Effect.gen(function* () {
    const userId = yield* owner;

    const task = yield* startTask(userId, {
      name: "Teammate invitations",
      repository: RELAY_FULL_NAME,
    });

    assert.equal(
      yield* connectWorkspaceGitHub(task.workspaceId, installation),
      LINK_OUTCOME.LINKED,
    );

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-1",
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));
    const { agent } = started.value;
    assert.ok(hasRepository(agent));

    return {
      agent,
      workspaceId: task.workspaceId,
      target: { userId, conversationId: agent.conversationId },
    };
  });

const askedBy = (agent: Agent, workspaceId: string, requester: string, ts: string) =>
  Effect.gen(function* () {
    yield* joinWorkspace(workspaceId, requester);

    const originId = yield* recordOrigin({
      source: { kind: ORIGIN_KIND.SLACK_MESSAGE, workspaceId, channel: "C01", ts },
      requesterUserId: requester,
    });

    yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
      { originId, how: ORIGIN_LINK_HOW.NAMED },
    ]);
  });

const authorOf = (userId: string, agent: Agent) =>
  Effect.map(
    readAgent(userId, agent.id),
    (read): AgentAuthor | null => Option.getOrThrow(read).author,
  );

const checkOut = (
  target: { readonly userId: string; readonly conversationId: string },
  agent: Parameters<typeof agentRepositoryRead>[1],
  sandbox: ReturnType<typeof sandboxDouble>,
) =>
  Effect.tap(agentRepositoryRead(target, agent), (read) =>
    cloneAgentRepository(agent, sandbox, read),
  );

const finish = (
  target: { readonly userId: string; readonly conversationId: string },
  agent: Parameters<typeof agentRepositoryRead>[1],
  sandbox: ReturnType<typeof sandboxDouble>,
  read: AgentRepositoryRead,
) =>
  Effect.flatMap(agentCheckoutPlan(target, agent, read), (plan) =>
    finishCheckoutWith(sandbox, plan),
  );

const checkOutAndFinish = (
  target: { readonly userId: string; readonly conversationId: string },
  agent: Parameters<typeof agentRepositoryRead>[1],
  sandbox: ReturnType<typeof sandboxDouble>,
) =>
  Effect.flatMap(checkOut(target, agent, sandbox), (read) => finish(target, agent, sandbox, read));

const repositoryMints = (sent: readonly SentToGitHub[]) =>
  sent.flatMap((one) => (handedRepositoryMint(one) ? [JSON.parse(one.body)] : []));

it.layer(getTestDB())("a coding agent's checkout", (it) => {
  it.effect(
    "the sandbox opens on a clone at the default branch, its write token held to the repository in the clone's own command alone, with no identity",
    () =>
      Effect.gen(function* () {
        const installation = installationOf(12);
        const { agent, target } = yield* openAgent(installation);
        const github = githubReaching([installation], undefined, {}, developerReach(false));
        const sandbox = sandboxDouble(() => undefined);

        yield* checkOut(target, agent, sandbox).pipe(Effect.provide(github.layer));

        assert.deepEqual(sandbox.clones, [
          {
            repository: RELAY_FULL_NAME,
            branch: RELAY.defaultBranch,
            url: RELAY_CLONE_URL,
          },
        ]);
        assert.equal(sandbox.checkedOut, RELAY_FULL_NAME);
        assert.deepEqual(tokenRuns(sandbox), [RELAY_CLONE_URL]);
        assert.equal(
          sandbox.runs.at(-1)?.env?.GIT_CONFIG_KEY_0,
          `http.${RELAY_CLONE_URL}.extraheader`,
        );
        assert.deepEqual(sandbox.identities, []);
        assert.deepEqual(repositoryMints(github.sent), [
          {
            repositories: [RELAY.name],
            permissions: { contents: "write", pull_requests: "write" },
          },
        ]);
        assert.equal(yield* authorOf(target.userId, agent), null);
      }),
  );

  it.effect(
    "finishing the checkout sets the identity and hands no command the token, and a developer whose GitHub may not push leaves the commits the App's",
    () =>
      Effect.gen(function* () {
        const installation = installationOf(7);
        const { agent, target } = yield* openAgent(installation);
        const github = githubReaching([installation], undefined, {}, developerReach(false));
        const sandbox = sandboxDouble(() => undefined);

        yield* checkOutAndFinish(target, agent, sandbox).pipe(Effect.provide(github.layer));

        assert.deepEqual(tokenRuns(sandbox), [RELAY_CLONE_URL]);
        assert.deepEqual(sandbox.identities, [BOT_IDENTITY]);
        assert.equal(yield* authorOf(target.userId, agent), AGENT_AUTHOR.APP_NO_PUSH);
        assert.deepEqual(repositoryMints(github.sent), [
          {
            repositories: [RELAY.name],
            permissions: { contents: "write", pull_requests: "write" },
          },
        ]);
      }),
  );

  it.effect(
    "an agent whose origin names a teammate as its requester commits as the teammate, though its owner has no GitHub sign-in",
    () =>
      Effect.gen(function* () {
        const installation = installationOf(9);
        const { agent, target, workspaceId } = yield* openAgent(installation, openAccount);
        yield* askedBy(agent, workspaceId, yield* openGithubUser(), "1.000");
        const github = githubReaching([installation], undefined, {}, developerReach(true));
        const sandbox = sandboxDouble(() => undefined);

        yield* checkOutAndFinish(target, agent, sandbox).pipe(Effect.provide(github.layer));

        assert.deepEqual(sandbox.identities, [
          {
            name: DEVELOPER.name,
            email: `${DEVELOPER.id}+${DEVELOPER.login}@users.noreply.github.com`,
          },
        ]);
        assert.equal(yield* authorOf(target.userId, agent), AGENT_AUTHOR.DEVELOPER);
      }),
  );

  it.effect(
    "an agent started by a Manager acting on its own, with no member behind it, commits as the App though its owner may push, even where the initiative was recorded naming a member",
    () =>
      Effect.gen(function* () {
        const installation = installationOf(11);
        const { agent, target } = yield* openAgent(installation);

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.INITIATIVE, agentId: agent.id },
          requesterUserId: target.userId,
        });

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
          { originId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);
        const github = githubReaching([installation], undefined, {}, developerReach(true));
        const sandbox = sandboxDouble(() => undefined);

        yield* checkOutAndFinish(target, agent, sandbox).pipe(Effect.provide(github.layer));

        assert.deepEqual(sandbox.identities, [BOT_IDENTITY]);
        assert.equal(yield* authorOf(target.userId, agent), AGENT_AUTHOR.APP_AUTOMATION);
      }),
  );

  it.effect(
    "each further requester is credited as a co-author unless they chose the bot alone",
    () =>
      Effect.gen(function* () {
        const installation = installationOf(10);
        const { agent, target, workspaceId } = yield* openAgent(installation, openAccount);
        const declining = yield* openGithubUser();

        yield* writeAccountPreferences(declining, { commitAuthor: COMMIT_AUTHOR.APP });
        yield* askedBy(agent, workspaceId, yield* openGithubUser(), "1.000");
        yield* askedBy(agent, workspaceId, yield* openGithubUser(), "2.000");
        yield* askedBy(agent, workspaceId, declining, "3.000");
        const github = githubReaching([installation], undefined, {}, developerReach(true));

        const authorship = yield* agentAuthorship(target, agent).pipe(Effect.provide(github.layer));

        assert.deepEqual(authorship.coAuthors, [
          `Co-authored-by: ${DEVELOPER.name} <${DEVELOPER.id}+${DEVELOPER.login}@users.noreply.github.com>`,
          `Co-authored-by: ${BOT_IDENTITY.name} <${BOT_IDENTITY.email}>`,
        ]);
      }),
  );
});

it.effect("a refused working folder says what the machine answered", () =>
  Effect.gen(function* () {
    const denied = "mkdir: cannot create directory '/workspace/repository': Permission denied";

    const machine = { run: () => Promise.resolve({ exitCode: 1, stdout: "", stderr: denied }) };

    const refused = yield* Effect.flip(openWorkingFolder(machine));

    assert.ok(refused.reason.includes(denied));
  }),
);
