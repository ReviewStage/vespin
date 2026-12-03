import assert from "node:assert/strict";
import { verify } from "node:crypto";
import { it } from "@effect/vitest";
import { GITHUB_ACCOUNT_TYPE } from "@repo/database/github-installation-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { noDatabase } from "@repo/database/testing/no-database";
import {
  GITHUB_ACCESS,
  GITHUB_REPOSITORY_SELECTION,
} from "@repo/features/github-repositories-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { generateCodeChallenge } from "better-auth/oauth2";
import { Effect, Layer, Option, Predicate, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, vi } from "vitest";
import { AUTH_SECRET_ENVIRONMENT, GITHUB_APP_ENVIRONMENT } from "../auth/auth-deployment.js";
import {
  connectWorkspaceGitHub,
  fakeGitHub,
  fixtureGitHubApp,
  GITHUB_APP_PUBLIC_KEY,
  GITHUB_APP_SETTINGS,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE,
  GITHUB_FIXTURE_AUTHORIZED_TOKEN,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  GITHUB_FIXTURE_MEMBER,
  GITHUB_FIXTURE_REFUSED_CODE,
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

/**
 * Our GitHub App's server client with GitHub a fake behind the
 * `HttpClient` and the rows on a real Postgres dialect. What is held here:
 * the App speaks as itself with a JWT its own key signed; an installation is
 * confirmed as the App's own or not at all; a repository outside a
 * workspace's installation is unreachable, and only one inside it admits
 * the one token the App mints, for that repository alone with contents
 * read, never on another workspace's installation or another member's
 * token; a connect's one-time code is exchanged with its
 * PKCE verifier, read for the installations it sees, and revoked; and a
 * signed-in user's token stays sealed on its row. Every failure carries a
 * kind or a status and never a token.
 *
 * Synthetic keys, secrets, and tokens throughout (`../testing/github-app-fake.ts`).
 */

const { APP_ID } = GITHUB_FIXTURE;
const NOW = Date.parse("2026-10-09T12:00:00.000Z");
const INSTALLATION_ID = 777;

function installationJson(id: number): Response {
  return Response.json({
    id,
    account: { login: "octo-org", id: 7_001, type: "Organization" },
    repository_selection: GITHUB_REPOSITORY_SELECTION.SELECTED,
    app_id: Number(APP_ID),
  });
}

/** A JWT's three parts, the signature checked against the App's public key. */
function readJwt(jwt: string) {
  const [header, payload, signature] = jwt.split(".");
  assert.ok(header && payload && signature);

  const signed = verify(
    "RSA-SHA256",
    Buffer.from(`${header}.${payload}`),
    GITHUB_APP_PUBLIC_KEY,
    Buffer.from(signature, "base64url"),
  );

  return {
    signed,
    header: JSON.parse(Buffer.from(header, "base64url").toString()),
    payload: JSON.parse(Buffer.from(payload, "base64url").toString()),
  };
}

it.effect(
  "an installation is read as the App, and only one GitHub knows as this App's is an installation",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);

      const fake = fakeGitHub((sent) =>
        sent.url.endsWith(`/app/installations/${INSTALLATION_ID}`)
          ? installationJson(INSTALLATION_ID)
          : Response.json({ message: "Not Found" }, { status: 404 }),
      );

      const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

      const found = yield* app.installation(INSTALLATION_ID).pipe(Effect.provide(fake.layer));
      const missing = yield* app.installation(INSTALLATION_ID + 1).pipe(Effect.provide(fake.layer));

      assert.deepEqual(Option.getOrUndefined(found), {
        id: INSTALLATION_ID,
        accountLogin: "octo-org",
        accountId: 7_001,
        accountType: GITHUB_ACCOUNT_TYPE.ORGANIZATION,
        repositorySelection: GITHUB_REPOSITORY_SELECTION.SELECTED,
        ciReadable: false,
        issuesReadable: false,
        issuesWritable: false,
        suspended: false,
      });
      assert.equal(Option.isNone(missing), true);
      const [read] = fake.sent;
      assert.ok(read);
      assert.equal(read.url, `https://api.github.com/app/installations/${INSTALLATION_ID}`);
      assert.equal(read.headers.get("accept"), "application/vnd.github.v3+json");
      assert.equal(read.headers.get("x-github-api-version"), "2022-11-28");
      assert.ok(read.headers.get("user-agent"));
      const bearer = read.headers.get("authorization") ?? "";
      assert.match(bearer, /^Bearer /u);
      assert.equal(readJwt(bearer.slice("Bearer ".length)).payload.iss, APP_ID);
    }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
);

