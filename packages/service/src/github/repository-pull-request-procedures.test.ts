import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openInstallationWorkspace } from "@repo/database/testing";
import { GITHUB_REPOSITORIES_QUERY } from "@repo/features";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { pullRequestChaptersProcedures } from "../chapters/pull-request-chapters-procedures.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { githubReaching, openGithubUser, standingGithubRow } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import type { GitHubApp } from "./github-app.js";
import { pullRequestsApp } from "./pull-requests-app.js";
import { repositoryPullRequestProcedures } from "./repository-pull-request-procedures.js";

const ORIGIN = "https://app.test";

const LABEL = JSON.stringify({ action: PULL_REQUEST_ACTION.ADD_LABEL, label: "ready" });

const NUMBERED_ASKS = [
  { method: HTTP_METHOD.GET, path: "/api/pull-requests" },
  { method: HTTP_METHOD.GET, path: "/api/pull-requests/changes" },
  { method: HTTP_METHOD.GET, path: "/api/pull-requests/overview/pull-request" },
  { method: HTTP_METHOD.GET, path: "/api/pull-requests/overview/checks" },
  { method: HTTP_METHOD.GET, path: "/api/pull-requests/overview/conversation" },
  { method: HTTP_METHOD.GET, path: "/api/pull-requests/viewed" },
  { method: HTTP_METHOD.POST, path: "/api/pull-requests/action", body: LABEL },
  { method: HTTP_METHOD.POST, path: "/api/pull-requests/chapters" },
] as const;

const REVIEW_OPTIONS_READ = {
  method: HTTP_METHOD.GET,
  path: "/api/pull-requests/review-options",
} as const;

const EDIT_HISTORY_READ = {
  method: HTTP_METHOD.GET,
  path: "/api/pull-requests/edit-history?subject=IC_ours",
} as const;

const CHAPTERS_READ = { method: HTTP_METHOD.GET, path: "/api/pull-requests/chapters" } as const;

const CAMO = "https://camo.githubusercontent.com/abc123/68747470733a2f2f";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function relayRead(sent: { readonly url: string }): Response | undefined {
  const path = new URL(sent.url).pathname;

  if (sent.url === CAMO) {
    return new Response(PNG, {
      headers: { "content-type": "image/png", "content-length": String(PNG.byteLength) },
    });
  }

  if (path === "/repos/acme/relay/pulls/42") {
    return Response.json({
      number: 42,
      title: "Send invitations in batches",
      html_url: "https://github.com/acme/relay/pull/42",
      state: "open",
      draft: false,
      merged: false,
      additions: 12,
      deletions: 3,
      changed_files: 2,
      head: { ref: "invites-42", sha: "sha-42" },
      user: { login: "octo-dev" },
    });
  }

  if (path === "/repos/acme/relay/commits/sha-42/check-runs")
    return Response.json({ check_runs: [] });

  if (path === "/repos/acme/relay/commits/sha-42/status") return Response.json({ statuses: [] });

  if (path === "/repos/acme/relay/issues/42/labels") return Response.json([{ name: "ready" }]);

  if (path === "/repos/acme/relay/labels")
    return Response.json([{ name: "ready", color: "0e8a16" }]);

  if (path === "/repos/acme/relay/assignees") return Response.json([]);

  if (path === "/repos/acme/relay/teams") return Response.json([]);

  return undefined;
}

const EDITED_NODES = new Map(
  Object.entries({
    IC_ours: {
      repository: { nameWithOwner: "acme/relay" },
      issue: { number: 42 },
      userContentEdits: {
        nodes: [
          {
            editedAt: "2026-12-11T18:04:00Z",
            diff: "Send invitations in batches of 50.",
            deletedAt: null,
            editor: { login: "octo-dev" },
            deletedBy: null,
          },
          {
            editedAt: "2026-12-11T17:52:00Z",
            diff: "Send invitations.",
            deletedAt: null,
            editor: { login: "octo-dev" },
            deletedBy: null,
          },
          {
            editedAt: "2026-12-11T18:00:00Z",
            diff: null,
            deletedAt: "2026-12-11T18:10:00Z",
            editor: { login: "octo-dev" },
            deletedBy: { login: "octo-admin" },
          },
          {
            editedAt: "2026-12-11T17:52:00Z",
            diff: "Send invitations.",
            deletedAt: null,
            editor: { login: "octo-dev" },
            deletedBy: null,
          },
        ],
      },
    },
    IC_elsewhere: {
      repository: { nameWithOwner: "acme/vault" },
      issue: { number: 42 },
      userContentEdits: {
        nodes: [
          {
            editedAt: "2026-12-11T18:04:00Z",
            diff: "The vault's secret words.",
            deletedAt: null,
            editor: { login: "octo-admin" },
            deletedBy: null,
          },
        ],
      },
    },
  }),
);

