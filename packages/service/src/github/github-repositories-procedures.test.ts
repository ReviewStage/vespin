import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { installSkill } from "@repo/database/models/installed-skill-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { user } from "@repo/database/schemas/auth";
import {
  getTestDB,
  joinWorkspace,
  openInstallationWorkspace,
  openWorkspace,
} from "@repo/database/testing";
import {
  accountBearer,
  GITHUB_REPOSITORIES_QUERY,
  githubRepositoriesAnswerSchema,
  HOSTED_SERVICE_PATH,
  HostedTaskClient,
} from "@repo/features";
import {
  GITHUB_ACCESS,
  workspaceTokenRepositoriesAnswerSchema,
} from "@repo/features/github-repositories-wire";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { TASK_FILE_REFUSAL, TASK_TREE_ENTRY } from "@repo/features/task-wire";
import { EXCESS_KEYS, unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { recordingHttpClient } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  type InstallationFixture,
  memberRepositoryJson,
  openGithubUser,
  openTokenMember,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import type { GitHubApp } from "./github-app.js";
import { githubProcedures } from "./github-procedures.js";
import { type PullRequestLinks, pullRequestLinksLayer } from "./pull-request-links.js";

/**
 * The repositories route over the real `GitHubApp`, a GitHub the test
 * scripts, and the account and workspace rows on a real dialect: the bearer
 * names the account, the workspace named (or the account's personal one) is
 * whose installation is listed, with where to install the App, and a
 * workspace the account is not in is refused by name.
 *
 * Synthetic accounts, bearers, tokens, and repositories throughout.
 */

const ORIGIN = "https://app.test";

/** An installation of the App granting what it asks today: issues write beside the rest. */
const GRANTING_ISSUES = {
  contents: "write",
  metadata: "read",
  pull_requests: "write",
  issues: "write",
} as const;

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

/** The route over the test's own database and the GitHub given: one request in, its response out. */
const routeOver = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  logger: Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    // The handler runs on oRPC's own fiber, so it is handed the test's clock: the account rows hang off it.
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      github.layer,
      pullRequestLinksLayer,
      logger,
    );

    const handled = yield* Effect.context<GitHubApp | PullRequestLinks>().pipe(
      Effect.provide(services),
    );

    const handle = hostedFetchAsClient({
      github: githubProcedures({
        resolveUserId: (incoming) =>
          Effect.succeed(
            Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
          ),
        resolveSessionUserId: () => Effect.succeed(Option.none()),
        unlinkGitHub: () => Effect.void,
      }),
    });

    // SAFETY: the repositories procedures yield the database, the GitHub App, its HTTP client, and the kept links alone, which is all a test provides of the web runtime's services.
    const webServices = handled as Context.Context<WebServices>;

    return (request: Request) => handle(request, webServices);
  });

/** One request answered on a route already standing. */
const answerOn = (route: (request: Request) => Promise<Response>, request: Request) =>
  Effect.gen(function* () {
    const response = yield* Effect.promise(() => route(request));
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

/** The route over the test's own database and the GitHub given, answering one request. */
const answer = (bearers: ReadonlyMap<string, string>, github: FakeGitHub, request: Request) =>
  Effect.flatMap(routeOver(bearers, github), (route) => answerOn(route, request));

/** The owner signed in with GitHub through the App, which reaches nothing on its own; the other signed in with Google alone. */
const openAccounts = (github: FakeGitHub) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const owner = yield* openGithubUser();
    const other = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: other, name: "Test User", email: `${other}@app.test` });

    const bearers = new Map([
      [`Bearer ${owner}`, owner],
      [`Bearer ${other}`, other],
    ]);

    const ask = (userId: string | undefined, method = "GET", workspaceIds: string[] = []) => {
      const url = new URL(HOSTED_SERVICE_PATH.GITHUB_REPOSITORIES, ORIGIN);

      for (const id of workspaceIds) url.searchParams.append("workspaceId", id);

      return answer(
        bearers,
        github,
        new Request(url, {
          method,
          headers: userId === undefined ? {} : { authorization: `Bearer ${userId}` },
        }),
      );
    };

    /** A read of one repository at the path given (its tree or its skills), with the queries given in order. */
    const read = (
      userId: string,
      path: string,
      query: readonly (readonly [name: string, value: string])[],
    ) => {
      const url = new URL(path, ORIGIN);

      for (const [name, value] of query) url.searchParams.append(name, value);

      return answer(
        bearers,
        github,
        new Request(url, { headers: { authorization: `Bearer ${userId}` } }),
      );
    };

    return { owner, other, bearers, ask, read };
  });

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

