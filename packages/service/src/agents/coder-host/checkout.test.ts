import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  type Agent,
  createAgent,
  hasRepository,
  readAgent,
} from "@repo/database/models/agent-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { setAppRepositoriesChecked } from "@repo/database/models/workspace-repositories";
import { addWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openWorkspace,
  registerRepositories,
  startTask,
} from "@repo/database/testing";
import { AGENT_AUTHOR, type AgentAuthor } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { COMMIT_AUTHOR } from "@repo/settings";
import { Effect, Option, Redacted } from "effect";
import { expect } from "vitest";
import { LINK_OUTCOME } from "../../github/github-installations.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_BOT,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
  memberRepositoryJson,
  openGithubUser,
  openTokenMember,
  repositoryIdOf,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import { sandboxDouble } from "../../testing/repository-sandbox.js";
import { GIT_CREDENTIAL_ACCESS } from "../github-credential.js";
import { ownFolderOf } from "../repository-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  type AgentRepositoryRead,
  agentAuthorship,
  agentGitHubCredential,
  agentGitHubCredentials,
  agentRepositoryRead,
  cloneAgentRepository,
  finishCheckoutWith,
  identityOn,
  openWorkingFolder,
  proxiedGitHubCredential,
  workspaceIdentity,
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
    cloneAgentRepository(agent, sandbox, read, [
      { token: read.bearer.token, fullName: read.fullName, access: { kind: GITHUB_ACCESS.APP } },
    ]),
  );