const ENVIRONMENT_NAMES = [
  ...Object.values(GITHUB_APP_ENVIRONMENT),
  AUTH_SECRET_ENVIRONMENT.SESSION_SECRET,
];

beforeEach(() => {
  for (const name of ENVIRONMENT_NAMES) vi.stubEnv(name, undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The octo-org installation under the id given, since one installation connects to one workspace and the suite's tests share a database. */
const relayInstallation = (id: number): InstallationFixture => ({
  id,
  login: "octo-org",
  repositories: [
    { owner: "octo-org", name: "relay", defaultBranch: "trunk", updatedAt: "2026-10-02T00:00:00Z" },
    { owner: "octo-org", name: "ledger", updatedAt: "2026-10-03T00:00:00Z" },
  ],
});

/** The permissions of every token GitHub was asked to mint for a repository, in the order asked. */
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

        // The repository's mint is the App's own request, under its JWT, naming the one repository and contents read.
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
        assert.equal(
          readJwt((mint.headers.get("authorization") ?? "").slice("Bearer ".length)).payload.iss,
          APP_ID,
        );
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );

  it.effect("a mint GitHub refuses fails as its refusal, never a token", () =>
    Effect.gen(function* () {
      const relay = relayInstallation(6);

      const refusing = githubReaching([relay], undefined, {}, (sent) =>
        handedRepositoryMint(sent)
          ? Response.json({ message: "Resource not accessible by integration" }, { status: 403 })
          : undefined,
      );

      const owner = yield* openGithubUser();
      const workspace = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspace, relay);
      const app = yield* GitHubApp.pipe(Effect.provide(refusing.layer));

      const failure = yield* app
        .repositoryReadToken(workspace, "octo-org/relay", undefined)
        .pipe(Effect.provide(refusing.layer), Effect.flip);

      assert.ok(Predicate.isTagged(failure, "GitHubForbidden"));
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
        // The installation is read and its repositories listed once, for every mint after the first.
        assert.equal(fake.sent.filter((sent) => sent.url.endsWith("/installations/200")).length, 1);
      }).pipe(Effect.provide(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)))),
  );
});

/** A repository the member's own token reads, and whether it may push there. */
const MEMBER_REPOSITORIES = new Map([
  ["/repos/octo-member/side", { fixture: { owner: "octo-member", name: "side" }, push: true }],
  ["/repos/octo-org/relay", { fixture: { owner: "octo-org", name: "relay" }, push: true }],
  ["/repos/octo-member/fork", { fixture: { owner: "octo-member", name: "fork" }, push: false }],
]);

/** GitHub's SAML SSO page for the fixture's organization, as an `X-GitHub-SSO` header names it. */
const SSO_AUTHORIZE_URL = "https://github.com/orgs/octo-sso/sso?authorization_request=fixture";

/** The repositories GitHub answers the member's own token 403 on, with the headers of each answer. */
const MEMBER_FORBIDDEN = new Map<string, Record<string, string>>([
  ["/repos/octo-sso/vault", { "X-GitHub-SSO": `required; url=${SSO_AUTHORIZE_URL}` }],
  ["/repos/octo-locked/vault", {}],
]);