/** The `SKILL.md` of each skill `acme/relay` keeps in `.agents/skills`: `release`, and `review`, which the model alone loads. */
const RELAY_SKILL_FILES = new Map([
  ["release", "---\nname: release\ndescription: Cut a release.\n---\n# Release\n"],
  [
    "review",
    "---\nname: review\ndescription: Review a change.\nuser-invocable: false\n---\n# Review\n",
  ],
]);

/** `acme/relay`'s skills folder and each skill's `SKILL.md` as GitHub answers them; nothing for any other read. */
function releaseSkillRead(sent: { readonly url: string }): Response | undefined {
  const path = new URL(sent.url).pathname;

  if (path === "/repos/acme/relay/git/trees/main%3A.agents%2Fskills") {
    return Response.json({
      tree: [...RELAY_SKILL_FILES.keys()].map((name) => ({ path: name, type: "tree" })),
      truncated: false,
    });
  }

  const file = /^\/repos\/acme\/relay\/contents\/\.agents%2Fskills%2F([a-z-]+)%2FSKILL\.md$/u.exec(
    path,
  );

  const text = file === null ? undefined : RELAY_SKILL_FILES.get(file[1] ?? "");

  if (text === undefined) return undefined;

  return Response.json({
    type: "file",
    size: text.length,
    encoding: "base64",
    content: Buffer.from(text).toString("base64"),
  });
}

/** One repository's read answered, as the wire declares it, failing the test where it is not one. */
function readOf<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  answered: Answer,
): S["Type"] {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's answer: ${read.failure.refusal}`);

  return read.success;
}

