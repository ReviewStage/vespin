import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { GITHUB_ACCOUNT_TYPE } from "@repo/database/github-installation-vocabulary";
import {
  addWorkspaceTokenRepositories,
  listWorkspaceTokenRepositories,
} from "@repo/database/models/workspace-token-repository-store";
import { user } from "@repo/database/schemas/auth";
import { workspaceUncheckedAppRepository } from "@repo/database/schemas/workspace-unchecked-app-repository";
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
  type GitHubRepository,
  workspaceTokenRepositoriesAnswerSchema,
} from "@repo/features/github-repositories-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { TASK_FILE_REFUSAL, TASK_TREE_ENTRY } from "@repo/features/task-wire";
import type { WorkspaceAppRepositoriesRequest } from "@repo/features/workspace-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { recordingHttpClient } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option, Result, type Schema } from "effect";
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
import { GitHubApp } from "./github-app.js";
import { linkInstallation } from "./github-installations.js";
import { githubProcedures } from "./github-procedures.js";
import { type PullRequestLinks, pullRequestLinksLayer } from "./pull-request-links.js";

const ORIGIN = "https://app.test";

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

const routeOver = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  logger: Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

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

const answerOn = (route: (request: Request) => Promise<Response>, request: Request) =>
  Effect.gen(function* () {
    const response = yield* Effect.promise(() => route(request));
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

const answer = (bearers: ReadonlyMap<string, string>, github: FakeGitHub, request: Request) =>
  Effect.flatMap(routeOver(bearers, github), (route) => answerOn(route, request));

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

function readOf<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  answered: Answer,
): S["Type"] {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's answer: ${read.failure.refusal}`);

  return read.success;
}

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
    "the desktop's client reads through the route with no task: the listing, a folder, a file, a repository out of reach as unreachable, one with no commits as an empty folder, and nothing from a workspace it is not in",
    () =>
      Effect.gen(function* () {
        const head = "c".repeat(40);

        const github = githubReaching(
          [
            {
              id: 7901,
              login: "acme",
              repositories: [
                { owner: "acme", name: "relay" },
                { owner: "acme", name: "unborn" },
              ],
            },
          ],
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

            if (path === "/repos/acme/unborn/git/trees/main%3A") {
              return Response.json({ message: "Git Repository is empty." }, { status: 409 });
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

        const unborn = yield* asked(
          desktop.readRepositoryTree(
            { workspaceId: workspace, repository: "acme/unborn" },
            { path: "", recursive: true },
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
          ["acme/relay", "acme/unborn"],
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
        assert.deepEqual(unborn, {
          folder: {
            path: "",
            repository: "acme/unborn",
            branch: "main",
            entries: [],
            truncated: false,
          },
        });
        assert.equal(stranger, undefined);
        assert.equal(strangerFile, undefined);
        assert.deepEqual(
          service.requests.map((sent) => `${sent.method} ${sent.pathname}${sent.search}`),
          [
            `GET /api/github/repositories?workspaceId=${workspace}`,
            `GET /api/github/repositories/tree?workspaceId=${workspace}&repository=acme%2Frelay&path=src`,
            `GET /api/github/repositories/file?workspaceId=${workspace}&repository=acme%2Frelay&path=src%2Finvite.ts&first=2&last=2`,
            `GET /api/github/repositories/tree?workspaceId=${workspace}&repository=acme%2Fledger`,
            `GET /api/github/repositories/tree?workspaceId=${workspace}&repository=acme%2Funborn&recursive=1`,
            `GET /api/github/repositories/skills?workspaceId=${workspace}&repository=acme%2Frelay&installed=1`,
            `GET /api/github/repositories/file?workspaceId=${workspace}&repository=acme%2Frelay&path=src%2Finvite.ts&first=2&last=2`,
          ],
        );
      }),
  );
});

const MEMBER_REPOSITORY = /^\/repos\/octo-member\/(side|fork)$/u;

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

      const { origin, pathname, searchParams } = new URL(sent.url);

      if (pathname === "/user/repos") {
        const page = Number(searchParams.get("page") ?? 1);

        return Response.json(
          page === 1
            ? [
                memberRepositoryJson({ owner: "octo-member", name: "side" }, true),
                memberRepositoryJson({ owner: "octo-member", name: "fork" }, false),
              ]
            : [memberRepositoryJson({ owner: "octo-member", name: `page-${page}` }, true)],
          { headers: { link: `<${origin}${pathname}?page=${page + 1}>; rel="next"` } },
        );
      }

      const named = MEMBER_REPOSITORY.exec(pathname)?.[1];

      if (named === undefined) return undefined;

      return Response.json(
        memberRepositoryJson({ owner: "octo-member", name: named }, named === "side"),
      );
    },
  );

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
    "a member adds a repository their own token may push to, every member lists it, and the picker offers it marked the token's, beside those on the token's first five pages, to that member but not to a member with no token; one the token cannot push to is refused",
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
        assert.deepEqual((pickerOfMember.addable ?? []).map((one) => one.fullName).toSorted(), [
          "octo-member/page-2",
          "octo-member/page-3",
          "octo-member/page-4",
          "octo-member/page-5",
        ]);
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
          (yield* listWorkspaceTokenRepositories(yield* memberDb(member), workspace)).map(
            (row) => row.repository,
          ),
          ["octo-member/side"],
        );
      }),
  );

  it.effect(
    "several names in one change add each the member's own token may push to and skip the rest, a plain member may not remove another's, and its adder removes them",
    () =>
      Effect.gen(function* () {
        const github = tokenGitHub(7341);
        const { bearers, member, other, workspace } = yield* openTokenWorkspace(github, 7341);

        const ask = (userId: string, added: boolean) =>
          answer(
            bearers,
            github,
            new Request(new URL(HOSTED_SERVICE_PATH.GITHUB_TOKEN_REPOSITORIES_SET, ORIGIN), {
              method: "PUT",
              headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
              body: JSON.stringify({
                workspaceId: workspace,
                repositories: ["Octo-Member/side", "octo-member/fork", "acme/relay"],
                added,
              }),
            }),
          );

        const names = (answered: Answer) =>
          readOf(workspaceTokenRepositoriesAnswerSchema, answered).repositories.map((one) => [
            one.fullName,
            one.addedBy,
          ]);

        assert.deepEqual(names(yield* ask(member, true)), [["octo-member/side", member]]);
        assert.deepEqual(
          yield* ask(other, false),
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(names(yield* ask(member, false)), []);
      }),
  );

  it.effect("one change adds a repository and removes another", () =>
    Effect.gen(function* () {
      const github = tokenGitHub(7343);
      const { bearers, member, workspace } = yield* openTokenWorkspace(github, 7343);
      yield* addWorkspaceTokenRepositories(
        yield* memberDb(member),
        workspace,
        ["octo-member/kept"],
        new Date(1),
      );

      const answered = yield* answer(
        bearers,
        github,
        new Request(new URL(HOSTED_SERVICE_PATH.GITHUB_TOKEN_REPOSITORIES_SET, ORIGIN), {
          method: "PUT",
          headers: { authorization: `Bearer ${member}`, "content-type": "application/json" },
          body: JSON.stringify({
            workspaceId: workspace,
            repositories: ["octo-member/side"],
            added: true,
            alsoRemoved: ["Octo-Member/kept"],
          }),
        }),
      );

      expect(
        readOf(workspaceTokenRepositoriesAnswerSchema, answered).repositories.map(
          (one) => one.fullName,
        ),
      ).toEqual(["octo-member/side"]);
    }),
  );

  it.effect("a removal of several names that fails on one removes none", () =>
    Effect.gen(function* () {
      const github = tokenGitHub(7342);
      const { bearers, member, workspace } = yield* openTokenWorkspace(github, 7342);
      const sql = yield* SqlClient.SqlClient;
      const repositories = ["octo-member/side", "octo-member/kept"];
      yield* addWorkspaceTokenRepositories(
        yield* memberDb(member),
        workspace,
        repositories,
        new Date(1),
      );

      yield* sql.unsafe(`CREATE FUNCTION removal_lost() RETURNS trigger AS $$
        BEGIN
          IF OLD.repository = 'octo-member/side' THEN RAISE EXCEPTION 'the removal was lost'; END IF;
          RETURN OLD;
        END;
        $$ LANGUAGE plpgsql`);
      yield* sql.unsafe(
        "CREATE TRIGGER removal_lost BEFORE DELETE ON workspace_token_repository FOR EACH ROW EXECUTE FUNCTION removal_lost()",
      );

      const refused = yield* answer(
        bearers,
        github,
        new Request(new URL(HOSTED_SERVICE_PATH.GITHUB_TOKEN_REPOSITORIES_SET, ORIGIN), {
          method: "PUT",
          headers: { authorization: `Bearer ${member}`, "content-type": "application/json" },
          body: JSON.stringify({ workspaceId: workspace, repositories, added: false }),
        }),
      );

      yield* sql.unsafe("DROP TRIGGER removal_lost ON workspace_token_repository");

      const kept = yield* listWorkspaceTokenRepositories(yield* memberDb(member), workspace);

      assert.equal(refused.status, HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE);
      assert.deepEqual(kept.map((row) => row.repository).sort(), [...repositories].sort());
    }),
  );
});

