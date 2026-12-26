import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { Effect, Option, Redacted, Result } from "effect";
import { expect } from "vitest";
import {
  connectWorkspaceGitHub,
  fixtureGitHubApp,
  GITHUB_APP_SETTINGS,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
  memberRepositoryJson,
  openGithubUser,
  openTokenMember,
  overNoGitHub,
  type SentToGitHub,
} from "../testing/github-app-fake.js";
import { GitHubApp } from "./github-app.js";

const { APP_ID } = GITHUB_FIXTURE;

const relayInstallation = (id: number): InstallationFixture => ({
  id,
  login: "octo-org",
  repositories: [
    { owner: "octo-org", name: "relay", defaultBranch: "trunk", updatedAt: "2026-10-02T00:00:00Z" },
    { owner: "octo-org", name: "ledger", updatedAt: "2026-10-03T00:00:00Z" },
  ],
});

function repositoryMints(sent: readonly SentToGitHub[]): readonly unknown[] {
  return sent.flatMap((one) =>
    handedRepositoryMint(one) ? [JSON.parse(one.body).permissions] : [],
  );
}

const OTHER_INSTALLATION: InstallationFixture = {
  id: 3,
  login: "octocat",
  repositories: [{ owner: "octocat", name: "dotfiles" }],
};