/** The answer read as the wire declares it, failing the test where it is not one. */
function listed(answered: Answer) {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(githubRepositoriesAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's answer: ${read.failure.refusal}`);

  return read.success;
}

it.layer(getTestDB())("the repositories route", (it) => {
  it.effect("no bearer and a wrong method are refused before GitHub is asked", () =>
    Effect.gen(function* () {
      const github = githubReaching([]);
      const { owner, ask } = yield* openAccounts(github);

      assert.deepEqual(
        yield* ask(undefined),
        refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
      );
      assert.deepEqual(
        yield* ask(owner, "POST"),
        refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
      );
      assert.equal(github.sent.length, 0);
    }),
  );

  it.effect(
    "a desktop from before installed skills, which asks for none, is answered the repository's skills alone in the shape it reads, whatever the member installed",
    () =>
      Effect.gen(function* () {
        const github = githubReaching(
          [{ id: 7661, login: "acme", repositories: [{ owner: "acme", name: "relay" }] }],
          undefined,
          {},
          releaseSkillRead,
        );

        const { owner, read } = yield* openAccounts(github);

        const workspace = yield* openInstallationWorkspace(owner, {
          installationId: 7661,
          accountId: 9661,
          accountLogin: "acme",
        });

        yield* installSkill(owner, {
          owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
          name: "pr-style",
          description: "Installed pr-style.",
          userInvocable: true,
          source: { type: INSTALLED_SKILL_SOURCE.TEXT },
          files: [
            {
              path: "SKILL.md",
              bytes: new TextEncoder().encode(
                "---\nname: pr-style\ndescription: Installed pr-style.\n---\n# PR style\n",
              ),
            },
          ],
        });

        // The answer as a desktop through 0.19.0 declares it: a repository, a branch, and each skill's file.
        const olderSkillsAnswer = Schema.Union([
          Schema.Struct({
            skills: Schema.Struct({
              repository: Schema.String,
              branch: Schema.String,
              skills: Schema.Array(
                Schema.Struct({
                  name: Schema.String,
                  description: Schema.String,
                  path: Schema.String,
                }),
              ),
            }),
          }),
          Schema.Struct({ refusal: Schema.String }),
        ]);

        const withRepository = yield* read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_SKILLS, [
          [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, workspace],
          [GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay"],
        ]);

        const withNone = yield* read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_SKILLS, [
          [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, workspace],
        ]);

        // Note that a desktop drops a key a newer service added, as every wire read of an answer does.
        const asOlder = (answered: Answer) => {
          assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

          const decoded = readEither(olderSkillsAnswer, { excess: EXCESS_KEYS.DROP })(
            unparsedWire(answered.body),
          );

          if (Result.isFailure(decoded)) return assert.fail(decoded.failure.refusal);

          return decoded.success;
        };

        assert.deepEqual(asOlder(withRepository), {
          skills: {
            repository: "acme/relay",
            branch: "main",
            skills: [
              {
                name: "release",
                description: "Cut a release.",
                path: ".agents/skills/release/SKILL.md",
              },
            ],
          },
        });
        assert.deepEqual(asOlder(withNone), {
          refusal: TASK_FILE_REFUSAL.NO_REPOSITORY,
        });
      }),
  );

  it.effect(
    "a repository's read in a workspace the account is not in is not found, and a tree's naming no repository is invalid, before GitHub is asked",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([
          { id: 7701, login: "acme", repositories: [{ owner: "acme", name: "relay" }] },
        ]);

        const { owner, other, read } = yield* openAccounts(github);

        const theirs = yield* openInstallationWorkspace(other, {
          installationId: 7701,
          accountId: 9701,
          accountLogin: "acme",
        });

        const mine = yield* openWorkspace(owner);

        for (const path of [
          HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_FILE,
          HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_TREE,
          HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_SKILLS,
        ]) {
          assert.deepEqual(
            yield* read(owner, path, [
              [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, theirs],
              [GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay"],
              ["path", "README.md"],
              ["first", "1"],
              ["last", "1"],
            ]),
            refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
            path,
          );
        }

        assert.deepEqual(
          yield* read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_TREE, [
            [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, mine],
          ]),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(
          yield* read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_SKILLS, [
            [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, theirs],
          ]),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.equal(github.sent.length, 0);
      }),
  );

  it.effect(
    "a pull request's read in a workspace the account is not in is not found, and one naming no number, or one that is not a pull request's, is invalid, before GitHub is asked",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([
          { id: 7803, login: "acme", repositories: [{ owner: "acme", name: "relay" }] },
        ]);

        const { owner, other, read } = yield* openAccounts(github);

        const theirs = yield* openInstallationWorkspace(owner, {
          installationId: 7803,
          accountId: 9803,
          accountLogin: "acme",
        });

        const place = [
          [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, theirs],
          [GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay"],
        ] as const;

        const numbered = (...numbers: string[]) =>
          read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_PULL_REQUEST, [
            ...place,
            ...numbers.map((number) => [GITHUB_REPOSITORIES_QUERY.NUMBER, number] as const),
          ]);

        const stranger = yield* read(other, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_PULL_REQUEST, [
          ...place,
          [GITHUB_REPOSITORIES_QUERY.NUMBER, "42"],
        ]);

        const unnumbered = [
          yield* numbered(),
          yield* numbered("0"),
          yield* numbered("4.2"),
          yield* numbered("forty-two"),
          yield* numbered("42", "43"),
        ];

        assert.deepEqual(
          stranger,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );

        for (const answered of unnumbered) {
          assert.deepEqual(
            answered,
            refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
          );
        }

        assert.equal(github.sent.length, 0);
      }),
  );

  it.effect(
    "an issue's read in a workspace the account is not in is not found, and one naming no number is invalid, before GitHub is asked",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([
          {
            id: 7814,
            login: "acme",
            repositories: [{ owner: "acme", name: "relay" }],
            permissions: GRANTING_ISSUES,
          },
        ]);

        const { owner, other, read } = yield* openAccounts(github);

        const theirs = yield* openInstallationWorkspace(owner, {
          installationId: 7814,
          accountId: 9814,
          accountLogin: "acme",
        });

        const place = [
          [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, theirs],
          [GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay"],
        ] as const;

        const stranger = yield* read(other, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_ISSUE, [
          ...place,
          [GITHUB_REPOSITORIES_QUERY.NUMBER, "7"],
        ]);

        const unnumbered = yield* read(owner, HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_ISSUE, [
          ...place,
          [GITHUB_REPOSITORIES_QUERY.NUMBER, "0"],
        ]);

        assert.deepEqual(
          stranger,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          unnumbered,
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(github.sent.length, 0);
      }),
  );

  it.effect(
    "a workspace the account is not in is not found, and two named are invalid, before GitHub is asked",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([
          { id: 7301, login: "acme", repositories: [{ owner: "acme", name: "relay" }] },
        ]);

        const { owner, other, ask } = yield* openAccounts(github);

        const theirs = yield* openInstallationWorkspace(other, {
          installationId: 7301,
          accountId: 9301,
          accountLogin: "acme",
        });

        const mine = yield* openWorkspace(owner);

        assert.deepEqual(
          [yield* ask(owner, "GET", [theirs]), yield* ask(owner, "GET", ["nowhere"])],
          [
            refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
            refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
          ],
        );
        assert.deepEqual(
          yield* ask(owner, "GET", [mine, mine]),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(github.sent.length, 0);
      }),
  );
  it.effect(
    "an unsigned caller is refused as unauthenticated before its query is read, and a refusal is the old group's bytes",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([]);
        const { other, bearers } = yield* openAccounts(github);
        const route = yield* routeOver(bearers, github);

        const bytes = (url: string, headers: Record<string, string> = {}) =>
          Effect.promise(async () => {
            const response = await route(new Request(new URL(url, ORIGIN), { headers }));

            return {
              status: response.status,
              contentType: response.headers.get("content-type"),
              cacheControl: response.headers.get("cache-control"),
              text: await response.text(),
            };
          });

        const malformed = `${HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_TREE}?workspaceId=a&workspaceId=b&recursive=yes`;

        assert.deepEqual(yield* bytes(malformed), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          contentType: "application/json",
          cacheControl: null,
          text: '{"error":"invalid-token"}',
        });
        assert.deepEqual(yield* bytes(malformed, { authorization: `Bearer ${other}` }), {
          status: HOSTED_HTTP_STATUS.BAD_REQUEST,
          contentType: "application/json",
          cacheControl: null,
          text: '{"error":"invalid-request"}',
        });
        assert.deepEqual(
          yield* bytes(
            `${HOSTED_SERVICE_PATH.GITHUB_REPOSITORY_SKILLS}?workspaceId=elsewhere&repository=acme%2Frelay`,
            { authorization: `Bearer ${other}` },
          ),
          {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            contentType: "application/json",
            cacheControl: null,
            text: '{"error":"not-found"}',
          },
        );
        assert.equal(github.sent.length, 0);
      }),
  );

  it.effect(
    "the desktop's client reads through the route with no task: the listing, a folder, a file, a repository out of reach as unreachable, and nothing from a workspace it is not in",
    () =>
      Effect.gen(function* () {
        const head = "c".repeat(40);

        const github = githubReaching(
          [{ id: 7901, login: "acme", repositories: [{ owner: "acme", name: "relay" }] }],
          undefined,
          {},
          (sent) => {
            const path = new URL(sent.url).pathname;

            if (path === "/repos/acme/relay/git/trees/main%3Asrc") {
              return Response.json({
                tree: [{ path: "invite.ts", type: "blob" }],
                truncated: false,
              });
            }

            if (path === "/repos/acme/relay/git/ref/heads%2Fmain") {
              return Response.json({ object: { type: "commit", sha: head } });
            }

            if (path !== "/repos/acme/relay/contents/src%2Finvite.ts") return undefined;
            const text = "export const seats = 3;\nexport const sent = 0;";

            return Response.json({
              type: "file",
              size: text.length,
              encoding: "base64",
              content: Buffer.from(text).toString("base64"),
            });
          },
        );

        const { owner, other, bearers } = yield* openAccounts(github);

        const workspace = yield* openInstallationWorkspace(owner, {
          installationId: 7901,
          accountId: 9901,
          accountLogin: "acme",
        });

        const route = yield* routeOver(bearers, github);
        const service = recordingHttpClient((sent) => route(new Request(sent.url, sent.init)));

        const desktopOf = (userId: string) =>
          new HostedTaskClient({
            serviceBaseUrl: ORIGIN,
            credential: accountBearer({
              readAccessToken: () => Effect.succeed(userId),
              refreshAccount: () => Effect.void,
              readAccountKey: () => Effect.succeed(userId),
            }),
          });

        const desktop = desktopOf(owner);

        const asked = <A, E>(effect: Effect.Effect<A, E, HttpClient.HttpClient>) =>
          Effect.provide(effect, service.layer);

        const repositories = yield* asked(desktop.repositories(workspace));

        const folder = yield* asked(
          desktop.readRepositoryTree(
            { workspaceId: workspace, repository: "acme/relay" },
            { path: "src" },
          ),
        );

        const window = { path: "src/invite.ts", firstLine: 2, lastLine: 2 };

        const file = yield* asked(
          desktop.readRepositoryFile({ workspaceId: workspace, repository: "acme/relay" }, window),
        );

        const unreached = yield* asked(
          desktop.readRepositoryTree(
            { workspaceId: workspace, repository: "acme/ledger" },
            { path: "" },
          ),
        );

        const stranger = yield* asked(
          desktopOf(other).readRepositorySkills({
            workspaceId: workspace,
            repository: "acme/relay",
          }),
        );

        const strangerFile = yield* asked(
          desktopOf(other).readRepositoryFile(
            { workspaceId: workspace, repository: "acme/relay" },
            window,
          ),
        );

        assert.deepEqual(
          repositories.ok
            ? repositories.answer.repositories.map((listed) => listed.fullName)
            : repositories,
          ["acme/relay"],
        );
        assert.deepEqual(folder, {
          folder: {
            path: "src",
            repository: "acme/relay",
            branch: "main",
            entries: [{ name: "invite.ts", kind: TASK_TREE_ENTRY.FILE }],
            truncated: false,
          },
        });
        assert.deepEqual(file, {
          file: {
            path: "src/invite.ts",
            repository: "acme/relay",
            branch: "main",
            commit: head,
            firstLine: 2,
            lineCount: 2,
            lines: ["export const sent = 0;"],
          },
        });
        assert.deepEqual(unreached, { refusal: TASK_FILE_REFUSAL.NOT_REACHABLE });
        assert.equal(stranger, undefined);
        assert.equal(strangerFile, undefined);
        assert.deepEqual(
          service.requests.map((sent) => `${sent.method} ${sent.pathname}${sent.search}`),
          [
            `GET /api/github/repositories?workspaceId=${workspace}`,
            `GET /api/github/repositories/tree?workspaceId=${workspace}&repository=acme%2Frelay&path=src`,
            `GET /api/github/repositories/file?workspaceId=${workspace}&repository=acme%2Frelay&path=src%2Finvite.ts&first=2&last=2`,
            `GET /api/github/repositories/tree?workspaceId=${workspace}&repository=acme%2Fledger`,
            `GET /api/github/repositories/skills?workspaceId=${workspace}&repository=acme%2Frelay&installed=1`,
            `GET /api/github/repositories/file?workspaceId=${workspace}&repository=acme%2Frelay&path=src%2Finvite.ts&first=2&last=2`,
          ],
        );
      }),
  );
});