const askAppRepository = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  userId: string,
  workspaceId: string,
  change: { readonly repository: string; readonly checked: boolean },
) =>
  answer(
    bearers,
    github,
    new Request(new URL(HOSTED_SERVICE_PATH.GITHUB_APP_REPOSITORIES, ORIGIN), {
      method: "PUT",
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, ...change }),
    }),
  );

const APP_GRANTS = ["relay", "ledger", "Atlas"].map((name) => ({ owner: "acme", name }));

const appRepositoryNames = (repositories: readonly GitHubRepository[] | undefined) =>
  (repositories ?? []).map((one) => one.fullName).toSorted();

const LATER_GRANTS = [...APP_GRANTS, { owner: "acme", name: "brand-new" }];

const granting = (installationId: number, repositories: InstallationFixture["repositories"]) =>
  githubReaching([{ id: installationId, login: "acme", repositories }], GITHUB_APP_WITH_TOKENS);

const installationRow = (installationId: number) => ({
  installationId,
  accountId: 50_000 + installationId,
  accountLogin: "acme",
});

const openBearer = Effect.map(openGithubUser(), (owner) => ({
  owner,
  bearers: new Map([[`Bearer ${owner}`, owner]]),
}));

const readRepositories = (
  bearers: ReadonlyMap<string, string>,
  github: FakeGitHub,
  userId: string,
  workspaceId: string,
) =>
  answer(
    bearers,
    github,
    new Request(
      new URL(`${HOSTED_SERVICE_PATH.GITHUB_REPOSITORIES}?workspaceId=${workspaceId}`, ORIGIN),
      { headers: { authorization: `Bearer ${userId}` } },
    ),
  ).pipe(Effect.map(listed));