it.layer(getTestDB())("a workspace's repositories through its installation", (it) => {
  it.effect(
    "a read token is minted as the App for one repository of the workspace's installation, with contents read, and none for a repository outside it",
    () =>
      Effect.gen(function* () {
        const relay = relayInstallation(4);
        const fake = githubReaching([relay, OTHER_INSTALLATION]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, relay);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const minted = yield* app
          .repositoryReadToken(workspace, "Octo-Org/Relay", undefined)
          .pipe(Effect.provide(fake.layer));

        const missing = yield* app
          .repositoryReadToken(workspace, "octo-org/absent", undefined)
          .pipe(Effect.provide(fake.layer));

        const elsewhere = yield* app
          .repositoryReadToken(workspace, "octocat/dotfiles", undefined)
          .pipe(Effect.provide(fake.layer));

        assert.ok(Option.isSome(minted));
        assert.equal(minted.value.repository.fullName, "octo-org/relay");
        assert.equal(minted.value.repository.defaultBranch, "trunk");
        assert.equal(Redacted.value(minted.value.bearer.token), GITHUB_FIXTURE_INSTALLATION_TOKEN);
        assert.equal(
          String(minted.value.bearer.token).includes(GITHUB_FIXTURE_INSTALLATION_TOKEN),
          false,
        );
        assert.ok(Option.isNone(missing));
        assert.ok(Option.isNone(elsewhere));

        const mints = fake.sent.filter((sent) => handedRepositoryMint(sent));

        assert.equal(mints.length, 1);
        const [mint] = mints;
        assert.ok(mint);
        assert.equal(mint.method, "POST");
        assert.equal(mint.url, "https://api.github.com/app/installations/4/access_tokens");
        assert.deepEqual(JSON.parse(mint.body), {
          repositories: ["relay"],
          permissions: { contents: "read" },
        });
        const claims = (mint.headers.get("authorization") ?? "").split(".")[1] ?? "";
        assert.equal(JSON.parse(Buffer.from(claims, "base64url").toString()).iss, APP_ID);
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );

  it.effect(
    "a repository's token is minted on the workspace's own installation on its owner, however the owner is cased, and never on another workspace's",
    () =>
      Effect.gen(function* () {
        const organization = relayInstallation(152);

        const personal: InstallationFixture = {
          id: 154,
          login: "octocat",
          repositories: [{ owner: "octocat", name: "dotfiles" }],
        };

        const elsewhere: InstallationFixture = {
          id: 156,
          login: "third-org",
          repositories: [{ owner: "third-org", name: "secret" }],
        };

        const fake = githubReaching([organization, personal, elsewhere]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const other = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, organization);
        yield* connectWorkspaceGitHub(workspace, personal);
        yield* connectWorkspaceGitHub(other, elsewhere);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const dotfiles = yield* app
          .repositoryReadToken(workspace, "OctoCat/Dotfiles", undefined)
          .pipe(Effect.provide(fake.layer));

        const relay = yield* app
          .repositoryReadToken(workspace, "OCTO-ORG/relay", undefined)
          .pipe(Effect.provide(fake.layer));

        const secret = yield* app
          .repositoryReach(workspace, "third-org/secret", undefined)
          .pipe(Effect.provide(fake.layer));

        assert.deepEqual(
          [dotfiles, relay].map((minted) => Option.map(minted, (one) => one.repository.fullName)),
          [Option.some("octocat/dotfiles"), Option.some("octo-org/relay")],
        );
        assert.deepEqual(
          fake.sent
            .filter((sent) => handedRepositoryMint(sent))
            .map((sent) => sent.url.split("/").at(-2)),
          ["154", "152"],
        );
        assert.deepEqual(
          Result.getFailure(secret),
          Option.some({ reason: REPOSITORY_UNREACHED.OTHER_OWNER, repository: "third-org/secret" }),
        );
        assert.equal(
          fake.sent.some((sent) => sent.url.includes("/installations/156")),
          false,
          "another workspace's installation is never asked",
        );
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );

  it.effect(
    "a repository token is handed out again for the instance's next asks while it has time left, a write token too, and another workspace asking the same repository is answered by its own reach alone",
    () =>
      Effect.gen(function* () {
        const relay = relayInstallation(200);
        const fake = githubReaching([relay]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        const bare = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, relay);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const ask = <A, E, R>(read: Effect.Effect<A, E, R>) =>
          read.pipe(Effect.provide(fake.layer));

        const first = yield* ask(
          app.repositoryPullRequestToken(workspace, "octo-org/relay", undefined),
        );

        const again = yield* ask(
          app.repositoryPullRequestToken(workspace, "octo-org/relay", undefined),
        );

        const read = yield* ask(app.repositoryReadToken(workspace, "octo-org/relay", undefined));
        yield* ask(app.repositoryWriteToken(workspace, "octo-org/relay", undefined));
        yield* ask(app.repositoryWriteToken(workspace, "octo-org/relay", undefined));

        const elsewhere = yield* ask(
          app.repositoryPullRequestToken(bare, "octo-org/relay", undefined),
        );

        assert.ok(Option.isSome(first) && Option.isSome(again) && Option.isSome(read));
        assert.equal(Redacted.value(again.value.bearer.token), GITHUB_FIXTURE_INSTALLATION_TOKEN);
        assert.ok(Option.isNone(elsewhere));
        assert.deepEqual(repositoryMints(fake.sent), [
          { contents: "read", pull_requests: "read" },
          { contents: "read" },
          { contents: "write", pull_requests: "write" },
        ]);
        assert.equal(fake.sent.filter((sent) => sent.url.endsWith("/installations/200")).length, 1);
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );

  it.effect(
    "a write token asks merge queues write only of an installation that granted it, so one that has not yet accepted it, or granted it read alone, still mints a write token",
    () =>
      Effect.gen(function* () {
        const writable = { contents: "write", metadata: "read", pull_requests: "write" };

        const granted: InstallationFixture = {
          id: 210,
          login: "octo-accepted",
          permissions: { ...writable, merge_queues: "write" },
          repositories: [{ owner: "octo-accepted", name: "relay" }],
        };

        const readOnly: InstallationFixture = {
          id: 211,
          login: "octo-read",
          permissions: { ...writable, merge_queues: "read" },
          repositories: [{ owner: "octo-read", name: "relay" }],
        };

        const ungranted: InstallationFixture = {
          id: 212,
          login: "octo-pending",
          repositories: [{ owner: "octo-pending", name: "relay" }],
        };

        const fake = githubReaching([granted, readOnly, ungranted]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, granted);
        yield* connectWorkspaceGitHub(workspace, readOnly);
        yield* connectWorkspaceGitHub(workspace, ungranted);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const minted = yield* Effect.forEach(
          ["octo-accepted/relay", "octo-read/relay", "octo-pending/relay"],
          (fullName) =>
            app
              .repositoryWriteToken(workspace, fullName, undefined)
              .pipe(Effect.provide(fake.layer)),
        );

        expect(minted.map(Option.isSome)).toEqual([true, true, true]);
        expect(repositoryMints(fake.sent)).toEqual([
          { contents: "write", pull_requests: "write", merge_queues: "write" },
          { contents: "write", pull_requests: "write" },
          { contents: "write", pull_requests: "write" },
        ]);
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );

  it.effect(
    "a write token asks issues at the level its installation granted, write or read, and leaves them out where it granted none",
    () =>
      Effect.gen(function* () {
        const base = { contents: "write", metadata: "read", pull_requests: "write" };

        const writable: InstallationFixture = {
          id: 220,
          login: "octo-writes",
          permissions: { ...base, issues: "write" },
          repositories: [{ owner: "octo-writes", name: "relay" }],
        };

        const readOnly: InstallationFixture = {
          id: 221,
          login: "octo-reads",
          permissions: { ...base, issues: "read" },
          repositories: [{ owner: "octo-reads", name: "relay" }],
        };

        const ungranted: InstallationFixture = {
          id: 222,
          login: "octo-none",
          permissions: base,
          repositories: [{ owner: "octo-none", name: "relay" }],
        };

        const fake = githubReaching([writable, readOnly, ungranted]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, writable);
        yield* connectWorkspaceGitHub(workspace, readOnly);
        yield* connectWorkspaceGitHub(workspace, ungranted);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        yield* Effect.forEach(["octo-writes", "octo-reads", "octo-none"], (login) =>
          app
            .repositoryWriteToken(workspace, `${login}/relay`, undefined)
            .pipe(Effect.provide(fake.layer)),
        );

        const write = { contents: "write", pull_requests: "write" };

        expect(repositoryMints(fake.sent)).toEqual([
          { ...write, issues: "write" },
          { ...write, issues: "read" },
          write,
        ]);
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );
});

const MEMBER_REPOSITORIES = new Map([
  ["/repos/octo-member/side", { fixture: { owner: "octo-member", name: "side" }, push: true }],
  ["/repos/octo-org/relay", { fixture: { owner: "octo-org", name: "relay" }, push: true }],
  ["/repos/octo-member/fork", { fixture: { owner: "octo-member", name: "fork" }, push: false }],
]);

const SSO_AUTHORIZE_URL = "https://github.com/orgs/octo-sso/sso?authorization_request=fixture";

const MEMBER_FORBIDDEN = new Map<string, Record<string, string>>([
  ["/repos/octo-sso/vault", { "X-GitHub-SSO": `required; url=${SSO_AUTHORIZE_URL}` }],
  ["/repos/octo-locked/vault", {}],
]);

const memberToken =
  (refused: () => boolean = () => false) =>
  (sent: SentToGitHub): Response | undefined => {
    if (sent.headers.get("authorization") !== `Bearer ${GITHUB_FIXTURE_MEMBER.TOKEN}`) {
      return undefined;
    }

    if (refused()) return Response.json({ message: "Bad credentials" }, { status: 401 });
    const forbidden = MEMBER_FORBIDDEN.get(new URL(sent.url).pathname.toLowerCase());

    if (forbidden !== undefined) {
      return Response.json({ message: "Forbidden" }, { status: 403, headers: forbidden });
    }

    const known = MEMBER_REPOSITORIES.get(new URL(sent.url).pathname.toLowerCase());

    return known === undefined
      ? Response.json({ message: "Not Found" }, { status: 404 })
      : Response.json(memberRepositoryJson(known.fixture, known.push));
  };

it.layer(getTestDB())("a repository on a member's own token", (it) => {
  it.effect(
    "where no installation reaches a repository, the member's own token does where it may push, and hands back that token; one it may not push to or does not see is refused as the token's, and no member, or one who keeps no token, is answered as the installation answers",
    () =>
      Effect.gen(function* () {
        const fake = githubReaching([], GITHUB_APP_WITH_TOKENS, {}, memberToken());
        const member = yield* openTokenMember();
        const tokenless = yield* openGithubUser();
        const workspace = yield* openWorkspace(member);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const ask = <A, E, R>(read: Effect.Effect<A, E, R>) =>
          read.pipe(Effect.provide(fake.layer));

        const reason = (reach: Result.Result<unknown, { readonly reason: string }>) =>
          Result.isFailure(reach) ? reach.failure.reason : undefined;

        const reach = yield* ask(app.repositoryReach(workspace, "Octo-Member/Side", member));
        const write = yield* ask(app.repositoryWriteToken(workspace, "octo-member/side", member));
        const fork = yield* ask(app.repositoryReach(workspace, "octo-member/fork", member));
        const hidden = yield* ask(app.repositoryReach(workspace, "octo-member/hidden", member));

        const automation = yield* ask(
          app.repositoryReach(workspace, "octo-member/side", undefined),
        );

        const noToken = yield* ask(app.repositoryReach(workspace, "octo-member/side", tokenless));

        assert.deepEqual(
          Result.map(reach, (reached) => [reached.access, reached.repository.fullName]),
          Result.succeed([GITHUB_ACCESS.TOKEN, "octo-member/side"]),
        );
        assert.ok(Option.isSome(write));
        assert.equal(Redacted.value(write.value.bearer.token), GITHUB_FIXTURE_MEMBER.TOKEN);

        const { kind, githubLogin, githubUserId } =
          write.value.access.kind === GITHUB_ACCESS.TOKEN
            ? write.value.access
            : { ...write.value.access, githubLogin: undefined, githubUserId: undefined };

        assert.deepEqual(
          { kind, githubLogin, githubUserId },
          {
            kind: GITHUB_ACCESS.TOKEN,
            githubLogin: GITHUB_FIXTURE_MEMBER.LOGIN,
            githubUserId: GITHUB_FIXTURE_MEMBER.ID,
          },
        );
        assert.equal(reason(fork), REPOSITORY_UNREACHED.TOKEN_CANNOT_PUSH);
        assert.equal(reason(hidden), REPOSITORY_UNREACHED.TOKEN_NO_ACCESS);
        assert.equal(reason(automation), REPOSITORY_UNREACHED.NOT_CONNECTED);
        assert.equal(reason(noToken), REPOSITORY_UNREACHED.NOT_CONNECTED);
        const read = fake.sent.find((one) => one.url.endsWith("/repos/Octo-Member/Side"));
        assert.ok(read);
        assert.equal(read.headers.get("accept"), "application/vnd.github.v3+json");
        assert.equal(read.headers.get("x-github-api-version"), "2022-11-28");
      }).pipe(Effect.provide(overNoGitHub(GITHUB_APP_WITH_TOKENS))),
  );

  it.effect(
    "a reach kept for one member is never another's: a member whose own token does not see the repository is refused after another's token reached it",
    () =>
      Effect.gen(function* () {
        const fake = githubReaching([], GITHUB_APP_WITH_TOKENS, {}, memberToken());
        const member = yield* openTokenMember();
        const other = yield* openTokenMember({ token: "ghp_fixture_other_token" });
        const workspace = yield* openWorkspace(member);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

        const ask = <A, E, R>(read: Effect.Effect<A, E, R>) =>
          read.pipe(Effect.provide(fake.layer));

        const reached = yield* ask(app.repositoryReadToken(workspace, "octo-member/side", member));
        const theirs = yield* ask(app.repositoryReadToken(workspace, "octo-member/side", other));
        const none = yield* ask(app.repositoryReadToken(workspace, "octo-member/side", undefined));

        assert.ok(Option.isSome(reached));
        assert.ok(Option.isNone(theirs));
        assert.ok(Option.isNone(none));
      }).pipe(Effect.provide(overNoGitHub(GITHUB_APP_WITH_TOKENS))),
  );

  it.effect(
    "a workspace's repositories are listed most recently pushed first, whatever GitHub last updated",
    () =>
      Effect.gen(function* () {
        const installation: InstallationFixture = {
          id: 5,
          login: "octo-org",
          repositories: [
            {
              owner: "octo-org",
              name: "starred",
              updatedAt: "2026-10-09T00:00:00Z",
              pushedAt: "2026-09-01T00:00:00Z",
            },
            {
              owner: "octo-org",
              name: "pushed",
              updatedAt: "2026-10-02T00:00:00Z",
              pushedAt: "2026-10-08T00:00:00Z",
            },
          ],
        };

        const fake = githubReaching([installation]);
        const owner = yield* openGithubUser();
        const workspace = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspace, installation);
        const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));
        const listing = yield* app.workspaceListing(workspace).pipe(Effect.provide(fake.layer));

        assert.ok(Option.isSome(listing));
        assert.deepEqual(
          listing.value.repositories.map((one) => one.fullName),
          ["octo-org/pushed", "octo-org/starred"],
        );
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );
});