/** `octo-member`'s repositories as the member's own token reads them: `side` it may push to, `fork` it may not. */
const MEMBER_REPOSITORY = /^\/repos\/octo-member\/(side|fork)$/u;

/** A GitHub where the workspace's App is on `acme` alone, plus any installation given, and the member's token reads `octo-member`'s two repositories. */
const tokenGitHub = (installationId: number, also: readonly InstallationFixture[] = []) =>
  githubReaching(
    [
      { id: installationId, login: "acme", repositories: [{ owner: "acme", name: "relay" }] },
      ...also,
    ],
    GITHUB_APP_WITH_TOKENS,
    {},
    (sent) => {
      if (sent.headers.get("authorization") !== `Bearer ${GITHUB_FIXTURE_MEMBER.TOKEN}`) {
        return undefined;
      }

      const { pathname } = new URL(sent.url);

      if (pathname === "/user/repos") {
        return Response.json([
          memberRepositoryJson({ owner: "octo-member", name: "side" }, true),
          memberRepositoryJson({ owner: "octo-member", name: "fork" }, false),
        ]);
      }

      const named = MEMBER_REPOSITORY.exec(pathname)?.[1];

      if (named === undefined) return undefined;

      return Response.json(
        memberRepositoryJson({ owner: "octo-member", name: named }, named === "side"),
      );
    },
  );