it.layer(getTestDB())("the App repositories route", (it) => {
  it.effect(
    "a new installation starts with nothing checked, one write checks every repository named and unchecks others, and one GitHub adds later stays unchecked",
    () =>
      Effect.gen(function* () {
        const { owner, bearers } = yield* openBearer;
        const github = granting(7341, APP_GRANTS);
        const workspace = yield* openWorkspace(owner);

        yield* linkInstallation(workspace, {
          ...installationRow(7341),
          accountType: GITHUB_ACCOUNT_TYPE.ORGANIZATION,
          suspended: false,
        });

        const before = yield* readRepositories(bearers, github, owner, workspace);

        const set = (change: Omit<WorkspaceAppRepositoriesRequest, "workspaceId">) =>
          answer(
            bearers,
            github,
            new Request(new URL(HOSTED_SERVICE_PATH.GITHUB_APP_REPOSITORIES_SET, ORIGIN), {
              method: "PUT",
              headers: { authorization: `Bearer ${owner}`, "content-type": "application/json" },
              body: JSON.stringify({ workspaceId: workspace, ...change }),
            }),
          ).pipe(Effect.map(listed));

        const some = yield* set({ repositories: ["ACME/relay", "acme/ledger"], checked: true });

        const moved = yield* set({
          repositories: ["acme/atlas"],
          checked: true,
          alsoUnchecked: ["acme/Relay"],
        });

        const grown = granting(7341, LATER_GRANTS);
        const later = yield* readRepositories(bearers, grown, owner, workspace);

        expect(
          [before, some, moved, later].map((one) => [
            appRepositoryNames(one.repositories),
            appRepositoryNames(one.unchecked),
          ]),
        ).toEqual([
          [[], ["acme/Atlas", "acme/ledger", "acme/relay"]],
          [["acme/ledger", "acme/relay"], ["acme/Atlas"]],
          [["acme/Atlas", "acme/ledger"], ["acme/relay"]],
          [
            ["acme/Atlas", "acme/ledger"],
            ["acme/brand-new", "acme/relay"],
          ],
        ]);
      }),
  );

  it.effect(
    "an installation from before repositories were chosen keeps every one but those unchecked, whether a task or the list reads it first, and one GitHub adds later stays unchecked",
    () =>
      Effect.gen(function* () {
        const { owner, bearers } = yield* openBearer;
        const github = granting(7351, APP_GRANTS);
        const workspace = yield* openInstallationWorkspace(owner, installationRow(7351));

        yield* Database.use((db) =>
          db.insert(workspaceUncheckedAppRepository).values({
            organizationId: workspace,
            repository: "Acme/Ledger",
            uncheckedByUserId: owner,
            uncheckedAt: new Date(1),
          }),
        );

        const reached = yield* Effect.gen(function* () {
          const app = yield* GitHubApp;

          return yield* Effect.forEach(["acme/relay", "acme/ledger"], (name) =>
            app.repositoryReach(workspace, name, undefined),
          );
        }).pipe(Effect.provide(github.layer));

        const grown = granting(7351, LATER_GRANTS);
        const later = yield* readRepositories(bearers, grown, owner, workspace);

        expect(reached.map(Result.isSuccess)).toEqual([true, false]);
        expect(appRepositoryNames(later.repositories)).toEqual(["acme/Atlas", "acme/relay"]);
        expect(appRepositoryNames(later.unchecked)).toEqual(["acme/brand-new", "acme/ledger"]);
      }),
  );

  it.effect(
    "a workspace's owner unchecks one of the App's repositories, which the listing moves out of those a task may start on, a plain member may not, a name the App does not list is not found, and a check moves it back",
    () =>
      Effect.gen(function* () {
        const github = tokenGitHub(7331);
        const { bearers, owner, member, workspace } = yield* openTokenWorkspace(github, 7331);

        const ask = (userId: string, checked: boolean, repository = "ACME/relay") =>
          askAppRepository(bearers, github, userId, workspace, { repository, checked });

        const names = (repositories: readonly GitHubRepository[] | undefined) =>
          (repositories ?? []).map((one) => [one.fullName, one.access, one.checked]);

        const unchecked = listed(yield* ask(owner, false));
        const byMember = yield* ask(member, true);
        const stale = yield* ask(owner, false, "acme/relay-renamed");
        const checked = listed(yield* ask(owner, true));

        assert.deepEqual(
          [names(unchecked.repositories), names(unchecked.unchecked)],
          [[], [["acme/relay", GITHUB_ACCESS.APP, false]]],
        );
        assert.deepEqual(
          byMember,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(stale, refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND));
        assert.deepEqual(
          [names(checked.repositories), names(checked.unchecked)],
          [[["acme/relay", GITHUB_ACCESS.APP, true]], []],
        );
      }),
  );
});