function editedRead(sent: { readonly url: string; readonly body: string }): Response | undefined {
  if (new URL(sent.url).pathname !== "/graphql") return relayRead(sent);
  const asked: { readonly variables?: { readonly id?: string } } = JSON.parse(sent.body);

  return Response.json({ data: { node: EDITED_NODES.get(asked.variables?.id ?? "") ?? null } });
}

it.layer(getTestDB())("a pull request by its repository and number", (it) => {
  it.effect(
    "a non-member is refused on every read and write exactly as a pull request the repository does not hold",
    () =>
      Effect.gen(function* () {
        const github = githubReaching(
          [{ id: 7802, login: "acme", repositories: [{ owner: "acme", name: "relay" }] }],
          undefined,
          {},
          relayRead,
        );

        const member = yield* openGithubUser();
        const outsider = `user-${randomUUID()}`;
        yield* (yield* Database)
          .insert(user)
          .values({ id: outsider, name: "Test User", email: `${outsider}@app.test` });

        const workspace = yield* openInstallationWorkspace(member, {
          installationId: 7802,
          accountId: 9802,
          accountLogin: "acme",
        });

        const services = yield* Effect.context<GitHubApp>().pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
              Layer.succeed(Database, yield* Database),
              Layer.succeed(Clock.Clock, yield* Clock.Clock),
              github.layer,
            ),
          ),
        );

        const seams = {
          resolveUserId: (incoming: Request) =>
            Effect.succeed(
              Option.fromNullishOr(
                incoming.headers.get("authorization")?.match(/^Bearer (user-.+)$/u)?.[1],
              ),
            ),
        };

        const handle = hostedFetchAsClient({
          pullRequests: repositoryPullRequestProcedures(seams),
          pullRequestChapters: pullRequestChaptersProcedures(seams),
        });

        const ask = (
          { method, path, body }: { method: string; path: string; body?: string },
          userId: string,
          number: number,
        ) =>
          Effect.gen(function* () {
            const url = new URL(path, ORIGIN);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, workspace);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay");
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.NUMBER, String(number));

            const request = new Request(url, {
              method,
              headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
              ...(body === undefined ? undefined : { body }),
            });

            // SAFETY: the procedures yield the database, the clock, the GitHub App, and its HTTP client alone, which is all a test provides of the web runtime's services.
            const response = yield* Effect.promise(() =>
              handle(request, services as Context.Context<WebServices>),
            );

            return { status: response.status, text: yield* Effect.promise(() => response.text()) };
          });

        const found = yield* ask(NUMBERED_ASKS[0], member, 42);
        assert.equal(found.status, HOSTED_HTTP_STATUS.OK);
        const answer = JSON.parse(found.text);
        assert.deepEqual(
          [answer.repository, answer.branch, answer.pullRequest?.number],
          ["acme/relay", "invites-42", 42],
        );

        const labeled = yield* ask(
          { method: HTTP_METHOD.POST, path: "/api/pull-requests/action", body: LABEL },
          member,
          42,
        );

        assert.deepEqual(labeled, {
          status: HOSTED_HTTP_STATUS.OK,
          text: JSON.stringify({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE }),
        });
        const write = github.sent.find((sent) => new URL(sent.url).pathname.endsWith("/labels"));
        assert.equal(
          write?.headers.get("authorization"),
          `Bearer ${standingGithubRow(0).accessToken}`,
        );
        const notFound = { status: HOSTED_HTTP_STATUS.NOT_FOUND, text: '{"error":"not-found"}' };

        for (const numbered of NUMBERED_ASKS) {
          assert.deepEqual(yield* ask(numbered, member, 99), notFound, numbered.path);
          assert.deepEqual(yield* ask(numbered, outsider, 42), notFound, numbered.path);
        }

        assert.deepEqual(yield* ask(CHAPTERS_READ, outsider, 42), notFound);
        assert.deepEqual(yield* ask(EDIT_HISTORY_READ, outsider, 42), notFound);
        const options = yield* ask(REVIEW_OPTIONS_READ, member, 99);
        assert.equal(options.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(JSON.parse(options.text), {
          labels: [{ name: "ready", color: "0e8a16" }],
          users: [],
          teams: [],
        });
        assert.deepEqual(yield* ask(REVIEW_OPTIONS_READ, outsider, 42), notFound);
      }),
  );
  it.effect(
    "an image a pull request's overview names is served to a member of the workspace, and refused to anyone else before it is read",
    () =>
      Effect.gen(function* () {
        const github = githubReaching(
          [{ id: 7803, login: "acme", repositories: [{ owner: "acme", name: "relay" }] }],
          undefined,
          {},
          relayRead,
        );

        const member = yield* openGithubUser();
        const outsider = `user-${randomUUID()}`;
        yield* (yield* Database)
          .insert(user)
          .values({ id: outsider, name: "Test User", email: `${outsider}@app.test` });

        const workspace = yield* openInstallationWorkspace(member, {
          installationId: 7803,
          accountId: 9803,
          accountLogin: "acme",
        });

        const services = Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          github.layer,
        );

        const { handler, dispose } = HttpRouter.toWebHandler(
          pullRequestsApp({
            resolveUserId: (incoming: Request) =>
              Effect.succeed(
                Option.fromNullishOr(
                  incoming.headers.get("authorization")?.match(/^Bearer (user-.+)$/u)?.[1],
                ),
              ),
          }).pipe(HttpRouter.provideRequest(services)),
          { disableLogger: true },
        );

        const image = (userId: string) =>
          Effect.gen(function* () {
            const url = new URL("/api/pull-requests/github-image", ORIGIN);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, workspace);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay");
            url.searchParams.append("src", CAMO);

            const response = yield* Effect.promise(() =>
              handler(new Request(url, { headers: { authorization: `Bearer ${userId}` } })),
            );

            return {
              status: response.status,
              bytes: new Uint8Array(yield* Effect.promise(() => response.arrayBuffer())),
            };
          });

        assert.deepEqual(yield* image(member), { status: HOSTED_HTTP_STATUS.OK, bytes: PNG });
        const asked = github.sent.length;
        const refused = yield* image(outsider);
        assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(github.sent.length, asked);
        yield* Effect.promise(() => dispose());
      }),
  );
  it.effect(
    "an edit history is read newest first with its deleted versions, once each, and only for a body of the pull request asked",
    () =>
      Effect.gen(function* () {
        const github = githubReaching(
          [{ id: 7804, login: "acme", repositories: [{ owner: "acme", name: "relay" }] }],
          undefined,
          {},
          editedRead,
        );

        const member = yield* openGithubUser();

        const workspace = yield* openInstallationWorkspace(member, {
          installationId: 7804,
          accountId: 9804,
          accountLogin: "acme",
        });

        const services = yield* Effect.context<GitHubApp>().pipe(
          Effect.provide(
            Layer.mergeAll(
              Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
              Layer.succeed(Database, yield* Database),
              Layer.succeed(Clock.Clock, yield* Clock.Clock),
              github.layer,
            ),
          ),
        );

        const handle = hostedFetchAsClient({
          pullRequests: repositoryPullRequestProcedures({
            resolveUserId: () => Effect.succeed(Option.some(member)),
          }),
        });

        const history = (subject: string) =>
          Effect.gen(function* () {
            const url = new URL("/api/pull-requests/edit-history", ORIGIN);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID, workspace);
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.REPOSITORY, "acme/relay");
            url.searchParams.append(GITHUB_REPOSITORIES_QUERY.NUMBER, "42");
            url.searchParams.append("subject", subject);

            // SAFETY: the procedures yield the database, the clock, the GitHub App, and its HTTP client alone, which is all a test provides of the web runtime's services.
            const response = yield* Effect.promise(() =>
              handle(new Request(url), services as Context.Context<WebServices>),
            );

            return JSON.parse(yield* Effect.promise(() => response.text()));
          });

        assert.deepEqual(yield* history("IC_ours"), {
          edits: [
            {
              text: "Send invitations in batches of 50.",
              at: Date.UTC(2026, 11, 11, 18, 4),
              by: "octo-dev",
            },
            {
              text: null,
              at: Date.UTC(2026, 11, 11, 18, 0),
              by: "octo-dev",
              deletedBy: "octo-admin",
            },
            { text: "Send invitations.", at: Date.UTC(2026, 11, 11, 17, 52), by: "octo-dev" },
          ],
        });
        assert.deepEqual(yield* history("IC_elsewhere"), { edits: [] });
      }),
  );
});