/** GitHub answering the member's own token, the fixture's, on the repositories above, and refusing it 401 where `refused` says so. */
const memberToken =
  (refused: () => boolean = () => false) =>
  (sent: SentToGitHub): Response | undefined => {
    // Note that a read on any other token is GitHub's own, which answers only what the installation was given.
    if (sent.headers.get("authorization") !== `Bearer ${GITHUB_FIXTURE_MEMBER.TOKEN}`) {
      return undefined;
    }

    if (refused()) return Response.json({ message: "Bad credentials" }, { status: 401 });
    const forbidden = MEMBER_FORBIDDEN.get(new URL(sent.url).pathname.toLowerCase());

    if (forbidden !== undefined) {
      return Response.json({ message: "Forbidden" }, { status: 403, headers: forbidden });
    }

    // GitHub folds case in a repository's path, as it does in its name.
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
});

const CALLBACK = "https://vespin.dev/api/github/installed/authorized";
const VERIFIER = "fixture-code-verifier-of-enough-length-for-pkce-0123456789abcdef";

it.effect(
  "a connect is authorized on GitHub's web flow with the verifier's S256 challenge, and its code is exchanged with that verifier, read once for its installations, and revoked where no installer keeps it",
  () =>
    Effect.gen(function* () {
      const relay = relayInstallation(8);
      const fake = githubReaching([relay]);
      const app = yield* GitHubApp.pipe(Effect.provide(fake.layer));

      const address = new URL(
        yield* app.authorizeUrl({
          redirectUri: CALLBACK,
          state: "intent-state",
          codeVerifier: VERIFIER,
        }),
      );

      const seen = yield* app
        .authorizedInstallations(
          { code: "one-time", codeVerifier: VERIFIER, redirectUri: CALLBACK },
          Option.none(),
        )
        .pipe(Effect.provide(fake.layer));

      const refused = yield* app
        .authorizedInstallations(
          { code: GITHUB_FIXTURE_REFUSED_CODE, codeVerifier: VERIFIER, redirectUri: CALLBACK },
          Option.none(),
        )
        .pipe(Effect.provide(fake.layer));

      assert.equal(
        `${address.origin}${address.pathname}`,
        "https://github.com/login/oauth/authorize",
      );
      assert.deepEqual(Object.fromEntries(address.searchParams), {
        client_id: GITHUB_FIXTURE.CLIENT_ID,
        redirect_uri: CALLBACK,
        state: "intent-state",
        code_challenge: yield* Effect.promise(() => generateCodeChallenge(VERIFIER)),
        code_challenge_method: "S256",
      });
      assert.deepEqual(
        Option.map(seen, (installations) => installations.map((one) => one.id)),
        Option.some([relayInstallation(8).id]),
      );
      assert.ok(Option.isNone(refused));
      const [exchange] = fake.sent;
      assert.ok(exchange);
      assert.equal(exchange.url, "https://github.com/login/oauth/access_token");
      const asked: Readonly<Record<string, string>> = JSON.parse(exchange.body);
      assert.equal(asked.code, "one-time");
      assert.equal(asked.code_verifier, VERIFIER);
      assert.equal(asked.redirect_uri, CALLBACK);
      const read = fake.sent.find((sent) => sent.url.includes("/user/installations"));
      assert.equal(read?.headers.get("authorization"), `Bearer ${GITHUB_FIXTURE_AUTHORIZED_TOKEN}`);
      const revoked = fake.sent.filter((sent) => sent.method === "DELETE");
      assert.equal(revoked.length, 1);
      assert.equal(
        revoked[0]?.url,
        `https://api.github.com/applications/${GITHUB_FIXTURE.CLIENT_ID}/token`,
      );
      assert.deepEqual(JSON.parse(revoked[0]?.body ?? ""), {
        access_token: GITHUB_FIXTURE_AUTHORIZED_TOKEN,
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS)), noDatabase),
      ),
    ),
);