const finish = (
  target: { readonly userId: string; readonly conversationId: string },
  agent: Parameters<typeof agentRepositoryRead>[1],
  sandbox: ReturnType<typeof sandboxDouble>,
  read: AgentRepositoryRead,
) =>
  Effect.flatMap(identityOn(target, agent, read), (identity) =>
    finishCheckoutWith(sandbox, ownFolderOf(agent), identity),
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
        const sandbox = sandboxDouble();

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
            permissions: { contents: "write", issues: "write", pull_requests: "write" },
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
        const sandbox = sandboxDouble();

        yield* checkOutAndFinish(target, agent, sandbox).pipe(Effect.provide(github.layer));

        assert.deepEqual(tokenRuns(sandbox), [RELAY_CLONE_URL]);
        assert.deepEqual(sandbox.identities, [BOT_IDENTITY]);
        assert.equal(yield* authorOf(target.userId, agent), AGENT_AUTHOR.APP_NO_PUSH);
        assert.deepEqual(repositoryMints(github.sent), [
          {
            repositories: [RELAY.name],
            permissions: { contents: "write", issues: "write", pull_requests: "write" },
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
        const sandbox = sandboxDouble();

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
        const sandbox = sandboxDouble();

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

        yield* writeAccountPreferences(yield* memberDb(declining), {
          commitAuthor: COMMIT_AUTHOR.APP,
        });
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

  it.effect(
    "agentGitHubCredential mints GitHub App read and write tokens naming every checked repository for both repo and repo-less coding agents, and only what stays checked once one is unchecked",
    () =>
      Effect.gen(function* () {
        const installation: InstallationFixture = {
          id: 41,
          login: RELAY.owner,
          repositories: [RELAY, { owner: RELAY.owner, name: "api", defaultBranch: "main" }],
        };

        const {
          agent: repoAgent,
          target: repoTarget,
          workspaceId,
        } = yield* openAgent(installation);

        const repoLessTask = yield* createTask(repoTarget.userId, {
          name: "Workspace triage",
          organizationId: workspaceId,
        });

        const repoLessStarted = yield* createAgent(repoTarget.userId, {
          taskId: repoLessTask.id,
          idempotencyKey: "start-repoless-1",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Workspace triage\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const repoLessAgent = Option.getOrThrow(repoLessStarted).agent;

        const repoLessTarget = {
          userId: repoTarget.userId,
          conversationId: repoLessAgent.conversationId,
        };

        const github = githubReaching([installation]);

        const [repoRead, repoWrite, repoLessRead, repoLessWrite] = yield* Effect.all([
          agentGitHubCredential(repoTarget, repoAgent, GIT_CREDENTIAL_ACCESS.READ),
          agentGitHubCredential(repoTarget, repoAgent, GIT_CREDENTIAL_ACCESS.WRITE),
          agentGitHubCredential(repoLessTarget, repoLessAgent, GIT_CREDENTIAL_ACCESS.READ),
          agentGitHubCredential(repoLessTarget, repoLessAgent, GIT_CREDENTIAL_ACCESS.WRITE),
          Effect.andThen(
            setAppRepositoriesChecked(
              yield* memberDb(repoTarget.userId),
              workspaceId,
              [
                {
                  id: repositoryIdOf({ owner: RELAY.owner, name: "api" }),
                  fullName: `${RELAY.owner}/api`,
                  updatedAt: new Date(0),
                },
              ],
              false,
              new Date(1),
            ),
            agentGitHubCredential(repoLessTarget, repoLessAgent, GIT_CREDENTIAL_ACCESS.READ),
          ),
        ]).pipe(Effect.provide(github.layer));

        for (const credential of [repoRead, repoWrite, repoLessRead, repoLessWrite]) {
          expect(credential?.access).toEqual({ kind: GITHUB_ACCESS.APP });
          expect(credential?.fullName).toBe(RELAY.owner);
          expect(credential === undefined ? undefined : Redacted.value(credential.token)).toBe(
            GITHUB_FIXTURE_INSTALLATION_TOKEN,
          );
        }

        const mints = github.sent
          .filter((sent) => sent.url.endsWith("/access_tokens"))
          .map((sent) => JSON.parse(sent.body));

        expect(mints).toEqual([
          { permissions: { metadata: "read" } },
          { repositories: [RELAY.name, "api"], permissions: { contents: "read" } },
          {
            repositories: [RELAY.name, "api"],
            permissions: { contents: "write", issues: "write", pull_requests: "write" },
          },
          { repositories: [RELAY.name], permissions: { contents: "read" } },
        ]);
      }),
  );

  it.effect(
    "agentGitHubCredential picks the matching installation in a multi-installation workspace and preserves member PAT handling",
    () =>
      Effect.gen(function* () {
        const first: InstallationFixture = {
          id: 51,
          login: "Acme",
          accountId: 5_100,
          repositories: [RELAY],
        };

        const second: InstallationFixture = {
          id: 52,
          login: "Beta",
          accountId: 5_200,
          repositories: [{ owner: "Beta", name: "Core", defaultBranch: "main" }],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        assert.equal(yield* connectWorkspaceGitHub(workspaceId, first), LINK_OUTCOME.LINKED);
        assert.equal(yield* connectWorkspaceGitHub(workspaceId, second), LINK_OUTCOME.LINKED);

        const task = yield* createTask(owner, {
          name: "Beta work",
          organizationId: workspaceId,
          repository: "Beta/Core",
        });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: "start-beta-1",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Beta work\n",
          prompt: null,
          repository: "Beta/Core",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const betaAgent = Option.getOrThrow(started).agent;
        const betaTarget = { userId: owner, conversationId: betaAgent.conversationId };
        const multiGithub = githubReaching([first, second]);

        const betaCredential = yield* agentGitHubCredential(
          betaTarget,
          betaAgent,
          GIT_CREDENTIAL_ACCESS.WRITE,
        ).pipe(Effect.provide(multiGithub.layer));

        expect(betaCredential?.fullName).toBe("Beta");
        expect(
          multiGithub.sent.some((sent) => sent.url.endsWith("/installations/52/access_tokens")),
        ).toBe(true);

        const everyOwner = yield* agentGitHubCredentials(
          betaAgent,
          agentGitHubCredential(betaTarget, betaAgent),
        ).pipe(Effect.provide(multiGithub.layer));

        expect(everyOwner.map((each) => each.fullName)).toEqual(["Beta", "Acme"]);

        const patOwner = yield* openTokenMember();
        const patWorkspace = yield* openWorkspace(patOwner);

        const patTask = yield* createTask(patOwner, {
          name: "PAT work",
          organizationId: patWorkspace,
          repository: RELAY_FULL_NAME,
        });

        const patStarted = yield* createAgent(patOwner, {
          taskId: patTask.id,
          idempotencyKey: "start-pat-1",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# PAT work\n",
          prompt: null,
          repository: RELAY_FULL_NAME,
          githubAccess: GITHUB_ACCESS.TOKEN,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const patAgent = Option.getOrThrow(patStarted).agent;
        const patTarget = { userId: patOwner, conversationId: patAgent.conversationId };

        const patGithub = githubReaching([], GITHUB_APP_WITH_TOKENS, {}, (sent) => {
          if (new URL(sent.url).pathname === `/repos/${RELAY_FULL_NAME}`) {
            return Response.json({
              id: 12_345,
              name: RELAY.name,
              full_name: RELAY_FULL_NAME,
              owner: { login: RELAY.owner, type: "Organization" },
              private: true,
              default_branch: RELAY.defaultBranch,
              updated_at: "2026-10-01T00:00:00Z",
              pushed_at: "2026-10-01T00:00:00Z",
              html_url: `https://github.com/${RELAY_FULL_NAME}`,
              permissions: { admin: false, push: true, pull: true },
            });
          }

          return undefined;
        });

        const patCredential = yield* agentGitHubCredential(
          patTarget,
          patAgent,
          GIT_CREDENTIAL_ACCESS.WRITE,
        ).pipe(Effect.provide(patGithub.layer));

        expect(patCredential?.access.kind).toBe(GITHUB_ACCESS.TOKEN);
        expect(patCredential?.fullName).toBe(RELAY_FULL_NAME);
        expect(patCredential === undefined ? undefined : Redacted.value(patCredential.token)).toBe(
          GITHUB_FIXTURE_MEMBER.TOKEN,
        );
      }),
  );

  it.effect(
    "an agent in no repository reaches a repository its workspace holds on a member's token through the git proxy alone, and never one the workspace does not hold",
    () =>
      Effect.gen(function* () {
        const owner = yield* openTokenMember();
        const workspaceId = yield* openWorkspace(owner);

        yield* registerRepositories(RELAY_FULL_NAME);
        yield* addWorkspaceTokenRepositories(
          yield* memberDb(owner),
          workspaceId,
          [RELAY_FULL_NAME],
          new Date(0),
        );

        const task = yield* createTask(owner, { name: "Any work", organizationId: workspaceId });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: "start-repoless-1",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Any work\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);
        const target = { userId: owner, conversationId: agent.conversationId };

        const github = githubReaching([], GITHUB_APP_WITH_TOKENS, {}, (sent) => {
          const named = /^\/repos\/([^/]+)\/([^/]+)$/u.exec(new URL(sent.url).pathname);

          return named === null
            ? undefined
            : Response.json(
                memberRepositoryJson({ owner: named[1] ?? "", name: named[2] ?? "" }, true),
              );
        });

        const held = yield* Effect.all({
          proxied: proxiedGitHubCredential(target, agent, RELAY_FULL_NAME),
          intoTheBox: agentGitHubCredential(
            target,
            agent,
            GIT_CREDENTIAL_ACCESS.READ,
            RELAY_FULL_NAME,
          ),
          outside: proxiedGitHubCredential(target, agent, "Outside/Secret"),
          identity: workspaceIdentity(target, agent),
        }).pipe(Effect.provide(github.layer));

        expect({
          proxied: held.proxied && Redacted.value(held.proxied.token),
          intoTheBox: held.intoTheBox,
          outside: held.outside,
          commitsAsSomeone: held.identity !== undefined,
        }).toEqual({
          proxied: GITHUB_FIXTURE_MEMBER.TOKEN,
          intoTheBox: undefined,
          outside: undefined,
          commitsAsSomeone: true,
        });
      }),
  );
});

it.effect("a refused working folder says what the machine answered", () =>
  Effect.gen(function* () {
    const denied = "mkdir: cannot create directory '/workspace/repository': Permission denied";

    const machine = { run: () => Promise.resolve({ exitCode: 1, stdout: "", stderr: denied }) };

    const refused = yield* Effect.flip(openWorkingFolder(machine, "/workspace/repository"));

    assert.ok(refused.reason.includes(denied));
  }),
);