/** The owner's `acme` workspace, with the member who saved a token and the Google-only account both members of it. */
const openTokenWorkspace = (github: FakeGitHub, installationId: number) =>
  Effect.gen(function* () {
    const accounts = yield* openAccounts(github);
    const member = yield* openTokenMember();
    accounts.bearers.set(`Bearer ${member}`, member);

    const workspace = yield* openInstallationWorkspace(accounts.owner, {
      installationId,
      accountId: installationId + 2000,
      accountLogin: "acme",
    });

    yield* joinWorkspace(workspace, member);
    yield* joinWorkspace(workspace, accounts.other);

    return { ...accounts, member, workspace };
  });

/** The token repositories route asked as the account given: a read, or an add or removal. */
const askTokenRepositories = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  userId: string,
  workspaceId: string,
  change?: { readonly repository: string; readonly added: boolean },
) => {
  const url = new URL(HOSTED_SERVICE_PATH.GITHUB_TOKEN_REPOSITORIES, ORIGIN);

  if (change === undefined) url.searchParams.set("workspaceId", workspaceId);

  return answer(
    bearers,
    github,
    new Request(url, {
      method: change === undefined ? "GET" : "PUT",
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      ...(change === undefined ? undefined : { body: JSON.stringify({ workspaceId, ...change }) }),
    }),
  );
};

it.layer(getTestDB())("the token repositories route", (it) => {
  it.effect(
    "a member adds a repository their own token may push to, every member lists it, and the picker offers it marked the token's to that member but not to a member with no token; one the token cannot push to is refused",
    () =>
      Effect.gen(function* () {
        const github = tokenGitHub(7301);
        const { bearers, member, other, workspace } = yield* openTokenWorkspace(github, 7301);

        const ask = (userId: string, change?: { repository: string; added: boolean }) =>
          askTokenRepositories(bearers, github, userId, workspace, change);

        const added = readOf(
          workspaceTokenRepositoriesAnswerSchema,
          yield* ask(member, { repository: "octo-member/side", added: true }),
        );

        const refused = yield* ask(member, { repository: "octo-member/fork", added: true });
        const seenByOther = readOf(workspaceTokenRepositoriesAnswerSchema, yield* ask(other));

        const pickerOf = (userId: string) =>
          answer(
            bearers,
            github,
            new Request(
              new URL(
                `${HOSTED_SERVICE_PATH.GITHUB_REPOSITORIES}?workspaceId=${workspace}`,
                ORIGIN,
              ),
              { headers: { authorization: `Bearer ${userId}` } },
            ),
          ).pipe(Effect.map(listed));

        const pickerOfOther = yield* pickerOf(other);
        const pickerOfMember = yield* pickerOf(member);

        assert.deepEqual(
          added.repositories.map((one) => [one.fullName, one.addedBy, one.removable]),
          [["octo-member/side", member, true]],
        );
        assert.deepEqual(refused, {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: {
            error: HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
            unreached: {
              reason: REPOSITORY_UNREACHED.TOKEN_CANNOT_PUSH,
              repository: "octo-member/fork",
            },
          },
        });
        assert.deepEqual(
          seenByOther.repositories.map((one) => [one.fullName, one.removable]),
          [["octo-member/side", false]],
        );
        assert.deepEqual(
          pickerOfOther.repositories.map((one) => [one.fullName, one.access]),
          [["acme/relay", GITHUB_ACCESS.APP]],
        );
        assert.deepEqual(
          pickerOfMember.repositories.map((one) => [one.fullName, one.access]),
          [
            ["acme/relay", GITHUB_ACCESS.APP],
            ["octo-member/side", GITHUB_ACCESS.TOKEN],
          ],
        );
      }),
  );

  it.effect(
    "only its adder or a workspace's owner or admin removes it, and once the workspace's App reaches it the list hides it and the picker offers it as the App's, its row kept",
    () =>
      Effect.gen(function* () {
        const github = tokenGitHub(7311);

        const { bearers, owner, member, other, workspace } = yield* openTokenWorkspace(
          github,
          7311,
        );

        const ask = (
          userId: string,
          change?: { repository: string; added: boolean },
          over = github,
        ) => askTokenRepositories(bearers, over, userId, workspace, change);

        const side = { repository: "octo-member/side", added: true };

        yield* ask(member, side);
        const byOther = yield* ask(other, { ...side, added: false });

        const byOwner = readOf(
          workspaceTokenRepositoriesAnswerSchema,
          yield* ask(owner, { ...side, added: false }),
        );

        yield* ask(member, side);

        const installed = {
          id: 7302,
          login: "octo-member",
          repositories: [{ owner: "octo-member", name: "side" }],
        };

        yield* connectWorkspaceGitHub(workspace, installed);
        const reaching = tokenGitHub(7311, [installed]);

        const hidden = readOf(
          workspaceTokenRepositoriesAnswerSchema,
          yield* ask(member, undefined, reaching),
        );

        const picker = listed(
          yield* answer(
            bearers,
            reaching,
            new Request(
              new URL(
                `${HOSTED_SERVICE_PATH.GITHUB_REPOSITORIES}?workspaceId=${workspace}`,
                ORIGIN,
              ),
              { headers: { authorization: `Bearer ${other}` } },
            ),
          ),
        );

        assert.deepEqual(
          byOther,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(byOwner.repositories, []);
        assert.deepEqual(hidden.repositories, []);
        assert.deepEqual(
          picker.repositories
            .filter((one) => one.fullName === "octo-member/side")
            .map((one) => one.access),
          [GITHUB_ACCESS.APP],
        );
        assert.deepEqual(
          (yield* listWorkspaceTokenRepositories(member, workspace)).map((row) => row.repository),
          ["octo-member/side"],
        );
      }),
  );
});
